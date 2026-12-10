import { ARENA, CARDS, OVERTIME_ENERGY_SECONDS, REGULAR_ENERGY_SECONDS, SIDE_TOWER_HP, STARTING_DECK, TICK_SECONDS } from './constants'
import type { CardName, GameInput, GameState, PlayerId, RoomState, Tower, Unit } from './types'

export function createMatch(ids: [PlayerId, PlayerId], names: Record<PlayerId, string> = {}): GameState {
  const players = Object.fromEntries(ids.map((id) => [id, { id, name: names[id] ?? id, energy: 5, crowns: 0, deck: [...STARTING_DECK], hand: STARTING_DECK.slice(0, 4) }]))
  const towers: Tower[] = []
  for (const [owner, bottom] of [[ids[0], true], [ids[1], false]] as const) {
    const y = bottom ? 25.5 : 6.5
    towers.push({ id: `${owner}-left`, owner, kind: 'side', x: 3.5, y, hp: SIDE_TOWER_HP, maxHp: SIDE_TOWER_HP, cooldown: 0, frozen: 0 })
    towers.push({ id: `${owner}-right`, owner, kind: 'side', x: 14.5, y, hp: SIDE_TOWER_HP, maxHp: SIDE_TOWER_HP, cooldown: 0, frozen: 0 })
    towers.push({ id: `${owner}-keep`, owner, kind: 'keep', x: 9, y: bottom ? 29 : 3, hp: 2400, maxHp: 2400, cooldown: 0, frozen: 0 })
  }
  return { players, playerOrder: ids, units: [], towers, pending: [], time: 0, overtime: false, result: null, disconnected: { [ids[0]]: null, [ids[1]]: null }, nextId: 1, tick: 0 }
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
  const pocket = side === 0 ? y >= 9 && y < ARENA.riverTop : y > ARENA.riverBottom && y <= 23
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
    state.pending.push({ player, card, x, y, startX: 9, startY: bottom ? 29 : 3, delay: card === 'Fireball' ? 0.8 : 1 })
  }
  return true
}

function resolveCard(state: GameState, player: PlayerId, card: CardName, x: number, y: number): void {
  const def = CARDS[card]
  if (def.type === 'spell') {
    const fireball = card === 'Fireball'
    for (const unit of state.units) if (unit.owner !== player && distance(x, y, unit.x, unit.y) <= def.radius) {
      unit.hp -= fireball ? def.damage : def.damage
      if (!fireball) unit.frozen = 2
    }
    const towerDamage = fireball ? CARDS.Fireball.towerDamage : def.damage
    for (const tower of state.towers) if (tower.owner !== player && distance(x, y, tower.x, tower.y) <= def.radius) {
      tower.hp -= towerDamage
      if (!fireball) tower.frozen = 2
    }
    awardFallenTowers(state)
    return
  }
  if (!('hp' in def)) return
  const count = card === 'Goblin Mob' ? 4 : 1
  for (let i = 0; i < count; i++) state.units.push({ id: state.nextId++, owner: player, card, x: x + (count === 4 ? (i % 2 - 0.5) * 0.55 : 0), y: y + (count === 4 ? (Math.floor(i / 2) - 0.5) * 0.55 : 0), hp: def.hp, maxHp: def.hp, cooldown: 0, frozen: 0, lifetime: def.type === 'building' ? def.lifetime : 0, air: def.type === 'air' })
}

function distance(x: number, y: number, a: number, b: number): number { return Math.hypot(x - a, y - b) }

