import { ARENA, CARDS, STARTING_DECK } from '../shared/constants'
import { canDeploy } from '../shared/game'
import type { CardName, RoomState } from '../shared/types'
import { isMuted, playSound, toggleMute, unlockAudio } from './audio'
import { openRoomSocket, sendEmote, type RoomMessage } from './net'
import { arenaPoint, drawArena, effectsFromEvents, resizeCanvas, type Ghost, type VisualEffect } from './render'
import { clock, escapeHtml, renderEmotes, resultMarkup, toast } from './ui'
import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!
declare global { interface Window { __keepbreakerRender?: { towers: number; units: number; tick: number; frames: number; events: string[]; tileScaleX: number; tileScaleY: number }; __keepbreakerDisconnect?: () => void } }
declare global { interface ImportMeta { readonly env: { readonly DEV: boolean; readonly MODE: string } } }
const pathCode = location.pathname.match(/^\/r\/([A-Z0-9]{4})/i)?.[1]?.toUpperCase()
const tokenKey = 'keepbreaker-token'
let token = safeStorage('get', tokenKey) || crypto.randomUUID()
safeStorage('set', tokenKey, token)
let room: RoomState | null = null
let previousRoom: RoomState | null = null
let snapshotAt = 0
let playerId: string | null = null
let selected: CardName | null = null
let dragCard: CardName | null = null
let dragOrigin = { x: 0, y: 0 }
let dragMoved = false
let ghost: Ghost = { x: 9, y: 24, visible: false }
let socket: WebSocket | null = null
let reconnectTimer = 0
let renderFrame = 0
let currentCode = pathCode ?? ''
let roleName = safeStorage('get', 'keepbreaker-name') ?? ''
let joinOnly = Boolean(pathCode)
let lastCards = '', lastLobby = '', lastHud = '', lastOverlay = '', lastNext = '', lastMute = ''
let overtimeUntil = 0
let shakeUntil = 0
let effects: VisualEffect[] = []
let lastCountdown = 0
let lastEventTick = -1
let wasResult = false
let renderFrames = 0
let resizeObserver: ResizeObserver | null = null
let lobbyExpanded = false
let emotesOpen = false
const fast = new URLSearchParams(location.search).get('fast') === '1'
document.addEventListener('pointerdown', unlockAudio, { once: true })

function safeStorage(action: 'get' | 'set', key: string, value?: string): string | null {
  try {
    if (action === 'get') return localStorage.getItem(key)
    localStorage.setItem(key, value ?? '')
  } catch { return null }
  return null
}

function landing(): void {
  app.innerHTML = joinOnly
    ? `<main class="entry join-entry"><div class="brand">♜ <span>KEEPBREAKER</span></div><h1>Joining room ${escapeHtml(currentCode)}</h1><label>Nickname<input id="nickname" maxlength="16" placeholder="Your name" value="${escapeHtml(roleName)}" autocomplete="nickname"></label><button class="primary" id="join">Join room</button><a class="micro" id="create-own" href="/">Create your own room</a><div id="toast"></div></main>`
    : `<main class="entry"><div class="brand">♜ <span>KEEPBREAKER</span></div><p class="tag">Hold the river. Break the keep.</p><label>Nickname<input id="nickname" maxlength="16" placeholder="Your name" value="${escapeHtml(roleName)}" autocomplete="nickname"></label><button class="primary" id="create">Create room</button><div class="join"><input id="code" maxlength="4" placeholder="ROOM CODE" aria-label="Room code"><button id="join">Join room</button></div><p class="micro">1v1 lane battles · friends spectate and queue</p><div id="toast"></div></main>`
  app.querySelector('#create')?.addEventListener('click', () => { readName(); void createRoom() })
  app.querySelector('#join')!.addEventListener('click', () => { readName(); enter(joinOnly ? currentCode : (app.querySelector<HTMLInputElement>('#code')!.value || '').toUpperCase()) })
  app.querySelector<HTMLInputElement>('#nickname')!.addEventListener('keydown', (event) => { if (event.key === 'Enter') app.querySelector<HTMLButtonElement>(joinOnly ? '#join' : '#create')?.click() })
  app.querySelector<HTMLInputElement>('#code')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') app.querySelector<HTMLButtonElement>('#join')?.click() })
  app.querySelector('#create-own')?.addEventListener('click', (event) => { event.preventDefault(); joinOnly = false; currentCode = ''; history.pushState({}, '', '/'); landing() })
}

