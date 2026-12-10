import { CARDS, STARTING_DECK, TICK_SECONDS } from '../src/shared/constants'
import { createMatch, step } from '../src/shared/game'
import type { CardName } from '../src/shared/types'

const matches = 100
const cardStats = new Map<CardName, { plays: number; damage: number }>(STARTING_DECK.map((card) => [card, { plays: 0, damage: 0 }]))
let randomSeed = 431
const random = (): number => { randomSeed = (randomSeed * 16807) % 2147483647; return randomSeed / 2147483647 }
const totals = { draws: 0, towers: 0, keeps: 0, length: 0 }

for (let matchIndex = 0; matchIndex < matches; matchIndex++) {
  const state = createMatch(['a', 'b'])
  const nextPlay = [0, 0]
  const plannedCard: (CardName | null)[] = [null, null]
  while (!state.result) {
    const inputs = [] as { player: string; kind: 'play'; card: CardName; x: number; y: number }[]
    for (const [side, id] of state.playerOrder.entries()) {
      const player = state.players[id]
      if (state.time < nextPlay[side]) continue
      const card = plannedCard[side] ??= player.hand[Math.floor(random() * player.hand.length)]
      if (CARDS[card].cost > player.energy) continue
      nextPlay[side] = state.time + 0.5 + random()
      plannedCard[side] = null
      const enemyUnits = state.units.filter((unit) => unit.owner !== id && unit.card !== 'Arrow Tower')
      const target = enemyUnits[Math.floor(random() * enemyUnits.length)]
      const enemyTowers = state.towers.filter((item) => item.owner !== id)
      const tower = enemyTowers[Math.floor(random() * enemyTowers.length)]
      const x = card === 'Fireball' || card === 'Frost Nova' ? (target?.x ?? tower?.x ?? 9) : 3.5 + random() * 2 - 1
      const y = card === 'Fireball' || card === 'Frost Nova' ? (target?.y ?? tower?.y ?? (side === 0 ? 7 : 25)) : side === 0 ? 20 + random() * 4 : 12 - random() * 4
      inputs.push({ player: id, kind: 'play', card, x, y })
      cardStats.get(card)!.plays++
    }
    const oldUnits = state.units.map((unit) => ({ ...unit }))
    const oldTowers = state.towers.map((tower) => ({ ...tower }))
    const spells = [
      ...inputs.filter((input) => input.card === 'Fireball' || input.card === 'Frost Nova').map((input) => ({ player: input.player, card: input.card, x: input.x, y: input.y })),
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
        cardStats.get(spell.card)!.damage += dealt
        damage -= dealt
      }
      addAttackDamage(old, damage, oldUnits, oldTowers, false)
    }
    for (const old of oldTowers) {
      const current = state.towers.find((tower) => tower.id === old.id)
      let damage = Math.max(0, old.hp - (current?.hp ?? 0))
      for (const spell of spells) {
        const radius = spell.card === 'Fireball' ? CARDS.Fireball.radius : CARDS['Frost Nova'].radius
        if (spell.player === old.owner || Math.hypot(spell.x - old.x, spell.y - old.y) > radius) continue
        const dealt = Math.min(damage, spell.card === 'Fireball' ? CARDS.Fireball.towerDamage : CARDS['Frost Nova'].damage)
        cardStats.get(spell.card)!.damage += dealt
        damage -= dealt
      }
      addAttackDamage(old, damage, oldUnits, oldTowers, true)
    }
    if (state.time >= 150 && !state.result) state.result = { winner: null, reason: 'timeout' }
  }
  totals.length += state.time
  totals.towers += 6 - state.towers.length
  totals.keeps += state.result.reason === 'keep' ? 1 : 0
  totals.draws += state.result.winner === null ? 1 : 0
}

function addAttackDamage(
  target: { owner: string; x: number; y: number; card?: CardName },
  damage: number,
  units: { owner: string; x: number; y: number; card: CardName }[],
  _towers: { owner: string; x: number; y: number }[],
  isTower: boolean,
): void {
  if (!damage) return
  const attackers = units.filter((unit) => {
    if (unit.owner === target.owner) return false
    const def = CARDS[unit.card]
    if (!('range' in def) || (unit.card === 'Arrow Tower' && isTower) || (unit.card === 'Shieldwall Brute' && !isTower)) return false
    return Math.hypot(unit.x - target.x, unit.y - target.y) <= def.range
  })
  if (!attackers.length) return
  const damageEach = damage / attackers.length
  for (const attacker of attackers) cardStats.get(attacker.card)!.damage += damageEach
}

console.log(`Matches: ${matches}`)
console.log(`Draws: ${(totals.draws / matches * 100).toFixed(1)}%`)
console.log(`Average towers fallen: ${(totals.towers / matches).toFixed(2)}`)
console.log(`Keep kills: ${totals.keeps}`)
console.log(`Average length: ${(totals.length / matches).toFixed(1)} s`)
console.log('Card plays / damage:')
for (const [card, stat] of cardStats) console.log(`  ${card}: ${stat.plays} plays, ${Math.round(stat.damage)} damage`)
