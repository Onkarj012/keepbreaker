import { ARENA, CARDS, GAME, KEEP_HP, OVERTIME_ENERGY_SECONDS, REGULAR_ENERGY_SECONDS, SIDE_TOWER_HP, STARTING_DECK, TICK_SECONDS, TOWERS } from './constants'
import type { CardName, GameInput, GameState, PlayerId, RoomState, Tower, Unit } from './types'

export function createMatch(ids: [PlayerId, PlayerId], names: Record<PlayerId, string> = {}): GameState {
  const players = Object.fromEntries(ids.map((id) => [id, { id, name: names[id] ?? id, energy: GAME.startingEnergy, crowns: 0, deck: [...STARTING_DECK], hand: STARTING_DECK.slice(0, 4) }]))
  const towers: Tower[] = []
  for (const [owner, bottom] of [[ids[0], true], [ids[1], false]] as const) {
    const y = bottom ? ARENA.height - 6.5 : ARENA.riverTop - 8.5
    towers.push({ id: `${owner}-left`, owner, kind: 'side', x: ARENA.bridges[0], y, hp: SIDE_TOWER_HP, maxHp: SIDE_TOWER_HP, cooldown: 0, frozen: 0 })
    towers.push({ id: `${owner}-right`, owner, kind: 'side', x: ARENA.bridges[1], y, hp: SIDE_TOWER_HP, maxHp: SIDE_TOWER_HP, cooldown: 0, frozen: 0 })
    towers.push({ id: `${owner}-keep`, owner, kind: 'keep', x: ARENA.width / 2, y: bottom ? ARENA.height - 3 : 3, hp: KEEP_HP, maxHp: KEEP_HP, cooldown: 0, frozen: 0 })
  }
  return { players, playerOrder: ids, units: [], towers, pending: [], time: 0, overtime: false, result: null, disconnected: { [ids[0]]: null, [ids[1]]: null }, nextId: 1, tick: 0, events: [] }
}

export function canDeploy(state: GameState, player: PlayerId, card: CardName, x: number, y: number): boolean {
  const side = state.playerOrder.indexOf(player)
  if (side < 0 || x < 0 || x >= ARENA.width || y < 0 || y >= ARENA.height) return false
  const def = CARDS[card]
  if (!def || !state.players[player].hand.includes(card) || state.players[player].energy < def.cost) return false
  if (def.type === 'spell') return true
  const home = side === 0 ? y >= ARENA.riverBottom : y <= ARENA.riverTop
  if (home) return true
  const enemy = state.playerOrder[1 - side]
  const lane = x < 9 ? 'left' : 'right'
  const pocket = side === 0 ? y >= ARENA.riverTop - GAME.pocketDepth && y < ARENA.riverTop : y > ARENA.riverBottom && y <= ARENA.riverBottom + GAME.pocketDepth
  return pocket && !state.towers.some((tower) => tower.owner === enemy && tower.id === `${enemy}-${lane}` && tower.hp > 0)
}

export function deploy(state: GameState, player: PlayerId, card: CardName, x: number, y: number): boolean {
  if (state.result || !canDeploy(state, player, card, x, y)) return false
  const def = CARDS[card]
  const p = state.players[player]
  p.energy -= def.cost
  const index = p.deck.indexOf(card)
  p.deck.splice(index, 1)
  p.deck.push(card)
  p.hand = p.deck.slice(0, 4)
  if (card === 'Frost Nova') resolveCard(state, player, card, x, y)
  else {
    const bottom = state.playerOrder[0] === player
    state.pending.push({ player, card, x, y, startX: ARENA.width / 2, startY: bottom ? ARENA.height - 3 : 3, delay: card === 'Fireball' ? CARDS.Fireball.travel : GAME.deployDelay })
  }
  return true
}

function resolveCard(state: GameState, player: PlayerId, card: CardName, x: number, y: number): void {
  const def = CARDS[card]
  if (def.type === 'spell') {
    const fireball = card === 'Fireball'
    const targets: { id: string | number; x: number; y: number; damage: number }[] = []
    for (const unit of state.units) if (unit.owner !== player && distance(x, y, unit.x, unit.y) <= def.radius) {
      unit.hp -= fireball ? def.damage : def.damage
      if (!fireball) unit.frozen = 'freeze' in def ? def.freeze : 0
      targets.push({ id: unit.id, x: unit.x, y: unit.y, damage: def.damage })
    }
    const towerDamage = fireball ? CARDS.Fireball.towerDamage : def.damage
    for (const tower of state.towers) if (tower.owner !== player && distance(x, y, tower.x, tower.y) <= def.radius) {
      tower.hp -= towerDamage
      if (!fireball) tower.frozen = 'freeze' in def ? def.freeze : 0
      targets.push({ id: tower.id, x: tower.x, y: tower.y, damage: towerDamage })
    }
    state.events.push({ kind: 'spell', attacker: player, card: card as 'Fireball' | 'Frost Nova', x, y, targets })
    awardFallenTowers(state)
    return
  }
  if (!('hp' in def)) return
  const count = 'count' in def ? def.count : 1
  for (let i = 0; i < count; i++) {
    const multi = count > 1
    const spawn = walkablePosition(x + (multi ? (i % 2 - 0.5) * GAME.spawnSpread : 0), y + (multi ? (Math.floor(i / 2) - 0.5) * GAME.spawnSpread : 0), def.type === 'air')
    state.units.push({ id: state.nextId++, owner: player, card, ...spawn, hp: def.hp, maxHp: def.hp, cooldown: 0, frozen: 0, lifetime: def.type === 'building' ? def.lifetime : 0, air: def.type === 'air' })
  }
}