async function createRoom(): Promise<void> {
  try {
    const response = await fetch('/api/rooms', { method: 'POST' })
    if (!response.ok) throw new Error('Could not create room. Try again.')
    const data = await response.json() as { code: string }
    joinOnly = false
    enter(data.code)
  } catch (error) { toast(app, error instanceof Error ? error.message : 'Could not create room.') }
}

function readName(): void {
  roleName = app.querySelector<HTMLInputElement>('#nickname')?.value.trim() || 'Player'
  safeStorage('set', 'keepbreaker-name', roleName)
}

function enter(code: string): void {
  if (!/^[A-Z0-9]{4}$/.test(code)) { toast(app, 'Enter a four-character room code.'); return }
  if (currentCode && currentCode !== code) { room = null; previousRoom = null; playerId = null; selected = null; effects = [] }
  if (socket) { socket.onclose = null; socket.close(); socket = null }
  if (reconnectTimer) clearTimeout(reconnectTimer)
  stopLoop()
  currentCode = code
  if (location.pathname !== `/r/${code}`) history.pushState({}, '', `/r/${code}${fast ? '?fast=1' : ''}`)
  renderRoom()
  startLoop()
  connect()
}

function connect(): void {
  const connection = openRoomSocket(currentCode, roleName, token, (message) => onRoomMessage(connection, message), () => onSocketClose(connection))
  socket = connection
}

function onRoomMessage(connection: WebSocket, message: RoomMessage): void {
  if (socket !== connection || !['state', 'welcome', 'joined'].includes(message.type)) return
  previousRoom = room
  snapshotAt = performance.now()
  room = message.room
  if (message.type === 'joined') playerId = message.playerId ?? null
  if (room.game) {
    const tickEvents = room.game.events ?? []
    if (room.game.tick !== lastEventTick) {
      effects.push(...effectsFromEvents(tickEvents))
      for (const event of tickEvents) {
        if (event.kind === 'towerFell') { shakeUntil = performance.now() + 200; playSound('tower') }
        else if (event.kind === 'spell') playSound(event.card === 'Fireball' ? 'fireball' : 'frost')
        else if (event.kind === 'shot') playSound('arrow')
        else if (event.kind === 'hit') playSound(event.card === 'Longbow' ? 'arrow' : 'hit')
      }
      lastEventTick = room.game.tick
    }
    if (!previousRoom?.game?.overtime && room.game.overtime) { overtimeUntil = performance.now() + 2200; playSound('overtime') }
    if (!wasResult && room.game.result) playSound(room.game.result.winner === playerId ? 'victory' : room.game.result.winner ? 'defeat' : 'countdown')
    wasResult = Boolean(room.game.result)
  } else wasResult = false
  if (!lastCountdown && room.countdown > 0) playSound('countdown')
  if (room.countdown > 0 && Math.ceil(room.countdown) < lastCountdown) playSound('countdown')
  lastCountdown = Math.ceil(room.countdown)
  effects = effects.filter((effect) => performance.now() - effect.born < 1000)
  paintUI()
}

function onSocketClose(connection: WebSocket): void {
  if (socket !== connection) return
  socket = null
  const status = document.querySelector('#connection')
  if (status) status.textContent = 'Reconnecting…'
  reconnectTimer = window.setTimeout(() => { if (location.pathname === `/r/${currentCode}`) connect() }, 1000)
}

