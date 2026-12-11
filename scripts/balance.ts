import { CARDS, STARTING_DECK, TICK_SECONDS } from '../src/shared/constants'
import { createMatch, step } from '../src/shared/game'
import type { CardName, GameState, PlayerId } from '../src/shared/types'

type Variant = 'aggressive' | 'defensive'
type Pairing = readonly [Variant, Variant]
type CardStat = { plays: number; damage: number }
type Totals = { matches: number; bottomWins: number; topWins: number; draws: number; towers: number; keeps: number; length: number; cards: Map<CardName, CardStat> }
type Push = { lane: number; started: number; stage: 'support' | 'spell' }
type Bot = { variant: Variant; nextPlay: number; push: Push | null; laneSwitch: number }

const matchesPerPairing = 100
const pairings: Pairing[] = [['aggressive', 'aggressive'], ['aggressive', 'defensive'], ['defensive', 'defensive']]
const totals = new Map<string, Totals>()
let seed = 431
const random = (): number => { seed = seed * 16807 % 2147483647; return seed / 2147483647 }

for (const pairing of pairings) {
  const label = `${pairing[0]} v ${pairing[1]}`
  const stats: Totals = { matches: 0, bottomWins: 0, topWins: 0, draws: 0, towers: 0, keeps: 0, length: 0, cards: new Map(STARTING_DECK.map((card) => [card, { plays: 0, damage: 0 }])) }
  totals.set(label, stats)
  for (let i = 0; i < matchesPerPairing; i++) runMatch(pairing, stats, i % 2 === 1)
}

function runMatch(pairing: Pairing, totals: Totals, evaluateTopFirst: boolean): void {
  const state = createMatch(['a', 'b'])
  const bots: [Bot, Bot] = [
    { variant: pairing[0], nextPlay: 0, push: null, laneSwitch: 0 },
    { variant: pairing[1], nextPlay: 0, push: null, laneSwitch: 0 },
  ]

  while (!state.result) {
    const inputs: { player: string; kind: 'play'; card: CardName; x: number; y: number }[] = []
    const order: readonly number[] = evaluateTopFirst ? [1, 0] : [0, 1]
    for (const side of order) {
      const id = state.playerOrder[side]
      const bot = bots[side]
      if (state.time < bot.nextPlay) continue
      const player = state.players[id]
      const action = decide(state, id, side, bot)
      if (!action || CARDS[action.card].cost > player.energy) continue
      inputs.push({ player: id, kind: 'play', ...action })
      totals.cards.get(action.card)!.plays++
      bot.nextPlay = state.time + 0.45
    }

    const oldUnits = state.units.map((unit) => ({ ...unit }))
    const oldTowers = state.towers.map((tower) => ({ ...tower }))
    const spells = [
      ...inputs.filter((input) => input.card === 'Fireball' || input.card === 'Frost Nova').map(({ player, card, x, y }) => ({ player, card: card as 'Fireball' | 'Frost Nova', x, y })),
      ...state.pending.filter((pending) => pending.delay <= TICK_SECONDS && (pending.card === 'Fireball' || pending.card === 'Frost Nova')).map(({ player, card, x, y }) => ({ player, card: card as 'Fireball' | 'Frost Nova', x, y })),
    ]
    step(state, inputs, TICK_SECONDS)

    for (const old of oldUnits) {
      const current = state.units.find((unit) => unit.id === old.id)
      let damage = Math.max(0, old.hp - (current?.hp ?? 0))
      for (const spell of spells) {
        const radius = spell.card === 'Fireball' ? CARDS.Fireball.radius : CARDS['Frost Nova'].radius
        if (spell.player === old.owner || Math.hypot(spell.x - old.x, spell.y - old.y) > radius) continue
        const dealt = Math.min(damage, CARDS[spell.card].damage)
        totals.cards.get(spell.card)!.damage += dealt
        damage -= dealt
      }
      addAttackDamage(old, damage, oldUnits, false, totals.cards)
    }
    for (const old of oldTowers) {
      const current = state.towers.find((tower) => tower.id === old.id)
      let damage = Math.max(0, old.hp - (current?.hp ?? 0))
      for (const spell of spells) {
        const radius = spell.card === 'Fireball' ? CARDS.Fireball.radius : CARDS['Frost Nova'].radius
        if (spell.player === old.owner || Math.hypot(spell.x - old.x, spell.y - old.y) > radius) continue
        const dealt = Math.min(damage, spell.card === 'Fireball' ? CARDS.Fireball.towerDamage : CARDS['Frost Nova'].damage)
        totals.cards.get(spell.card)!.damage += dealt
        damage -= dealt
      }
      addAttackDamage(old, damage, oldUnits, true, totals.cards)
    }
    if (state.time >= 150 && !state.result) state.result = { winner: null, reason: 'timeout' }
  }

  totals.matches++
  if (state.result.winner === 'a') totals.bottomWins++
  else if (state.result.winner === 'b') totals.topWins++
  totals.length += state.time
  totals.towers += 6 - state.towers.length
  totals.keeps += state.result.reason === 'keep' ? 1 : 0
  totals.draws += state.result.winner === null ? 1 : 0
}

