import { createMatch, step } from './game'
import type { CardName, GameState, PlayerId } from './types'

export type SiegeGoal =
  | { kind: 'protect-side'; side: 'left' | 'right'; label: string }
  | { kind: 'time-left'; seconds: number; label: string }
  | { kind: 'energy-under'; amount: number; label: string }

export type SiegeLevel = {
  id: number
  name: string
  timeLimit: number
  enemy: { name: string; sideHp: number; keepHp: number; leftX: number; rightX: number }
  enemyHand: CardName[]
  script: { t: number; card: CardName; x: number; y: number }[]
  goals: [SiegeGoal, SiegeGoal]
}

export const SIEGE_LEVELS: SiegeLevel[] = [
  { id: 1, name: 'First Breach', timeLimit: 90, enemy: { name: 'Gate Warden', sideHp: 900, keepHp: 1500, leftX: 3.5, rightX: 14.5 }, enemyHand: ['Squire', 'Longbow', 'Goblin Mob', 'Fireball'], script: [{ t: 7, card: 'Squire', x: 3.5, y: 10 }, { t: 18, card: 'Longbow', x: 5, y: 10 }, { t: 30, card: 'Goblin Mob', x: 14.5, y: 10 }, { t: 46, card: 'Fireball', x: 9, y: 23 }], goals: [{ kind: 'protect-side', side: 'left', label: 'Keep your left tower standing' }, { kind: 'time-left', seconds: 20, label: 'Finish with 20 seconds left' }] },
  { id: 2, name: 'River Teeth', timeLimit: 100, enemy: { name: 'Mire Caller', sideHp: 1100, keepHp: 1700, leftX: 4.5, rightX: 13.5 }, enemyHand: ['Goblin Mob', 'Wyvern', 'Frost Nova', 'Squire'], script: [{ t: 9, card: 'Goblin Mob', x: 3.5, y: 10 }, { t: 23, card: 'Wyvern', x: 8, y: 11 }, { t: 37, card: 'Frost Nova', x: 9, y: 23 }, { t: 53, card: 'Squire', x: 14.5, y: 10 }], goals: [{ kind: 'protect-side', side: 'right', label: 'Keep your right tower standing' }, { kind: 'energy-under', amount: 40, label: 'Spend less than 40 energy' }] },
  { id: 3, name: 'Arrow Rain', timeLimit: 105, enemy: { name: 'The Fletcher', sideHp: 1200, keepHp: 1900, leftX: 2.5, rightX: 15.5 }, enemyHand: ['Longbow', 'Arrow Tower', 'Squire', 'Fireball'], script: [{ t: 8, card: 'Arrow Tower', x: 5, y: 11 }, { t: 24, card: 'Longbow', x: 3.5, y: 10 }, { t: 41, card: 'Squire', x: 14.5, y: 10 }, { t: 58, card: 'Fireball', x: 9, y: 22 }], goals: [{ kind: 'protect-side', side: 'left', label: 'Keep your left tower standing' }, { kind: 'energy-under', amount: 35, label: 'Spend less than 35 energy' }] },
  { id: 4, name: 'Cold Crossing', timeLimit: 110, enemy: { name: 'Frost Regent', sideHp: 1250, keepHp: 2050, leftX: 4, rightX: 14 }, enemyHand: ['Frost Nova', 'Wyvern', 'Shieldwall Brute', 'Squire'], script: [{ t: 11, card: 'Frost Nova', x: 9, y: 23 }, { t: 27, card: 'Shieldwall Brute', x: 14.5, y: 11 }, { t: 45, card: 'Wyvern', x: 3.5, y: 10 }, { t: 66, card: 'Squire', x: 14.5, y: 10 }], goals: [{ kind: 'protect-side', side: 'right', label: 'Keep your right tower standing' }, { kind: 'time-left', seconds: 25, label: 'Finish with 25 seconds left' }] },
  { id: 5, name: 'Siegebreaker', timeLimit: 120, enemy: { name: 'Iron Castellan', sideHp: 1400, keepHp: 2300, leftX: 3, rightX: 15 }, enemyHand: ['Shieldwall Brute', 'Goblin Mob', 'Longbow', 'Fireball'], script: [{ t: 10, card: 'Shieldwall Brute', x: 3.5, y: 10 }, { t: 28, card: 'Goblin Mob', x: 14.5, y: 10 }, { t: 48, card: 'Longbow', x: 3.5, y: 10 }, { t: 70, card: 'Fireball', x: 9, y: 22 }, { t: 92, card: 'Goblin Mob', x: 14.5, y: 10 }], goals: [{ kind: 'protect-side', side: 'left', label: 'Keep your left tower standing' }, { kind: 'energy-under', amount: 45, label: 'Spend less than 45 energy' }] },
]

export function createSiegeGame(level: SiegeLevel): GameState {
  const state = createMatch(['hero', 'enemy'], { hero: 'You', enemy: level.enemy.name })
  const enemy = state.players.enemy
  enemy.deck = [...level.enemyHand]
  enemy.hand = enemy.deck.slice(0, 4)
  for (const tower of state.towers.filter((item) => item.owner === 'enemy')) {
    tower.hp = tower.kind === 'keep' ? level.enemy.keepHp : level.enemy.sideHp
    tower.maxHp = tower.hp
    if (tower.id === 'enemy-left') tower.x = level.enemy.leftX
    if (tower.id === 'enemy-right') tower.x = level.enemy.rightX
  }
  return state
}

export function siegeStep(state: GameState, level: SiegeLevel, dt: number): GameState {
  if (state.result) return state
  const elapsed = Math.min(Math.max(0, dt), level.timeLimit - state.time)
  const cycle = (level.script.at(-1)?.t ?? 0) + 18
  const inputs = level.script.flatMap((play) => {
    const cycleIndex = Math.floor((state.time - play.t) / cycle) + 1
    const at = play.t + Math.max(0, cycleIndex) * cycle
    return at <= state.time + elapsed
      ? [{ player: 'enemy' as PlayerId, kind: 'play' as const, card: play.card, x: play.x, y: play.y }]
      : []
  })
  step(state, inputs, elapsed)
  if (!state.result && state.time >= level.timeLimit) state.result = { winner: null, reason: 'timeout' }
  return state
}

export function evaluateGoal(goal: SiegeGoal, state: GameState, level: SiegeLevel, energySpent = 0): boolean {
  if (!state.result || state.result.winner !== 'hero') return false
  if (goal.kind === 'protect-side') return state.towers.some((tower) => tower.owner === 'hero' && tower.id === `hero-${goal.side}`)
  if (goal.kind === 'time-left') return level.timeLimit - state.time >= goal.seconds
  return energySpent < goal.amount
}

export function starsForResult(level: SiegeLevel, state: GameState, energySpent = 0): number {
  if (!state.result || state.result.reason !== 'keep' || state.result.winner !== 'hero' || state.time > level.timeLimit) return 0
  return 1 + level.goals.filter((goal) => evaluateGoal(goal, state, level, energySpent)).length
}

export function isLevelUnlocked(levelId: number, stars: number[]): boolean {
  return levelId === 1 || stars[levelId - 2] >= 1
}
