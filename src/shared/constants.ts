import type { CardName } from './types'

export const ARENA = { width: 18, height: 32, riverTop: 15, riverBottom: 17, bridges: [3.5, 14.5] as const }
export const STARTING_DECK: CardName[] = ['Shieldwall Brute', 'Squire', 'Goblin Mob', 'Longbow', 'Wyvern', 'Fireball', 'Frost Nova', 'Arrow Tower']
export const GAME = { startingEnergy: 5, maxEnergy: 10, regularSeconds: 120, overtimeSeconds: 30, keepKillCrowns: 3, sight: 5.5, separation: 0.4, separationPush: 0.12, spawnSpread: 0.55, deployDelay: 1, fireballTravel: 0.8, pocketDepth: 6, forfeitSeconds: 10, resultSeconds: 5, countdownSeconds: 3, groundInset: 0.1, bridgeHalfWidth: 1, bridgeApproach: 0.95, sideTowerCrowns: 1 } as const
export const TOWERS = {
  side: { hp: 600, range: 5.5, damage: 24, hit: 1.1 },
  keep: { hp: 2200, range: 5.5, damage: 32, hit: 1.3 },
} as const
export const CARDS = {
  'Shieldwall Brute': { emoji: '🛡️', cost: 5, type: 'ground', hp: 1800, damage: 120, hit: 1.5, range: 1, speed: 1, targets: 'building' },
  Squire: { emoji: '🗡️', cost: 2, type: 'ground', hp: 420, damage: 75, hit: 1.1, range: 1, speed: 1.2, targets: 'ground' },
  'Goblin Mob': { emoji: '👺', cost: 3, type: 'ground', hp: 110, damage: 40, hit: 1, range: 0.8, speed: 1.2, targets: 'ground', count: 4 },
  Longbow: { emoji: '🏹', cost: 3, type: 'ground', hp: 300, damage: 70, hit: 1.2, range: 5.5, speed: 1.1, targets: 'all' },
  Wyvern: { emoji: '🐉', cost: 4, type: 'air', hp: 650, damage: 90, hit: 1.4, range: 2.5, speed: 1.2, targets: 'all' },
  Fireball: { emoji: '🔥', cost: 4, type: 'spell', damage: 300, towerDamage: 100, radius: 2.5, travel: GAME.fireballTravel },
  'Frost Nova': { emoji: '❄️', cost: 3, type: 'spell', damage: 60, radius: 3, freeze: 2 },
  'Arrow Tower': { emoji: '🗼', cost: 4, type: 'building', hp: 800, damage: 60, hit: 0.9, range: 6, lifetime: 30, targets: 'all' },
} as const
export const SIDE_TOWER_HP = TOWERS.side.hp
export const KEEP_HP = TOWERS.keep.hp
export const REGULAR_ENERGY_SECONDS = 2
export const OVERTIME_ENERGY_SECONDS = 1
export const TICK_SECONDS = 0.05
