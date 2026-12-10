import { CARDS } from '../shared/constants'
import { enqueue } from '../shared/game'
import type { GameState, RoomState } from '../shared/types'

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function clock(seconds: number): string {
  return `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`
}

export function toast(app: HTMLElement, message: string): void {
  const el = app.querySelector<HTMLElement>('#toast')
  if (!el) return
  el.textContent = message
  el.classList.add('show')
  setTimeout(() => { el.classList.remove('show'); el.textContent = '' }, 1800)
}

export function renderEmotes(app: HTMLElement, state: RoomState): void {
  const container = app.querySelector<HTMLElement>('#emotes')
  if (!container) return
  const keys = new Set(state.emotes.map((item) => `${item.time}:${item.name}:${item.id}`))
  for (const node of [...container.querySelectorAll<HTMLElement>('[data-key]')]) if (!keys.has(node.dataset.key ?? '')) node.remove()
  for (const item of state.emotes) {
    const key = `${item.time}:${item.name}:${item.id}`
    if (container.querySelector(`[data-key="${CSS.escape(key)}"]`)) continue
    const node = document.createElement('span')
    node.className = 'floating'; node.dataset.key = key; node.textContent = `${item.name} ${item.id}`
    container.appendChild(node)
  }
}

export function resultMarkup(game: GameState, state: RoomState, playerId: string | null): string {
  const winner = game.result!.winner
  const participant = playerId !== null && game.playerOrder.includes(playerId)
  const viewerWinner = winner === playerId
  const title = participant ? (viewerWinner ? 'VICTORY' : winner ? 'DEFEAT' : 'DRAW') : winner ? `${escapeHtml(game.players[winner].name)} wins` : 'Draw'
  const bottom = playerId && game.playerOrder[1] === playerId ? game.playerOrder[1] : game.playerOrder[0]
  const champ = game.playerOrder.find((id) => id !== bottom)!
  const nextQueue = enqueue(state.queue.filter((id) => state.presence[id] !== false), game, winner, new Set(state.players.filter((player) => state.presence[player.id] !== false).map((player) => player.id)))
  const next = nextQueue.slice(0, 2).map((id) => escapeHtml(state.players.find((p) => p.id === id)?.name ?? 'Player'))
  const ownId = participant ? playerId! : bottom
  const otherId = game.playerOrder.find((id) => id !== ownId)!
  const ownCrowns = crowns(game.players[ownId].crowns)
  const otherCrowns = crowns(game.players[otherId].crowns)
  const ownLabel = participant ? 'You' : escapeHtml(game.players[ownId].name)
  const otherLabel = participant ? 'Them' : escapeHtml(game.players[otherId].name)
  const streak = winner ? state.scoreboard[winner]?.streak ?? 0 : 0
  return `<div class="result"><h1>${title}</h1><div class="result-sides"><span>${ownLabel} ${ownCrowns}</span><span>${otherLabel} ${otherCrowns}</span></div><p>${escapeHtml(game.players[champ].name)} ${game.players[champ].crowns} · ${game.players[bottom].crowns} ${escapeHtml(game.players[bottom].name)}</p>${streak > 0 && winner ? `<small>${escapeHtml(game.players[winner].name)} is on a ${streak}-win streak</small>` : ''}<small>Next: ${next.join(' vs ') || 'waiting'} in ${Math.max(0, 5 - Math.floor(state.resultTime))}..</small></div>`
}

function crowns(count: number): string {
  return [0, 1, 2].map((i) => `<i class="${count > i ? 'filled' : ''}">♛</i>`).join('')
}