function decide(state: GameState, id: PlayerId, side: number, bot: Bot): { card: CardName; x: number; y: number } | null {
  const player = state.players[id]
  const enemies = state.units.filter((unit) => unit.owner !== id && unit.card !== 'Arrow Tower')
  const home = enemies.filter((unit) => side === 0 ? unit.y >= 17 : unit.y <= 15)
  const nearTower = home.filter((unit) => Math.min(...state.towers.filter((tower) => tower.owner === id).map((tower) => Math.hypot(unit.x - tower.x, unit.y - tower.y))) <= 7)
  const available = (card: CardName): boolean => player.hand.includes(card) && player.energy >= CARDS[card].cost

  const cluster = bestCluster(home, 3)
  if (home.length >= 3 && cluster && available('Fireball')) return spell('Fireball', cluster.x, cluster.y)
  const freezeCluster = bestCluster(nearTower, 2)
  if (nearTower.length >= 2 && freezeCluster && available('Frost Nova')) return spell('Frost Nova', freezeCluster.x, freezeCluster.y)
  if (home.length) {
    const target = nearestToKeep(home, state, id)
    const card = (['Goblin Mob', 'Longbow', 'Squire', 'Wyvern'] as CardName[]).find(available)
    if (card) return troop(card, target.x, target.y)
  }
  if (home.length && available('Arrow Tower') && !state.units.some((unit) => unit.owner === id && unit.card === 'Arrow Tower')) {
    return troop('Arrow Tower', 9, side === 0 ? 20 : 12)
  }

  if (bot.push && state.time - bot.push.started > 9) bot.push = null
  if (bot.push?.stage === 'support' && state.time - bot.push.started >= (bot.variant === 'aggressive' ? 1 : 1.6)) {
    const support = (['Longbow', 'Goblin Mob', 'Squire', 'Wyvern'] as CardName[]).find(available)
    if (support) {
      bot.push.stage = 'spell'
      bot.push.started = state.time
      return laneTroop(support, bot.push.lane, side)
    }
  }
  if (bot.push?.stage === 'spell') {
    const pushUnits = enemies.filter((unit) => Math.abs(unit.x - laneX(bot.push!.lane)) < 4)
    const target = bestCluster(pushUnits, 1)
    if (target && pushUnits.length >= 1 && available('Fireball')) {
      bot.push = null
      return spell('Fireball', target.x, target.y)
    }
    if (target && pushUnits.length >= 1 && available('Frost Nova')) {
      bot.push = null
      return spell('Frost Nova', target.x, target.y)
    }
  }

  const threshold = bot.variant === 'aggressive' ? 7 : 8
  if (!bot.push && player.energy >= threshold) {
    const lane = selectLane(state, id, bot)
    const tank = (['Shieldwall Brute', 'Wyvern'] as CardName[]).find(available)
    if (tank) {
      bot.push = { lane, started: state.time, stage: 'support' }
      return laneTroop(tank, lane, side)
    }
  }
  return null
}