export function step(state: GameState, inputs: GameInput[], dt: number): GameState {
  if (state.result) return state
  const elapsed = Math.min(Math.max(dt, 0), 150 - state.time)
  const previous = state.time
  state.time += elapsed
  state.overtime = state.time > 120
  for (const id of state.playerOrder) {
    const p = state.players[id]
    const regular = Math.max(0, Math.min(state.time, 120) - Math.min(previous, 120))
    const overtime = Math.max(0, state.time - Math.max(previous, 120))
    p.energy = Math.min(10, p.energy + regular / REGULAR_ENERGY_SECONDS + overtime / OVERTIME_ENERGY_SECONDS)
    if (state.disconnected[id] !== null) state.disconnected[id] = (state.disconnected[id] ?? 0) + elapsed
  }
  for (const input of inputs) if (input.kind === 'play') deploy(state, input.player, input.card, input.x, input.y)
  for (const pending of state.pending) pending.delay -= elapsed
  for (const pending of state.pending.filter((item) => item.delay <= 0)) resolveCard(state, pending.player, pending.card, pending.x, pending.y)
  state.pending = state.pending.filter((item) => item.delay > 0)

  for (let i = 0; i < state.units.length; i++) for (let j = i + 1; j < state.units.length; j++) {
    const a = state.units[i], b = state.units[j], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
    if (length >= 0.4) continue
    const push = (0.4 - length) * 0.12, nx = length ? dx / length : 1, ny = length ? dy / length : 0
    if (a.card !== 'Arrow Tower') { a.x -= nx * push; a.y -= ny * push }
    if (b.card !== 'Arrow Tower') { b.x += nx * push; b.y += ny * push }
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
    const enemies = state.units.filter((u) => u.owner !== unit.owner && unit.card !== 'Shieldwall Brute' && (def.targets === 'all' || !u.air))
    const buildingTargets = unit.card === 'Shieldwall Brute' ? state.units.filter((u) => u.owner !== unit.owner && u.card === 'Arrow Tower' && u.hp > 0) : []
    const target = [...enemies, ...buildingTargets].filter((u) => distance(unit.x, unit.y, u.x, u.y) <= 5.5).sort((a, b) => distance(unit.x, unit.y, a.x, a.y) - distance(unit.x, unit.y, b.x, b.y))[0]
    const enemyTower = state.towers.filter((t) => t.owner !== unit.owner && t.hp > 0).sort((a, b) => distance(unit.x, unit.y, a.x, a.y) - distance(unit.x, unit.y, b.x, b.y))[0]
    const goal = target ?? enemyTower
    if (goal && distance(unit.x, unit.y, goal.x, goal.y) <= def.range) {
      if (unit.cooldown <= 0 && (unit.card === 'Shieldwall Brute' ? ('kind' in goal || goal.card === 'Arrow Tower') : true)) { goal.hp -= def.damage; unit.cooldown = def.hit }
    } else if (goal) {
      let tx = goal.x, ty = goal.y
      const bottom = unit.owner === state.playerOrder[0]
      const crossesRiver = !unit.air && (bottom ? unit.y >= 15 && goal.y < 15 : unit.y <= 17 && goal.y > 17)
      if (crossesRiver) {
        const bridge = Math.abs(unit.x - 3.5) < Math.abs(unit.x - 14.5) ? 3.5 : 14.5
        tx = bridge
        ty = bottom ? (unit.y > 17 ? 17 : 14.5) : (unit.y < 15 ? 15 : 17.5)
        if (Math.abs(unit.x - bridge) > 1) tx = bridge + Math.sign(unit.x - bridge) * 0.95
      }
      const dx = tx - unit.x, dy = ty - unit.y, mag = Math.hypot(dx, dy) || 1
      unit.x += dx / mag * def.speed * elapsed
      unit.y += dy / mag * def.speed * elapsed
    }
  }
  for (const building of state.units.filter((u) => u.card === 'Arrow Tower' && u.hp > 0)) {
    if (frozenUnits.has(building.id)) continue
    const target = state.units.find((u) => u.owner !== building.owner && distance(building.x, building.y, u.x, u.y) <= 6)
    if (target && building.cooldown <= 0) { target.hp -= 60; building.cooldown = 0.9 }
  }
  for (const tower of state.towers) {
    const wasFrozen = tower.frozen > 0
    tower.frozen = Math.max(0, tower.frozen - elapsed)
    if (wasFrozen) continue
    tower.cooldown = Math.max(0, tower.cooldown - elapsed)
    const target = state.units.find((u) => u.owner !== tower.owner && distance(tower.x, tower.y, u.x, u.y) <= 7)
    if (target && tower.cooldown <= 0) { target.hp -= tower.kind === 'keep' ? 50 : 40; tower.cooldown = tower.kind === 'keep' ? 1 : 0.8 }
  }
  state.units = state.units.filter((u) => u.hp > 0)
  awardFallenTowers(state)
  const forfeiter = state.playerOrder.find((id) => state.disconnected[id] !== null && (state.disconnected[id] ?? 0) >= 10)
  if (forfeiter) state.result = { winner: state.playerOrder.find((id) => id !== forfeiter)!, reason: 'forfeit' }
  if (state.time >= 150 && !state.result) {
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
    state.players[winner].crowns = tower.kind === 'keep' ? 3 : state.players[winner].crowns + 1
    if (tower.kind === 'keep') state.result = { winner, reason: 'keep' }
  }
}

export function enqueue(queue: string[], game: GameState, winner: string | null): string[] {
  const [champion, challenger] = game.playerOrder
  const stays = winner ?? champion
  const waiting = queue.filter((id) => id !== champion && id !== challenger)
  return [stays, ...waiting, stays === champion ? challenger : champion]
}

export function createRoom(code: string): RoomState { return { code, players: [], queue: [], game: null, countdown: 0, resultTime: 0, emotes: [], presence: {}, presenceSince: {}, scoreboard: {}, recordedResult: null } }
export function runRoomStep(room: RoomState, dt: number): void {
  room.queue = room.queue.filter((id) => room.presence[id] !== false)
  if (!room.game && room.queue.length === 0) { room.countdown = 0; return }
  if (room.game && !room.game.result) step(room.game, [], dt)
  if (room.game?.result) {
    const resultKey = `${room.game.tick}:${room.game.result.winner ?? 'draw'}`
    if (room.recordedResult !== resultKey) {
      for (const player of room.players) {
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
    if (room.resultTime >= 5) {
      room.queue = enqueue(room.queue, room.game, room.game.result.winner)
      room.game = null; room.countdown = room.queue.length >= 2 ? 3 : 0; room.resultTime = 0
    }
  } else if (room.countdown > 0) {
    room.countdown = Math.max(0, room.countdown - dt)
    if (!room.countdown && room.queue.length >= 2) {
      const ids = [room.queue[0], room.queue[1]] as [string, string]
      const names = Object.fromEntries(room.players.map((p) => [p.id, p.name]))
      room.game = createMatch(ids, names); room.resultTime = 0; room.recordedResult = null
    }
  } else if (!room.game && room.queue.length >= 2) room.countdown = 3
  if (room.game) for (const id of room.game.playerOrder) if (!room.queue.includes(id)) room.queue.push(id)
}

export const fixedStep = TICK_SECONDS
