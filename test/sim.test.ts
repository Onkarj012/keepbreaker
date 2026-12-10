import { describe, expect, it } from 'vitest'
import { createMatch, deploy, enqueue, step } from '../src/shared/game'
import type { GameInput } from '../src/shared/types'

const empty: GameInput[] = []

describe('game rules', () => {
  it('regenerates energy at the regular and overtime rates', () => {
    const state = createMatch(['a', 'b'])
    step(state, empty, 2.5)
    expect(state.players.a.energy).toBe(6)
    state.time = 120
    step(state, empty, 1.25)
    expect(state.players.a.energy).toBe(7)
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

  it('keeps the champion and rotates the challenger after a win or draw', () => {
    const state = createMatch(['a', 'b'])
    expect(enqueue(['a', 'b', 'c'], state, 'a')).toEqual(['a', 'c', 'b'])
    expect(enqueue(['a', 'b', 'c'], state, null)).toEqual(['a', 'c', 'b'])
  })

  it('forfeits a player after a 10 second disconnect', () => {
    const state = createMatch(['a', 'b'])
    state.disconnected.a = 0
    step(state, empty, 10)
    expect(state.result?.winner).toBe('b')
  })
})