function spell(card: 'Fireball' | 'Frost Nova', x: number, y: number): { card: CardName; x: number; y: number } { return { card, x, y } }
function troop(card: CardName, x: number, y: number): { card: CardName; x: number; y: number } {
  return { card, x: Math.max(0.5, Math.min(17.5, x)), y: Math.max(0.5, Math.min(31.5, y)) }
}
function laneTroop(card: CardName, lane: number, side: number): { card: CardName; x: number; y: number } {
  return troop(card, laneX(lane), side === 0 ? 18.2 : 13.8)
}
function laneX(lane: number): number { return lane === 0 ? 3.5 : 14.5 }
function selectLane(state: GameState, id: string, bot: Bot): number {
  const towers = [0, 1].map((lane) => state.towers.find((tower) => tower.owner !== id && tower.kind === 'side' && tower.x === laneX(lane)))
  const active = towers.map((tower) => tower?.hp ?? 0)
  const weaker = active[0] === 0 ? 1 : active[1] === 0 ? 0 : active[0] <= active[1] ? 0 : 1
  if (state.time >= bot.laneSwitch && random() < 0.2) {
    bot.laneSwitch = state.time + 12 + random() * 15
    return 1 - weaker
  }
  return weaker
}
function bestCluster(units: { x: number; y: number }[], minimum: number): { x: number; y: number } | undefined {
  let best: { x: number; y: number; count: number } | undefined
  for (const center of units) {
    const nearby = units.filter((unit) => Math.hypot(unit.x - center.x, unit.y - center.y) <= 2.5)
    if (!best || nearby.length > best.count) best = { x: nearby.reduce((sum, unit) => sum + unit.x, 0) / nearby.length, y: nearby.reduce((sum, unit) => sum + unit.y, 0) / nearby.length, count: nearby.length }
  }
  return best && best.count >= minimum ? best : undefined
}
function nearestToKeep(units: GameState['units'], state: GameState, id: string): GameState['units'][number] {
  const keep = state.towers.find((tower) => tower.owner === id && tower.kind === 'keep')!
  return [...units].sort((a, b) => Math.hypot(a.x - keep.x, a.y - keep.y) - Math.hypot(b.x - keep.x, b.y - keep.y))[0]!
}
function addAttackDamage(
  target: { owner: string; x: number; y: number }, damage: number,
  units: { owner: string; x: number; y: number; card: CardName }[], isTower: boolean,
  stats: Map<CardName, CardStat>,
): void {
  if (!damage) return
  const attackers = units.filter((unit) => {
    if (unit.owner === target.owner) return false
    const def = CARDS[unit.card]
    if (!('range' in def) || (unit.card === 'Arrow Tower' && isTower) || (unit.card === 'Shieldwall Brute' && !isTower)) return false
    return Math.hypot(unit.x - target.x, unit.y - target.y) <= def.range
  })
  if (!attackers.length) return
  for (const attacker of attackers) stats.get(attacker.card)!.damage += damage / attackers.length
}

const combined: Totals = { matches: 0, bottomWins: 0, topWins: 0, draws: 0, towers: 0, keeps: 0, length: 0, cards: new Map(STARTING_DECK.map((card) => [card, { plays: 0, damage: 0 }])) }
for (const [label, stats] of totals) {
  combined.matches += stats.matches; combined.bottomWins += stats.bottomWins; combined.topWins += stats.topWins; combined.draws += stats.draws; combined.towers += stats.towers; combined.keeps += stats.keeps; combined.length += stats.length
  for (const [card, stat] of stats.cards) { const target = combined.cards.get(card)!; target.plays += stat.plays; target.damage += stat.damage }
  report(label, stats)
}
report('combined', combined)

function report(label: string, stats: Totals): void {
  console.log(`\n${label} (${stats.matches} matches)`)
  console.log(`Wins by side: bottom ${stats.bottomWins}, top ${stats.topWins}, draw ${stats.draws}`)
  console.log(`Draws: ${(stats.draws / stats.matches * 100).toFixed(1)}%`)
  console.log(`Average towers fallen: ${(stats.towers / stats.matches).toFixed(2)}`)
  console.log(`Keep kills: ${(stats.keeps / stats.matches * 100).toFixed(1)}%`)
  console.log(`Average length: ${(stats.length / stats.matches).toFixed(1)} s`)
  console.log('Card plays / damage:')
  for (const [card, stat] of stats.cards) console.log(`  ${card}: ${stat.plays} plays, ${Math.round(stat.damage)} damage, ${stat.plays ? Math.round(stat.damage / stat.plays) : 0} per play`)
}