function renderRoom(): void {
  lastCards = ''; lastLobby = ''; lastHud = ''; lastOverlay = ''; lastNext = ''; lastMute = ''
  app.innerHTML = `<main class="game"><header><div class="brand small">♜ <span>KEEPBREAKER</span></div><div class="header-actions"><button class="share" id="mute" aria-label="Mute sound"></button><button class="share" id="copy">Copy invite</button></div></header><div class="hud" id="hud"></div><div class="spectate" id="spectate"></div><section class="arena"><canvas id="board" width="720" height="1280"></canvas><div class="overlay" id="overlay"></div><div class="emote-pop" id="emotes"></div><div id="toast"></div></section><div class="energy"><span>ENERGY</span><div class="energy-track"><i id="energyfill"></i></div><strong id="energylabel">5 / 10</strong></div><section class="cards" id="cards"></section><section class="next" id="next"></section><div class="social"><button id="emote-toggle">Emotes</button><nav class="emote-bar" id="emote-menu"><button>😂</button><button>😡</button><button>👏</button><button>🔥</button><button>😭</button><button>GG</button></nav></div><section class="lobby" id="lobby"></section></main>`
  app.querySelector('#copy')!.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/r/${currentCode}`); toast(app, 'Invite link copied') }
    catch { toast(app, `${location.origin}/r/${currentCode}`) }
  })
  app.querySelector('#mute')!.addEventListener('click', () => { unlockAudio(); toggleMute(); updateMute() })
  app.querySelector('#emote-toggle')!.addEventListener('click', () => { emotesOpen = !emotesOpen; app.querySelector('#emote-menu')!.classList.toggle('open', emotesOpen) })
  app.querySelectorAll('.emote-bar button').forEach((button) => button.addEventListener('click', () => { sendEmote(socket, button.textContent ?? ''); emotesOpen = false; app.querySelector('#emote-menu')!.classList.remove('open') }))
  app.querySelector('#lobby')!.addEventListener('click', () => { lobbyExpanded = !lobbyExpanded; paintUI() })
  const canvas = app.querySelector<HTMLCanvasElement>('#board')!
  resizeCanvas(canvas)
  resizeObserver?.disconnect()
  resizeObserver = new ResizeObserver(() => resizeCanvas(canvas))
  resizeObserver.observe(canvas)
  window.addEventListener('resize', onWindowResize)
  canvas.addEventListener('pointermove', (event) => { if (dragCard) updateGhost(canvas, event.clientX, event.clientY, true) })
  canvas.addEventListener('pointerleave', () => { if (!dragCard) ghost.visible = false })
  canvas.addEventListener('pointerdown', (event) => {
    if (dragCard) return
    if (selected) tryDeploy(canvas, event.clientX, event.clientY)
  })
  app.removeEventListener('pointerdown', onCardPointerDown)
  app.addEventListener('pointerdown', onCardPointerDown)
  document.addEventListener('pointermove', onDocumentPointerMove)
  document.addEventListener('pointerup', onDocumentPointerUp, { once: false })
  document.addEventListener('pointercancel', onDocumentPointerCancel)
  paintUI()
  updateMute()
}

function onCardPointerDown(event: PointerEvent): void {
  const cardButton = (event.target as HTMLElement).closest<HTMLButtonElement>('.card')
  if (!cardButton) return
  const card = cardButton.dataset.card as CardName
  if (!isActivePlayer()) return
  unlockAudio()
  selected = card; dragCard = card
  dragOrigin = { x: event.clientX, y: event.clientY }; dragMoved = false
  const canvas = app.querySelector<HTMLCanvasElement>('#board')
  if (canvas) updateGhost(canvas, event.clientX, event.clientY, true)
  paintUI()
}

function onDocumentPointerMove(event: PointerEvent): void {
  if (!dragCard) return
  if (Math.hypot(event.clientX - dragOrigin.x, event.clientY - dragOrigin.y) > 8) dragMoved = true
  const canvas = app.querySelector<HTMLCanvasElement>('#board')
  if (canvas) updateGhost(canvas, event.clientX, event.clientY, true)
}

function onDocumentPointerUp(event: PointerEvent): void {
  if (!dragCard) return
  const canvas = app.querySelector<HTMLCanvasElement>('#board')
  const target = document.elementFromPoint(event.clientX, event.clientY)
  if (canvas && target?.closest('#board')) tryDeploy(canvas, event.clientX, event.clientY, true)
  else { dragCard = null; ghost.visible = false; if (dragMoved) selected = null; dragMoved = false; paintUI() }
}

function onDocumentPointerCancel(): void {
  if (!dragCard) return
  selected = null; dragCard = null; dragMoved = false; ghost.visible = false
  paintUI()
}

function onWindowResize(): void {
  const canvas = app.querySelector<HTMLCanvasElement>('#board')
  if (canvas) resizeCanvas(canvas)
}

function updateGhost(canvas: HTMLCanvasElement, x: number, y: number, lift: boolean): void {
  const point = arenaPoint(canvas, x, y)
  const side = room?.game?.playerOrder.indexOf(playerId ?? '') ?? 0
  const offset = lift ? 1.5 : 0
  const visualY = point.y - offset
  ghost = { x: point.x, y: side === 1 ? ARENA.height - visualY : visualY, visible: true }
}

function tryDeploy(canvas: HTMLCanvasElement, clientX: number, clientY: number, fromDrag = false): void {
  const card = dragCard ?? selected
  if (!card || !room?.game || !playerId || !isActivePlayer()) return
  const point = arenaPoint(canvas, clientX, clientY)
  const side = room.game.playerOrder.indexOf(playerId)
  const world = { x: point.x, y: side === 1 ? ARENA.height - point.y : point.y }
  if (fromDrag) world.y += side === 1 ? 1.5 : -1.5
  if (!canDeploy(room.game, playerId, card, world.x, world.y)) {
    toast(app, room.game.players[playerId].energy < CARDS[card].cost ? 'Not enough energy' : 'Deploy on your side')
    if (fromDrag) { dragCard = null; dragMoved = false; ghost.visible = false }
    return
  }
  if (!socket || socket.readyState !== WebSocket.OPEN) { toast(app, 'Reconnecting…'); if (fromDrag) { dragCard = null; dragMoved = false; ghost.visible = false }; return }
  unlockAudio(); playSound('deploy')
  try { socket.send(JSON.stringify({ type: 'play', card, ...world })) } catch {
    toast(app, 'Reconnecting…'); selected = null; dragCard = null; dragMoved = false; ghost.visible = false; paintUI(); return
  }
  selected = null; dragCard = null; ghost.visible = false; paintUI()
}

function isActivePlayer(): boolean { return Boolean(room?.game?.playerOrder.includes(playerId ?? '')) }

function paintUI(): void {
  if (!room) return
  const game = room.game
  const me = room.players.find((player) => player.id === playerId)
  const active = game?.playerOrder.includes(playerId ?? '') ?? false
  const flip = active && game?.playerOrder[1] === playerId
  const viewer = flip ? game?.playerOrder[1] : game?.playerOrder[0]
  const player = game && active && viewer ? game.players[viewer] : null
  const bottomId = active && flip ? game?.playerOrder[1] : game?.playerOrder[0]
  const topId = game?.playerOrder.find((id) => id !== bottomId)
  const hudMarkup = game ? `<div class="matchtop"><span>${escapeHtml(game.players[topId!].name)} <b>${game.players[topId!].crowns} ♛</b></span><strong>${game.result ? 'RESULT' : game.time < 120 ? clock(120 - game.time) : `OT ${clock(150 - game.time)}`}</strong><span>${escapeHtml(game.players[bottomId!].name)} <b>${game.players[bottomId!].crowns} ♛</b></span></div>` : `<div class="matchtop"><span>ROOM ${escapeHtml(currentCode)}</span><strong>LOBBY</strong></div>`
  if (hudMarkup !== lastHud) { app.querySelector('#hud')!.innerHTML = hudMarkup; lastHud = hudMarkup }
  const spectators = game && !active ? `<div class="spectate-bar">SPECTATING · ${escapeHtml(game.players[game.playerOrder[0]].name)} vs ${escapeHtml(game.players[game.playerOrder[1]].name)}</div>` : ''
  if (app.querySelector('#spectate')!.innerHTML !== spectators) app.querySelector('#spectate')!.innerHTML = spectators
  const overlayMarkup = room.countdown > 0 ? `<div class="countdown"><small>BATTLE BEGINS</small><strong>${Math.ceil(room.countdown)}</strong></div>` : game?.result ? resultMarkup(game, room, playerId) : ''
  if (overlayMarkup !== lastOverlay) { app.querySelector('#overlay')!.innerHTML = overlayMarkup; lastOverlay = overlayMarkup }
  const amount = player?.energy ?? 5
  app.querySelector<HTMLElement>('#energyfill')!.style.width = `${amount * 10}%`
  app.querySelector<HTMLElement>('#energylabel')!.textContent = active ? `${amount.toFixed(1)} / 10` : game ? 'WATCHING' : '5 / 10'
  const cards = app.querySelector<HTMLElement>('#cards')!
  const hand = player?.hand ?? STARTING_DECK.slice(0, 4)
  const cardMarkup = hand.map((card) => `<button class="card ${selected === card ? 'chosen' : ''}" data-card="${card}" ${active ? '' : 'disabled'}><span class="face">${CARDS[card].emoji}</span><span class="cardname">${card}</span><span class="cost">${CARDS[card].cost}</span></button>`).join('')
  if (cardMarkup !== lastCards) {
    cards.innerHTML = cardMarkup; lastCards = cardMarkup
    cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => button.addEventListener('click', () => { if (!active) return; selected = button.dataset.card as CardName; paintUI() }))
  }
  cards.classList.toggle('disabled-hand', Boolean(game && !active))
  cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => { const card = button.dataset.card as CardName; button.classList.toggle('unaffordable', amount < CARDS[card].cost) })
  const next = player ? player.deck[(player.deck.indexOf(player.hand[3]) + 1) % player.deck.length] : STARTING_DECK[4]
  const nextMarkup = `<span>Next</span><b>${CARDS[next].emoji} ${next}</b>${selected ? '<small>Drag to deploy or tap the arena</small>' : ''}`
  if (nextMarkup !== lastNext) { app.querySelector('#next')!.innerHTML = nextMarkup; lastNext = nextMarkup }
  const queue = room.queue.filter((id) => room!.presence[id] !== false)
  const lobbyMarkup = `<strong>ROOM ${escapeHtml(currentCode)}</strong><span id="connection">${me ? `You: ${escapeHtml(me.name)}` : 'Connecting…'}</span><span class="lobby-summary">${room.players.length} in room · scores <b>▾</b></span><ol>${queue.map((id, i) => { const participant = room!.players.find((p) => p.id === id); const score = room!.scoreboard[id]; return `<li>${i + 1}. ${escapeHtml(participant?.name ?? 'Player')} ${id === playerId ? '(you)' : ''}${score ? ` · ${score.wins}W ${score.crowns}♛ · streak ${score.streak}/${score.bestStreak}` : ''}</li>` }).join('')}</ol><small>${active ? 'You are playing' : game ? 'Spectating live match' : room!.countdown > 0 ? 'Match starting…' : 'Waiting for a challenger'}</small>`
  if (lobbyMarkup !== lastLobby) { app.querySelector('#lobby')!.innerHTML = lobbyMarkup; lastLobby = lobbyMarkup }
  app.querySelector('#lobby')!.classList.toggle('compact', !lobbyExpanded)
  app.querySelector('#lobby')!.classList.toggle('expanded', lobbyExpanded)
  app.querySelector('#lobby')!.classList.toggle('counting', room.countdown > 0)
  renderEmotes(app, room)
}

function updateMute(): void {
  const button = app.querySelector<HTMLButtonElement>('#mute')
  if (!button) return
  const value = isMuted() ? 'Sound off' : 'Sound on'
  if (lastMute !== value) { button.textContent = isMuted() ? '🔇' : '🔊'; button.setAttribute('aria-label', value); lastMute = value }
}

function startLoop(): void { if (renderFrame !== 0) return; renderFrame = requestAnimationFrame(drawFrame) }
function stopLoop(): void { if (renderFrame) cancelAnimationFrame(renderFrame); renderFrame = 0 }
function drawFrame(): void {
  renderFrame = 0
  const canvas = app.querySelector<HTMLCanvasElement>('#board')
  if (canvas) {
    const game = interpolatedGame(room?.game ?? null)
    const active = game?.playerOrder.includes(playerId ?? '') ?? false
    const flip = active && game?.playerOrder[1] === playerId
    app.querySelector('.game')?.classList.toggle('shaking', performance.now() < shakeUntil)
    const banner = app.querySelector<HTMLElement>('#overtime-banner') ?? document.createElement('div')
    if (!banner.id) { banner.id = 'overtime-banner'; banner.className = 'overtime'; app.querySelector('.arena')?.appendChild(banner) }
    banner.textContent = performance.now() < overtimeUntil ? 'OVERTIME · 2× ENERGY' : ''
    banner.hidden = performance.now() >= overtimeUntil
    const { tileScaleX, tileScaleY } = drawArena(canvas, game, flip, active, selected, ghost, effects, { game: room?.game ?? null, playerId })
    const localDev = ['localhost', '127.0.0.1'].includes(location.hostname)
    if (import.meta.env.MODE === 'development' || (fast && localDev)) {
      window.__keepbreakerRender = { towers: game?.towers.length ?? 0, units: game?.units.length ?? 0, tick: game?.tick ?? -1, frames: ++renderFrames, events: room?.game?.events.map((event) => event.kind) ?? [], tileScaleX, tileScaleY }
      window.__keepbreakerDisconnect = () => socket?.close()
    }
    effects = effects.filter((effect) => performance.now() - effect.born < 1000)
  }
  if (app.querySelector('.game')) renderFrame = requestAnimationFrame(drawFrame)
}

function interpolatedGame(game: RoomState['game']): RoomState['game'] {
  const previous = previousRoom?.game
  if (!game || !previous || game.playerOrder.some((id, index) => id !== previous.playerOrder[index])) return game
  const alpha = Math.min(1, Math.max(0, (performance.now() - snapshotAt) / 50))
  const oldUnits = new Map(previous.units.map((unit) => [unit.id, unit]))
  return { ...game, units: game.units.map((unit) => { const old = oldUnits.get(unit.id); return old ? { ...unit, x: old.x + (unit.x - old.x) * alpha, y: old.y + (unit.y - old.y) * alpha } : unit }) }
}

function cleanRoom(): void {
  stopLoop()
  resizeObserver?.disconnect(); resizeObserver = null
  window.removeEventListener('resize', onWindowResize)
  app.removeEventListener('pointerdown', onCardPointerDown)
  document.removeEventListener('pointermove', onDocumentPointerMove)
  document.removeEventListener('pointerup', onDocumentPointerUp)
  document.removeEventListener('pointercancel', onDocumentPointerCancel)
  if (socket) { socket.onclose = null; socket.close(); socket = null }
  if (reconnectTimer) clearTimeout(reconnectTimer)
  room = null; previousRoom = null; playerId = null; selected = null; dragCard = null; dragMoved = false; ghost.visible = false
  overtimeUntil = 0; shakeUntil = 0; lastEventTick = -1; lastCountdown = 0; wasResult = false; effects = []; lobbyExpanded = false; emotesOpen = false
}

if (pathCode) { joinOnly = true; landing() } else landing()
window.addEventListener('popstate', () => {
  if (location.pathname === '/') { cleanRoom(); currentCode = ''; joinOnly = false; landing() }
  else {
    const code = location.pathname.match(/^\/r\/([A-Z0-9]{4})/i)?.[1]
    if (code && code !== currentCode) { joinOnly = true; readName(); enter(code.toUpperCase()) }
  }
})
