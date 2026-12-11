import { ARENA, CARDS } from '../shared/constants'
import { canDeploy } from '../shared/game'
import type { CardName, CombatEvent, GameState } from '../shared/types'

export type Ghost = { x: number; y: number; visible: boolean }
export type VisualEffect = { kind: 'damage' | 'flash' | 'arrow' | 'burst' | 'ice' | 'fireball'; x: number; y: number; born: number; text?: string; fromX?: number; fromY?: number }

export function arenaTransform(width: number, height: number): { scale: number; offsetX: number; offsetY: number } {
  const scale = Math.min(width / ARENA.width, height / ARENA.height)
  return { scale, offsetX: (width - ARENA.width * scale) / 2, offsetY: (height - ARENA.height * scale) / 2 }
}

export function resizeCanvas(canvas: HTMLCanvasElement): void {
  const rect = canvas.getBoundingClientRect()
  const ratio = window.devicePixelRatio || 1
  const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio)
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
}

export function arenaPoint(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect()
  const { scale, offsetX, offsetY } = arenaTransform(rect.width, rect.height)
  return { x: (clientX - rect.left - offsetX) / scale, y: (clientY - rect.top - offsetY) / scale }
}

export function effectsFromEvents(events: CombatEvent[]): VisualEffect[] {
  const born = performance.now()
  const effects: VisualEffect[] = []
  for (const event of events) {
    if (event.kind === 'towerFell') effects.push({ kind: 'burst', x: event.x, y: event.y, born })
    else if (event.kind === 'spell') effects.push({ kind: event.card === 'Fireball' ? 'fireball' : 'ice', x: event.x, y: event.y, born })
    else if (event.kind === 'hit' || event.kind === 'shot') {
      effects.push({ kind: 'damage', x: event.x, y: event.y, born, text: `-${Math.round(event.damage)}` })
      effects.push({ kind: 'flash', x: event.x, y: event.y, born })
      if (event.kind === 'shot' || event.card === 'Longbow') effects.push({ kind: 'arrow', x: event.x, y: event.y, fromX: event.fromX, fromY: event.fromY, born })
    }
  }
  return effects
}