function walkablePosition(x: number, y: number, air: boolean): { x: number; y: number } {
  const point = { x: Math.max(GAME.groundInset, Math.min(ARENA.width - GAME.groundInset, x)), y: Math.max(GAME.groundInset, Math.min(ARENA.height - GAME.groundInset, y)) }
  if (!air && point.y > ARENA.riverTop && point.y < ARENA.riverBottom && !ARENA.bridges.some((bridge) => Math.abs(point.x - bridge) <= GAME.bridgeHalfWidth)) point.y = point.y < (ARENA.riverTop + ARENA.riverBottom) / 2 ? ARENA.riverTop : ARENA.riverBottom
  return point
}

function clampGround(unit: Unit): void {
  if (unit.air || unit.card === 'Arrow Tower') return
  const point = walkablePosition(unit.x, unit.y, false)
  unit.x = point.x; unit.y = point.y
}

function defDamage(card: CardName): number { return 'damage' in CARDS[card] ? CARDS[card].damage : 0 }
function defHit(card: CardName): number { return 'hit' in CARDS[card] && typeof CARDS[card].hit === 'number' ? CARDS[card].hit : 0 }

function distance(x: number, y: number, a: number, b: number): number { return Math.hypot(x - a, y - b) }

export function step(state: GameState, inputs: GameInput[], dt: number): GameState {
  if (state.result) return state
  state.events = []
  const matchDuration = GAME.regularSeconds + GAME.overtimeSeconds
  const elapsed = Math.min(Math.max(dt, 0), matchDuration - state.time)
  const previous = state.time
  state.time += elapsed
  state.overtime = state.time > GAME.regularSeconds
  for (const id of state.playerOrder) {
    const p = state.players[id]
    const regular = Math.max(0, Math.min(state.time, GAME.regularSeconds) - Math.min(previous, GAME.regularSeconds))
    const overtime = Math.max(0, state.time - Math.max(previous, GAME.regularSeconds))
    p.energy = Math.min(GAME.maxEnergy, p.energy + regular / REGULAR_ENERGY_SECONDS + overtime / OVERTIME_ENERGY_SECONDS)
    if (state.disconnected[id] !== null) state.disconnected[id] = (state.disconnected[id] ?? 0) + elapsed
  }
  for (const input of inputs) if (input.kind === 'play') deploy(state, input.player, input.card, input.x, input.y)
  for (const pending of state.pending) pending.delay -= elapsed
  for (const pending of state.pending.filter((item) => item.delay <= 0)) resolveCard(state, pending.player, pending.card, pending.x, pending.y)
  state.pending = state.pending.filter((item) => item.delay > 0)

  for (let i = 0; i < state.units.length; i++) for (let j = i + 1; j < state.units.length; j++) {
    const a = state.units[i], b = state.units[j], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
    if (length >= GAME.separation) continue
    const push = (GAME.separation - length) * GAME.separationPush, nx = length ? dx / length : 1, ny = length ? dy / length : 0
    if (a.card !== 'Arrow Tower') { a.x -= nx * push; a.y -= ny * push; clampGround(a) }
    if (b.card !== 'Arrow Tower') { b.x += nx * push; b.y += ny * push; clampGround(b) }
  }

  const frozenUnits = new Set(state.units.filter((unit) => unit.frozen > 0).map((unit) => unit.id))
  for (const unit of state.units) {
    unit.cooldown = Math.max(0, unit.cooldown - elapsed)
    unit.frozen = Math.max(0, unit.frozen - elapsed)
    if (unit.lifetime) {
      unit.lifetime = Math.max(0, unit.lifetime - elapsed)
      unit.hp -= unit.maxHp / 30 * elapsed
      if (unit.lifetime <= 0) unit.hp = 0
    }
    if (unit.hp <= 0 || frozenUnits.has(unit.id)) continue
    const def = CARDS[unit.card]
    if (!('range' in def)) continue
    if (def.type === 'building') continue
    const enemies = state.units.filter((u) => u.owner !== unit.owner && u.hp > 0 && unit.card !== 'Shieldwall Brute' && (def.targets === 'all' || !u.air))
    const buildingTargets = unit.card === 'Shieldwall Brute' ? state.units.filter((u) => u.owner !== unit.owner && u.card === 'Arrow Tower' && u.hp > 0) : []
    const target = [...enemies, ...buildingTargets].filter((u) => distance(unit.x, unit.y, u.x, u.y) <= GAME.sight).sort((a, b) => distance(unit.x, unit.y, a.x, a.y) - distance(unit.x, unit.y, b.x, b.y))[0]
    const enemyTower = state.towers.filter((t) => t.owner !== unit.owner && t.hp > 0).sort((a, b) => distance(unit.x, unit.y, a.x, a.y) - distance(unit.x, unit.y, b.x, b.y))[0]
    const goal = target ?? enemyTower
    if (goal && distance(unit.x, unit.y, goal.x, goal.y) <= def.range) {
      if (unit.cooldown <= 0 && (unit.card === 'Shieldwall Brute' ? ('kind' in goal || goal.card === 'Arrow Tower') : true)) {
        goal.hp -= def.damage; unit.cooldown = def.hit
        state.events.push({ kind: 'hit', attacker: unit.owner, target: goal.id, x: goal.x, y: goal.y, fromX: unit.x, fromY: unit.y, damage: def.damage, card: unit.card })
      }
    } else if (goal) {
      let tx = goal.x, ty = goal.y
      const bottom = unit.owner === state.playerOrder[0]
      const crossesRiver = !unit.air && (bottom ? unit.y >= 15 && goal.y < 15 : unit.y <= 17 && goal.y > 17)
      if (crossesRiver) {
        const bridge = Math.abs(unit.x - ARENA.bridges[0]) < Math.abs(unit.x - ARENA.bridges[1]) ? ARENA.bridges[0] : ARENA.bridges[1]
        tx = bridge
        ty = bottom ? (unit.y > 17 ? 17 : 14.5) : (unit.y < 15 ? 15 : 17.5)
        if (Math.abs(unit.x - bridge) > GAME.bridgeHalfWidth) tx = bridge + Math.sign(unit.x - bridge) * GAME.bridgeApproach
      }
      const dx = tx - unit.x, dy = ty - unit.y, mag = Math.hypot(dx, dy) || 1
      unit.x += dx / mag * def.speed * elapsed
      unit.y += dy / mag * def.speed * elapsed
      clampGround(unit)
    }
  }
  for (const building of state.units.filter((u) => u.card === 'Arrow Tower' && u.hp > 0)) {
    if (frozenUnits.has(building.id)) continue
    const target = state.units.find((u) => u.owner !== building.owner && u.hp > 0 && distance(building.x, building.y, u.x, u.y) <= CARDS['Arrow Tower'].range)
    if (target && building.cooldown <= 0) { target.hp -= defDamage(building.card); building.cooldown = defHit(building.card); state.events.push({ kind: 'shot', attacker: building.owner, target: target.id, x: target.x, y: target.y, fromX: building.x, fromY: building.y, damage: defDamage(building.card), card: building.card }) }
  }
  for (const tower of state.towers) {
    const wasFrozen = tower.frozen > 0
    tower.frozen = Math.max(0, tower.frozen - elapsed)
    if (wasFrozen) continue
    tower.cooldown = Math.max(0, tower.cooldown - elapsed)
    const stats = TOWERS[tower.kind]
    const target = state.units.find((u) => u.owner !== tower.owner && u.hp > 0 && distance(tower.x, tower.y, u.x, u.y) <= stats.range)
    if (target && tower.cooldown <= 0) { target.hp -= stats.damage; tower.cooldown = stats.hit; state.events.push({ kind: 'shot', attacker: tower.owner, target: target.id, x: target.x, y: target.y, fromX: tower.x, fromY: tower.y, damage: stats.damage }) }
  }
  const deaths = state.units.filter((unit) => unit.hp <= 0 && state.events.some((event) => ((event.kind === 'hit' || event.kind === 'shot') && event.target === unit.id) || (event.kind === 'spell' && event.targets.some((target) => target.id === unit.id)))).map((unit) => ({ kind: 'unitDied' as const, attacker: [...state.events].reverse().find((event) => (event.kind === 'hit' || event.kind === 'shot') && event.target === unit.id)?.attacker ?? state.events.find((event) => event.kind === 'spell' && event.targets.some((target) => target.id === unit.id))?.attacker ?? null, target: unit.id, card: unit.card, x: unit.x, y: unit.y }))
  state.units = state.units.filter((u) => u.hp > 0)
  state.events.push(...deaths)
  awardFallenTowers(state)
  const forfeiter = state.playerOrder.find((id) => state.disconnected[id] !== null && (state.disconnected[id] ?? 0) >= GAME.forfeitSeconds)
  if (forfeiter) state.result = { winner: state.playerOrder.find((id) => id !== forfeiter)!, reason: 'forfeit' }
  if (state.time >= matchDuration && !state.result) {
    const [a, b] = state.playerOrder
    state.result = { winner: state.players[a].crowns === state.players[b].crowns ? null : state.players[a].crowns > state.players[b].crowns ? a : b, reason: 'timeout' }
  }
  state.tick++
  return state
}

