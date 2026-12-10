export type PlayerId = string
export type CardName = 'Shieldwall Brute' | 'Squire' | 'Goblin Mob' | 'Longbow' | 'Wyvern' | 'Fireball' | 'Frost Nova' | 'Arrow Tower'
export type Unit = { id: number; owner: PlayerId; card: CardName; x: number; y: number; hp: number; maxHp: number; cooldown: number; frozen: number; lifetime: number; air: boolean }
export type Tower = { id: string; owner: PlayerId; kind: 'side' | 'keep'; x: number; y: number; hp: number; maxHp: number; cooldown: number; frozen: number }
export type Player = { id: PlayerId; energy: number; crowns: number; hand: CardName[]; deck: CardName[]; name: string }
export type GameResult = { winner: PlayerId | null; reason: 'keep' | 'timeout' | 'forfeit' }
export type CombatEvent =
  | { kind: 'hit' | 'shot'; attacker: PlayerId; target: string | number; x: number; y: number; fromX: number; fromY: number; damage: number; card?: CardName }
  | { kind: 'spell'; attacker: PlayerId; card: 'Fireball' | 'Frost Nova'; x: number; y: number; targets: { id: string | number; x: number; y: number; damage: number }[] }
  | { kind: 'towerFell'; attacker: PlayerId; target: string; x: number; y: number }
  | { kind: 'unitDied'; attacker: PlayerId | null; target: number; card: CardName; x: number; y: number }
export type PendingCard = { player: PlayerId; card: CardName; x: number; y: number; startX: number; startY: number; delay: number }
export type GameState = { players: Record<PlayerId, Player>; playerOrder: [PlayerId, PlayerId]; units: Unit[]; towers: Tower[]; pending: PendingCard[]; time: number; overtime: boolean; result: GameResult | null; disconnected: Record<PlayerId, number | null>; nextId: number; tick: number; events: CombatEvent[] }
export type GameInput = { player: PlayerId; kind: 'play'; card: CardName; x: number; y: number } | { player: PlayerId; kind: 'emote'; id: string }
export type RoomPlayer = { id: string; name: string; token: string }
export type RoomState = { code: string; players: RoomPlayer[]; queue: string[]; game: GameState | null; countdown: number; resultTime: number; emotes: { id: string; name: string; x: number; y: number; time: number }[]; presence: Record<string, boolean>; presenceSince: Record<string, number>; scoreboard: Record<string, { wins: number; crowns: number; streak: number; bestStreak: number }>; recordedResult: string | null }
