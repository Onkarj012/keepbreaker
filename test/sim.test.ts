import { describe, expect, it } from 'vitest'
import { createMatch, deploy, enqueue, runRoomStep, step } from '../src/shared/game'
import { createRoom } from '../src/shared/game'
import { resultMarkup } from '../src/client/ui'
import type { GameInput } from '../src/shared/types'
import { allowIntent, canAddMember, hasOpenSocket, mayBindIdentity } from '../src/worker/limits'
import { Room as DurableRoom } from '../src/worker/index'
import type { DurableObjectState } from '@cloudflare/workers-types'

const empty: GameInput[] = []

describe('game rules', () => {
  it('regenerates energy at the regular and overtime rates', () => {
    const state = createMatch(['a', 'b'])
    step(state, empty, 2)
    expect(state.players.a.energy).toBeCloseTo(6)
    state.time = 120
    step(state, empty, 1)
    expect(state.players.a.energy).toBeCloseTo(7)
  })

  it('rejects a card that costs more energy than the player has', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.energy = 4.9
    expect(deploy(state, 'a', 'Shieldwall Brute', 9, 24)).toBe(false)
  })

  it('rejects troops deployed outside the valid zone', () => {
    const state = createMatch(['a', 'b'])
    expect(deploy(state, 'a', 'Squire', 9, 8)).toBe(false)
  })

  it('cycles a played card to the back of the hand', () => {
    const state = createMatch(['a', 'b'])
    expect(deploy(state, 'a', 'Squire', 9, 24)).toBe(true)
    expect(state.players.a.hand).toEqual(['Shieldwall Brute', 'Goblin Mob', 'Longbow', 'Wyvern'])
  })

  it('awards one crown when a side tower falls', () => {
    const state = createMatch(['a', 'b'])
    state.towers.find((tower) => tower.owner === 'b' && tower.kind === 'side')!.hp = 0
    step(state, empty, 0.05)
    expect(state.players.a.crowns).toBe(1)
  })

  it('awards three crowns and ends the match when the keep falls', () => {
    const state = createMatch(['a', 'b'])
    state.towers.find((tower) => tower.owner === 'b' && tower.kind === 'keep')!.hp = 0
    step(state, empty, 0.05)
    expect(state.result?.winner).toBe('a')
    expect(state.players.a.crowns).toBe(3)
  })

  it('decides timeout by crowns and draws when equal', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.crowns = 2
    state.players.b.crowns = 1
    step(state, empty, 150)
    expect(state.result?.winner).toBe('a')
    const draw = createMatch(['a', 'b'])
    step(draw, empty, 150)
    expect(draw.result?.winner).toBe(null)
  })

  it('rotates a challenger win behind waiting players', () => {
    const state = createMatch(['a', 'b'])
    expect(enqueue(['a', 'b', 'c'], state, 'b')).toEqual(['b', 'c', 'a'])
  })

  it('keeps the champion on a draw and sends the challenger to the back', () => {
    const state = createMatch(['a', 'b'])
    expect(enqueue(['a', 'b', 'c'], state, null)).toEqual(['a', 'c', 'b'])
  })

  it('keeps the winner at exactly three crowns when the keep falls', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.crowns = 2
    state.towers.find((tower) => tower.owner === 'b' && tower.kind === 'keep')!.hp = 0
    step(state, empty, 0.05)
    expect(state.players.a.crowns).toBe(3)
  })

  it('damages Arrow Towers over their 30 second lifetime', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.hand.push('Arrow Tower')
    deploy(state, 'a', 'Arrow Tower', 3.5, 23)
    step(state, empty, 1)
    expect(state.units[0]?.hp).toBeCloseTo(800 - 800 / 30)
    step(state, empty, 29)
    expect(state.units.some((unit) => unit.card === 'Arrow Tower')).toBe(false)
  })

  it('decrements an Arrow Tower cooldown once per tick', () => {
    const state = createMatch(['a', 'b'])
    state.units.push({ id: 1, owner: 'a', card: 'Arrow Tower', x: 3.5, y: 23, hp: 800, maxHp: 800, cooldown: 1, frozen: 0, lifetime: 30, air: false })
    step(state, empty, 0.05)
    expect(state.units[0]?.cooldown).toBeCloseTo(0.95)
  })

  it('freezes units and Arrow Towers so they cannot attack or move', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.hand.push('Arrow Tower')
    deploy(state, 'a', 'Arrow Tower', 3.5, 23)
    step(state, empty, 1)
    state.units[0]!.x = 9; state.units[0]!.y = 13
    state.units[0]!.frozen = 2
    state.units.push({ id: 99, owner: 'b', card: 'Squire', x: 9, y: 12, hp: 420, maxHp: 420, cooldown: 0, frozen: 2, lifetime: 0, air: false })
    const hp = state.units[1]!.hp
    step(state, empty, 0.05)
    expect(state.units[1]!.hp).toBe(hp)
    expect(state.units[1]!.y).toBe(12)
  })

  it('freezes enemy towers with Frost Nova', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.hand.push('Frost Nova')
    expect(deploy(state, 'a', 'Frost Nova', 9, 3)).toBe(true)
    expect(state.towers.find((tower) => tower.id === 'b-keep')?.frozen).toBe(2)
  })

  it('stops a frozen tower from attacking during its frozen tick', () => {
    const state = createMatch(['a', 'b'])
    const tower = state.towers.find((item) => item.id === 'b-left')!
    tower.frozen = 2
    state.units.push({ id: 99, owner: 'a', card: 'Squire', x: 3.5, y: 13, hp: 420, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false })
    step(state, empty, 0.05)
    expect(state.units[0]?.hp).toBe(420)
  })

  it('lets Brute attack enemy Arrow Towers', () => {
    const state = createMatch(['a', 'b'])
    deploy(state, 'a', 'Shieldwall Brute', 9, 24)
    step(state, empty, 1)
    state.units.push({ id: 99, owner: 'b', card: 'Arrow Tower', x: 9, y: 25, hp: 800, maxHp: 800, cooldown: 0, frozen: 0, lifetime: 25, air: false })
    step(state, empty, 0.05)
    expect(state.units[1]!.hp).toBeLessThan(800)
  })

  it('does not move ground units through water outside bridges', () => {
    const state = createMatch(['a', 'b'])
    deploy(state, 'a', 'Squire', 9, 20)
    for (let i = 0; i < 400; i++) {
      step(state, empty, 0.05)
      for (const unit of state.units.filter((item) => !item.air)) {
        if (unit.y > 15 && unit.y < 17) expect([3.5, 14.5].some((bridge) => Math.abs(unit.x - bridge) <= 1)).toBe(true)
      }
    }
  })

  it('does not start countdown while disconnected queue entries are skipped', () => {
    const room = createRoom('ABCD')
    room.players = [{ id: 'a', name: 'A', token: 'ta' }, { id: 'b', name: 'B', token: 'tb' }, { id: 'c', name: 'C', token: 'tc' }]
    room.queue = ['a', 'b', 'c']
    room.presence = { a: false, b: true, c: true }
    runRoomStep(room, 0.05)
    expect(room.queue.slice(0, 2)).toEqual(['b', 'c'])
  })

  it('keeps a disconnected lobby player in their queue place for ten seconds', () => {
    for (const phase of ['lobby', 'countdown', 'result'] as const) {
      const room = createRoom('ABCD')
      room.players = ['a', 'b', 'c'].map((id) => ({ id, name: id, token: id }))
      room.queue = ['a', 'b', 'c']
      room.presence = { a: true, b: false, c: true }
      room.presenceSince = { b: Date.now() }
      if (phase === 'countdown') room.countdown = 2
      if (phase === 'result') { room.game = createMatch(['a', 'b']); room.game.result = { winner: 'a', reason: 'keep' } }
      runRoomStep(room, 0.05)
      expect(room.queue).toEqual(['a', 'b', 'c'])
      room.presence.b = true
      delete room.presenceSince.b
      runRoomStep(room, 0.05)
      expect(room.queue).toEqual(['a', 'b', 'c'])
    }
    const expired = createRoom('EFGH')
    expired.players = ['a', 'b', 'c'].map((id) => ({ id, name: id, token: id }))
    expired.queue = ['a', 'b', 'c']
    expired.presence = { a: true, b: false, c: true }
    expired.presenceSince = { b: Date.now() - 10_001 }
    runRoomStep(expired, 0.05)
    expect(expired.queue).toEqual(['a', 'c'])
  })

  it('updates room scoreboard streaks after a win', () => {
    const room = createRoom('ABCD')
    room.players = [{ id: 'a', name: 'Ash', token: 'ta' }, { id: 'b', name: 'Briar', token: 'tb' }]
    room.scoreboard = { a: { wins: 0, crowns: 0, streak: 0, bestStreak: 0 }, b: { wins: 0, crowns: 0, streak: 0, bestStreak: 0 } }
    room.queue = ['a', 'b']
    room.game = createMatch(['a', 'b'], { a: 'Ash', b: 'Briar' })
    room.game.result = { winner: 'a', reason: 'keep' }
    runRoomStep(room, 5)
    expect(room.scoreboard.a).toMatchObject({ wins: 1, streak: 1, bestStreak: 1 })
    expect(room.scoreboard.a.crowns).toBe(0)
  })

  it('shows the solo result queue state with the viewer on the left', () => {
    const room = createRoom('ABCD')
    room.players = [{ id: 'a', name: 'Ash', token: 'ta' }, { id: 'b', name: 'Briar', token: 'tb' }]
    room.queue = ['b']
    room.presence = { a: false, b: true }
    const game = createMatch(['a', 'b'])
    game.players.b.crowns = 2
    game.players.a.crowns = 1
    game.result = { winner: 'b', reason: 'keep' }
    const html = resultMarkup(game, room, 'b')
    expect(html).toContain('You 2 · 1 Them')
    expect(html).toContain('Waiting for a challenger')
    expect(html.indexOf('<span>You')).toBeLessThan(html.indexOf('<span>Them'))
  })

  it('rejects a second identity on one socket', () => {
    expect(mayBindIdentity(undefined, 'a')).toBe(true)
    expect(mayBindIdentity('a', 'b')).toBe(false)
  })

  it('caps rooms at 12 members', () => {
    expect(canAddMember(11)).toBe(true)
    expect(canAddMember(12)).toBe(false)
  })

  it('limits plays to four per second', () => {
    let history: number[] = []
    for (let i = 0; i < 4; i++) history = allowIntent(i * 10, history, 4)!
    expect(allowIntent(50, history, 4)).toBeNull()
  })

  it('limits emotes to one per second', () => {
    expect(allowIntent(50, [0], 1)).toBeNull()
    expect(allowIntent(1001, [0], 1)).toEqual([1001])
  })

  it('keeps a reconnect alive when its old socket closes', () => {
    const currentSockets = [{ id: 'a' }]
    expect(hasOpenSocket(currentSockets, 'a')).toBe(true)
    expect(hasOpenSocket([], 'a')).toBe(false)
  })

  it('ignores non-object JSON worker messages', async () => {
    const room = new DurableRoom(fakeState(fakeStorage(createRoom('ABCD'))) as never, {} as never)
    for (const raw of ['null', '[]', '"hello"', '42', 'true']) await expect(room.message({} as WebSocket, raw)).resolves.toBeUndefined()
  })

  it('forfeits a player after a 10 second disconnect', () => {
    const state = createMatch(['a', 'b'])
    state.disconnected.a = 0
    step(state, empty, 10)
    expect(state.result?.winner).toBe('b')
  })

  it('emits one tower fall event', () => {
    const state = createMatch(['a', 'b'])
    state.towers.find((tower) => tower.id === 'b-left')!.hp = 0
    step(state, empty, 0.05)
    expect(state.events.filter((event) => event.kind === 'towerFell')).toHaveLength(1)
  })

  it('emits no combat event when an Arrow Tower expires from decay', () => {
    const state = createMatch(['a', 'b'])
    state.units.push({ id: 7, owner: 'a', card: 'Arrow Tower', x: 3.5, y: 20, hp: 800, maxHp: 800, cooldown: 0, frozen: 0, lifetime: 0.01, air: false })
    step(state, empty, 0.05)
    expect(state.events).toEqual([])
  })

  it('scores only match participants and removes absent members before queue rotation', () => {
    const room = createRoom('ABCD')
    room.players = ['a', 'b', 'c'].map((id) => ({ id, name: id, token: id }))
    room.scoreboard = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { wins: 0, crowns: 0, streak: 0, bestStreak: 0 }]))
    room.presence = { a: true, b: true, c: false }
    room.queue = ['a', 'b', 'c']
    room.game = createMatch(['a', 'b'])
    room.game.result = { winner: 'b', reason: 'keep' }
    room.game.players.b.crowns = 2
    runRoomStep(room, 5)
    expect(room.scoreboard.c).toMatchObject({ wins: 0, crowns: 0, streak: 0 })
    expect(room.queue).toEqual(['b', 'a'])
  })

  it('keeps ground multi-spawns and separation on walkable terrain', () => {
    const state = createMatch(['a', 'b'])
    state.players.a.energy = 10
    deploy(state, 'a', 'Goblin Mob', 3.5, 17)
    step(state, empty, 1)
    expect(state.units).toHaveLength(4)
    for (const unit of state.units) {
      expect(unit.y < 15 || unit.y > 17 || [3.5, 14.5].some((bridge) => Math.abs(unit.x - bridge) <= 1)).toBe(true)
    }
  })

  it('ignores dead units when selecting unit, Arrow Tower, and tower targets', () => {
    const state = createMatch(['a', 'b'])
    state.units.push(
      { id: 1, owner: 'a', card: 'Squire', x: 3.5, y: 20, hp: 420, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false },
      { id: 2, owner: 'b', card: 'Squire', x: 3.5, y: 19.8, hp: 0, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false },
      { id: 3, owner: 'b', card: 'Squire', x: 3.5, y: 21.2, hp: 420, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false },
      { id: 4, owner: 'a', card: 'Arrow Tower', x: 3.5, y: 21, hp: 800, maxHp: 800, cooldown: 0, frozen: 0, lifetime: 30, air: false },
    )
    const liveHp = state.units.find((unit) => unit.id === 3)!.hp
    step(state, empty, 0.05)
    expect(state.events.some((event) => (event.kind === 'hit' || event.kind === 'shot') && event.target === 2)).toBe(false)
    expect(state.units.find((unit) => unit.id === 3)!.hp).toBeLessThan(liveHp)
    expect(state.units.some((unit) => unit.id === 2)).toBe(false)
  })

  it('routes ground units to a bridge from either side without snapping sideways', () => {
    for (const { owner, y } of [{ owner: 'a', y: 17.1 }, { owner: 'b', y: 14.9 }]) {
      const state = createMatch(['a', 'b'])
      state.units.push({ id: 1, owner, card: 'Squire', x: 9, y, hp: 420, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false })
      let previousX = 9
      for (let tick = 0; tick < 300; tick++) {
        step(state, empty, 0.05)
        const attacker = state.units.find((unit) => unit.id === 1)
        if (!attacker) break
        expect(Math.abs(attacker.x - previousX)).toBeLessThanOrEqual(0.061)
        previousX = attacker.x
      }
      const attacker = state.units.find((unit) => unit.id === 1)
      expect(attacker && (owner === 'a' ? attacker.y < 15 : attacker.y > 17)).toBe(true)
    }
  })

  it('keeps tower health mirrored when both sides play the same cards on the same ticks', () => {
    const state = createMatch(['bottom', 'top'])
    state.units.push(
      { id: 1, owner: 'bottom', card: 'Longbow', x: 3.5, y: 11, hp: 300, maxHp: 300, cooldown: 0, frozen: 0, lifetime: 0, air: false },
      { id: 2, owner: 'top', card: 'Longbow', x: 3.5, y: 21, hp: 300, maxHp: 300, cooldown: 0, frozen: 0, lifetime: 0, air: false },
    )
    for (let tick = 0; tick < 300; tick++) {
      const inputs: GameInput[] = tick === 0 ? [
        { kind: 'play', player: 'bottom', card: 'Squire', x: 9, y: 24 },
        { kind: 'play', player: 'top', card: 'Squire', x: 9, y: 8 },
      ] : []
      step(state, inputs, 0.05)
    }
    for (const lane of ['left', 'right'] as const) {
      expect(state.towers.find((tower) => tower.id === `bottom-${lane}`)?.hp ?? 0).toBeCloseTo(state.towers.find((tower) => tower.id === `top-${lane}`)?.hp ?? 0, 5)
    }
    expect(state.towers.find((tower) => tower.id === 'bottom-keep')!.hp).toBeCloseTo(state.towers.find((tower) => tower.id === 'top-keep')!.hp, 5)
  })

  it('does not put a disconnected loser back in the next queue', () => {
    const room = createRoom('ABCD')
    room.players = ['a', 'b', 'c'].map((id) => ({ id, name: id, token: id }))
    room.queue = ['a', 'b', 'c']
    room.presence = { a: true, b: false, c: true }
    room.game = createMatch(['a', 'b'])
    room.game.result = { winner: 'a', reason: 'forfeit' }
    runRoomStep(room, 5)
    expect(room.queue).toEqual(['a', 'c'])
    expect(room.countdown).toBe(3)
  })

  it('recovers a live match from its persisted checkpoint', async () => {
    const checkpoint = createRoom('ABCD')
    checkpoint.players = [{ id: 'a', name: 'Ash', token: 'ta' }, { id: 'b', name: 'Briar', token: 'tb' }]
    checkpoint.presence = { a: true, b: true }
    checkpoint.queue = ['a', 'b']
    checkpoint.game = createMatch(['a', 'b'])
    checkpoint.game.tick = 39
    checkpoint.game.time = 1.95
    checkpoint.game.units.push({ id: 8, owner: 'a', card: 'Squire', x: 4, y: 20, hp: 300, maxHp: 420, cooldown: 0, frozen: 0, lifetime: 0, air: false })
    const storage = fakeStorage(checkpoint)
    const room = new DurableRoom(fakeState(storage) as never, {} as never)
    await Promise.resolve()
    await Promise.resolve()
    expect(room.room.game?.tick).toBe(39)
    expect(room.room.game?.time).toBe(1.95)
    expect(room.room.game?.units[0]?.hp).toBe(300)
  })

  it('requeues a returning member and ignores a duplicate bound join', async () => {
    const checkpoint = createRoom('ABCD')
    checkpoint.players = [{ id: 'a', name: 'Ash', token: 'ta' }]
    checkpoint.presence = { a: false }
    checkpoint.presenceSince = { a: Date.now() }
    const storage = fakeStorage(checkpoint)
    const room = new DurableRoom(fakeState(storage) as never, {} as never)
    await Promise.resolve(); await Promise.resolve()
    const messages: string[] = []
    const socket = { send: (message: string) => messages.push(message), close: () => undefined } as unknown as WebSocket
    const join = JSON.stringify({ type: 'join', name: 'Ash', token: 'ta' })
    await room.message(socket, join)
    expect(room.room.queue).toContain('a')
    expect(room.room.presence.a).toBe(true)
    const writesAfterJoin = storage.writes
    const messagesAfterJoin = messages.length
    for (let i = 0; i < 10; i++) await room.message(socket, join)
    expect(storage.writes).toBe(writesAfterJoin)
    expect(messages.length).toBe(messagesAfterJoin)
    expect(room.joinTimes.get(socket)?.length).toBeLessThanOrEqual(4)
  })

  it('clears a finished match when its expired member is removed', async () => {
    const checkpoint = createRoom('ABCD')
    checkpoint.players = [{ id: 'a', name: 'Ash', token: 'ta' }, { id: 'b', name: 'Briar', token: 'tb' }]
    checkpoint.presence = { a: false, b: false }
    checkpoint.presenceSince = { a: Date.now() - 130_000, b: Date.now() }
    checkpoint.queue = ['a', 'b']
    checkpoint.game = createMatch(['a', 'b'])
    checkpoint.game.result = { winner: 'a', reason: 'forfeit' }
    const storage = fakeStorage(checkpoint)
    const room = new DurableRoom(fakeState(storage) as never, {} as never)
    await Promise.resolve(); await Promise.resolve()
    await room.tick()
    expect(room.room.players.map((player) => player.id)).toEqual(['b'])
    expect(room.room.game).toBeNull()
    expect(room.room.queue).toEqual([])
  })

  it('schedules member expiry after a finished game instead of its old forfeit deadline', async () => {
    const checkpoint = createRoom('ABCD')
    checkpoint.players = [{ id: 'a', name: 'Ash', token: 'ta' }, { id: 'b', name: 'Briar', token: 'tb' }]
    checkpoint.presence = { a: false, b: false }
    checkpoint.presenceSince = { a: Date.now() - 20_000, b: Date.now() - 20_000 }
    checkpoint.game = createMatch(['a', 'b'])
    checkpoint.game.result = { winner: 'b', reason: 'forfeit' }
    const room = new DurableRoom(fakeState(fakeStorage(checkpoint)) as never, {} as never)
    await Promise.resolve(); await Promise.resolve()
    expect(room.nextIdleAlarm()).toBeGreaterThan(Date.now() + 90_000)
  })
})

function fakeStorage(checkpoint: ReturnType<typeof createRoom>): { writes: number; get: (key: string) => Promise<ReturnType<typeof createRoom>>; put: () => Promise<void>; setAlarm: () => Promise<void> } {
  return { writes: 0, get: async () => checkpoint, put: async function () { this.writes++ }, setAlarm: async () => undefined }
}

function fakeState(storage: ReturnType<typeof fakeStorage>): DurableObjectState {
  return { storage, blockConcurrencyWhile: async (callback: () => Promise<void>) => callback() } as unknown as DurableObjectState
}
