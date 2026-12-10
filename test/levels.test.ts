import { describe, expect, it } from 'vitest'
import { createMatch } from '../src/shared/game'
import { evaluateGoal, isLevelUnlocked, SIEGE_LEVELS, starsForResult } from '../src/shared/levels'

describe('siege level rules', () => {
  it('awards the first star only for a keep destroyed before the time limit', () => {
    const level = SIEGE_LEVELS[0]
    const state = createMatch(['hero', 'enemy'])
    state.result = { winner: 'hero', reason: 'keep' }
    state.time = 80
    state.towers = state.towers.filter((tower) => tower.id !== 'hero-left')
    expect(starsForResult(level, state)).toBe(1)
    state.time = level.timeLimit + 1
    expect(starsForResult(level, state)).toBe(0)
    state.time = 40
    state.result = { winner: 'hero', reason: 'timeout' }
    expect(starsForResult(level, state)).toBe(0)
  })

  it('checks the keep-your-side-tower goal', () => {
    const level = SIEGE_LEVELS[0]
    const state = createMatch(['hero', 'enemy'])
    state.result = { winner: 'hero', reason: 'keep' }
    expect(evaluateGoal(level.goals[0], state, level)).toBe(true)
    state.towers = state.towers.filter((tower) => tower.id !== 'hero-left')
    expect(evaluateGoal(level.goals[0], state, level)).toBe(false)
  })

  it('checks the finish-with-time-left goal', () => {
    const level = SIEGE_LEVELS[0]
    const state = createMatch(['hero', 'enemy'])
    state.result = { winner: 'hero', reason: 'keep' }
    state.time = 70
    expect(evaluateGoal(level.goals[1], state, level)).toBe(true)
    state.time = 71
    expect(evaluateGoal(level.goals[1], state, level)).toBe(false)
  })

  it('checks the energy-spent goal', () => {
    const level = SIEGE_LEVELS[1]
    const state = createMatch(['hero', 'enemy'])
    state.result = { winner: 'hero', reason: 'keep' }
    expect(evaluateGoal(level.goals[1], state, level, 39)).toBe(true)
    expect(evaluateGoal(level.goals[1], state, level, 40)).toBe(false)
  })

  it('unlocks the next level after earning one star', () => {
    expect(isLevelUnlocked(1, [])).toBe(true)
    expect(isLevelUnlocked(2, [0])).toBe(false)
    expect(isLevelUnlocked(2, [1])).toBe(true)
  })
})