function awardFallenTowers(state: GameState): void {
  for (const tower of [...state.towers]) if (tower.hp <= 0) {
    state.towers = state.towers.filter((t) => t !== tower)
    const winner = state.playerOrder.find((id) => id !== tower.owner)!
    state.events.push({ kind: 'towerFell', attacker: winner, target: tower.id, x: tower.x, y: tower.y })
    state.players[winner].crowns = tower.kind === 'keep' ? GAME.keepKillCrowns : state.players[winner].crowns + GAME.sideTowerCrowns
    if (tower.kind === 'keep') state.result = { winner, reason: 'keep' }
  }
}

export function enqueue(queue: string[], game: GameState, winner: string | null, connected: Set<string> = new Set([...queue, ...game.playerOrder])): string[] {
  const [champion, challenger] = game.playerOrder
  const stays = winner ?? champion
  const waiting = queue.filter((id) => id !== champion && id !== challenger && connected.has(id))
  return [stays, ...waiting, stays === champion ? challenger : champion].filter((id) => connected.has(id))
}

export function createRoom(code: string): RoomState { return { code, players: [], queue: [], game: null, countdown: 0, resultTime: 0, emotes: [], presence: {}, presenceSince: {}, scoreboard: {}, recordedResult: null } }
export function runRoomStep(room: RoomState, dt: number): void {
  const memberIds = new Set(room.players.map((player) => player.id))
  const now = Date.now()
  const connected = new Set(room.players.filter((player) => room.presence[player.id] !== false).map((player) => player.id))
  const eligible = new Set(connected)
  for (const player of room.players) if (now - (room.presenceSince[player.id] ?? 0) < GAME.forfeitSeconds * 1000) eligible.add(player.id)
  room.queue = room.queue.filter((id) => memberIds.has(id) && eligible.has(id))
  const nextPlayersConnected = (): boolean => room.queue.slice(0, 2).every((id) => connected.has(id))
  if (!room.game && room.queue.length === 0) { room.countdown = 0; return }
  if (room.game && !room.game.result) step(room.game, [], dt)
  if (room.game?.result) {
    const resultKey = `${room.game.tick}:${room.game.result.winner ?? 'draw'}`
    if (room.recordedResult !== resultKey) {
      for (const player of room.players.filter((item) => room.game!.playerOrder.includes(item.id))) {
        const score = room.scoreboard[player.id] ??= { wins: 0, crowns: 0, streak: 0, bestStreak: 0 }
        score.crowns += room.game.players[player.id]?.crowns ?? 0
        if (room.game.result.winner === player.id) {
          score.wins++
          score.streak++
          score.bestStreak = Math.max(score.bestStreak, score.streak)
        } else if (room.game.result.winner !== null) score.streak = 0
      }
      room.recordedResult = resultKey
    }
    room.resultTime += dt
    if (room.resultTime >= GAME.resultSeconds) {
      room.queue = enqueue(room.queue, room.game, room.game.result.winner, eligible)
      room.game = null; room.countdown = room.queue.length >= 2 && nextPlayersConnected() ? GAME.countdownSeconds : 0; room.resultTime = 0
    }
  } else if (room.countdown > 0) {
    if (nextPlayersConnected()) room.countdown = Math.max(0, room.countdown - dt)
    if (!room.countdown && room.queue.length >= 2 && nextPlayersConnected()) {
      const ids = [room.queue[0], room.queue[1]] as [string, string]
      const names = Object.fromEntries(room.players.map((p) => [p.id, p.name]))
      room.game = createMatch(ids, names); room.resultTime = 0; room.recordedResult = null
    }
  } else if (!room.game && room.queue.length >= 2 && nextPlayersConnected()) room.countdown = GAME.countdownSeconds
  if (room.game) for (const id of room.game.playerOrder) if (connected.has(id) && !room.queue.includes(id)) room.queue.push(id)
  if (!room.game && room.queue.length < 2) room.countdown = 0
}

export const fixedStep = TICK_SECONDS