export function drawArena(canvas: HTMLCanvasElement, game: GameState | null, flip: boolean, active: boolean, selected: CardName | null, ghost: Ghost, effects: VisualEffect[], liveRoom: { game: GameState | null; playerId: string | null }): { tileScaleX: number; tileScaleY: number } {
  const ctx = canvas.getContext('2d')!
  const width = canvas.width, height = canvas.height
  const { scale, offsetX, offsetY } = arenaTransform(width, height)
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height); ctx.fillStyle = '#26352a'; ctx.fillRect(0, 0, width, height)
  ctx.save(); ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY)
  const gradient = ctx.createLinearGradient(0, 0, 0, ARENA.height)
  gradient.addColorStop(0, '#526c51'); gradient.addColorStop(.5, '#637b58'); gradient.addColorStop(1, '#495f48')
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, ARENA.width, ARENA.height)
  for (let x = 0; x < ARENA.width; x++) for (let y = 0; y < ARENA.height; y++) {
    ctx.fillStyle = (x + y) % 2 ? '#ffffff07' : '#13291a09'; ctx.fillRect(x, y, 1, 1)
  }
  ctx.fillStyle = '#388aa0'; ctx.fillRect(0, ARENA.riverTop, ARENA.width, ARENA.riverBottom - ARENA.riverTop)
  ctx.fillStyle = '#af9869'; for (const x of ARENA.bridges) ctx.fillRect(x - 1, ARENA.riverTop, 2, ARENA.riverBottom - ARENA.riverTop)

  if (selected && active) {
    if (CARDS[selected].type === 'spell') { ctx.fillStyle = '#d4ed7f20'; ctx.fillRect(0, 0, ARENA.width, ARENA.height) }
    else { ctx.fillStyle = '#d4ed7f2b'; ctx.fillRect(0, ARENA.riverBottom, ARENA.width, ARENA.height - ARENA.riverBottom) }
    if (game) {
      const enemy = flip ? game.playerOrder[0] : game.playerOrder[1]
      for (const [lane, x] of [['left', 0], ['right', 9]] as const) if (!game.towers.some((tower) => tower.owner === enemy && tower.id === `${enemy}-${lane}`)) {
        ctx.fillStyle = '#d4ed7f35'; ctx.fillRect(x, 9, 9, 6)
      }
    }
  }
  if (game) {
    const bottomId = flip ? game.playerOrder[1] : game.playerOrder[0]
    for (const tower of game.towers) {
      const y = flip ? ARENA.height - tower.y : tower.y, own = tower.owner === bottomId
      ctx.fillStyle = own ? '#418de7' : '#db5148'; ctx.beginPath(); ctx.roundRect(tower.x - .7, y - .55, 1.4, 1.1, .22); ctx.fill()
      ctx.strokeStyle = own ? '#f2ca61' : '#ffd2ca'; ctx.lineWidth = .09; ctx.stroke()
      ctx.fillStyle = '#211f1c'; ctx.fillRect(tower.x - .6, y - .82, 1.2, .08)
      ctx.fillStyle = '#8edb77'; ctx.fillRect(tower.x - .6, y - .82, 1.2 * Math.max(0, tower.hp / tower.maxHp), .08)
      ctx.fillStyle = '#fff'; ctx.globalAlpha = 1; ctx.font = '1.15px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(tower.kind === 'keep' ? '🏰' : '🗼', tower.x, y + .17)
      if (tower.frozen > 0) { ctx.fillStyle = '#8ce9ff44'; ctx.beginPath(); ctx.arc(tower.x, y, .85, 0, Math.PI * 2); ctx.fill() }
    }
    for (const unit of game.units) {
      const y = flip ? ARENA.height - unit.y : unit.y, own = unit.owner === bottomId
      ctx.globalAlpha = 1; ctx.fillStyle = '#0005'; ctx.beginPath(); ctx.ellipse(unit.x, y + .28, .35, .12, 0, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = own ? '#f0c65c' : '#f05c56'; ctx.lineWidth = .1; ctx.beginPath(); ctx.ellipse(unit.x, y + .22, .4, .18, 0, 0, Math.PI * 2); ctx.stroke()
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.font = '1.45px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[unit.card].emoji, unit.x, y + .12)
      ctx.fillStyle = '#1f2922'; ctx.fillRect(unit.x - .32, y - .45, .64, .07); ctx.fillStyle = '#84dc74'; ctx.fillRect(unit.x - .32, y - .45, .64 * Math.max(0, unit.hp / unit.maxHp), .07)
      if (unit.frozen > 0) { ctx.fillStyle = '#73dfff66'; ctx.beginPath(); ctx.arc(unit.x, y, .55, 0, Math.PI * 2); ctx.fill() }
    }
    for (const pending of game.pending) {
      const duration = pending.card === 'Fireball' ? .8 : 1, progress = Math.max(0, Math.min(1, 1 - pending.delay / duration))
      const x = pending.card === 'Fireball' ? pending.startX + (pending.x - pending.startX) * progress : pending.x
      const worldY = pending.card === 'Fireball' ? pending.startY + (pending.y - pending.startY) * progress : pending.y
      ctx.globalAlpha = .55; ctx.font = '1px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[pending.card].emoji, x, (flip ? ARENA.height - worldY : worldY) + .15); ctx.globalAlpha = 1
      if (pending.card !== 'Fireball') { ctx.strokeStyle = '#fff9'; ctx.lineWidth = .04; ctx.beginPath(); ctx.arc(pending.x, flip ? ARENA.height - pending.y : pending.y, .5 * progress, 0, Math.PI * 2); ctx.stroke() }
    }
  }
  if (selected && active && ghost.visible) {
    const y = flip ? ARENA.height - ghost.y : ghost.y
    const valid = liveRoom.game && liveRoom.playerId ? canDeploy(liveRoom.game, liveRoom.playerId, selected, ghost.x, ghost.y) : false
    ctx.globalAlpha = .5; ctx.font = '1.05px sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(CARDS[selected].emoji, ghost.x, y + .12); ctx.globalAlpha = 1
    const def = CARDS[selected]
    if (def.type === 'spell') { ctx.strokeStyle = '#eee8'; ctx.lineWidth = .05; ctx.beginPath(); ctx.arc(ghost.x, y, def.radius, 0, Math.PI * 2); ctx.stroke() }
    if (!valid) { ctx.fillStyle = '#ee726655'; ctx.beginPath(); ctx.arc(ghost.x, y, .6, 0, Math.PI * 2); ctx.fill() }
  }
  const now = performance.now()
  for (const effect of effects) {
    const age = (now - effect.born) / 1000, y = flip ? ARENA.height - effect.y : effect.y
    if (age > .9) continue
    if (effect.kind === 'damage') { ctx.fillStyle = `rgba(255,255,255,${1 - age})`; ctx.font = '.35px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(effect.text ?? '', effect.x, y - age * .5) }
    else if (effect.kind === 'flash') { ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - age * 5)})`; ctx.beginPath(); ctx.arc(effect.x, y, .5, 0, Math.PI * 2); ctx.fill() }
    else if (effect.kind === 'arrow') { ctx.strokeStyle = `rgba(255,255,225,${1 - age})`; ctx.lineWidth = .06; ctx.beginPath(); ctx.moveTo(effect.fromX!, flip ? ARENA.height - effect.fromY! : effect.fromY!); ctx.lineTo(effect.x, y); ctx.stroke() }
    else if (effect.kind === 'burst') {
      ctx.strokeStyle = `rgba(255,220,150,${1 - age})`; ctx.lineWidth = .06
      for (let shard = 0; shard < 8; shard++) { const angle = shard * Math.PI / 4, distance = age * 3; ctx.beginPath(); ctx.moveTo(effect.x + Math.cos(angle) * distance, y + Math.sin(angle) * distance); ctx.lineTo(effect.x + Math.cos(angle) * (distance + .4), y + Math.sin(angle) * (distance + .4)); ctx.stroke() }
    } else {
      const fire = effect.kind === 'fireball'
      ctx.strokeStyle = `${fire ? '#ff9d50' : '#85eaff'}${Math.round((1 - age) * 255).toString(16).padStart(2, '0')}`
      ctx.lineWidth = .08; ctx.beginPath(); ctx.arc(effect.x, y, age * (fire ? 2.5 : 3), 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = `rgba(255,255,255,${Math.max(0, .45 - age)})`; ctx.beginPath(); ctx.arc(effect.x, y, .5, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.globalAlpha = 1; ctx.restore()
  return { tileScaleX: scale, tileScaleY: scale }
}
