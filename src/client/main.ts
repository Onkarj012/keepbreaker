import { ARENA, CARDS, STARTING_DECK } from '../shared/constants'
import { canDeploy, enqueue } from '../shared/game'
import type { CardName, RoomState } from '../shared/types'
import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!
const pathCode = location.pathname.match(/^\/r\/([A-Z0-9]{4})/i)?.[1]?.toUpperCase()
const tokenKey = 'keepbreaker-token'
const token = localStorage.getItem(tokenKey) ?? crypto.randomUUID()
localStorage.setItem(tokenKey, token)
let room: RoomState | null = null
let previousRoom: RoomState | null = null
let snapshotAt = 0
let playerId: string | null = null
let selected: CardName | null = null
let ghost = { x: 9, y: 24, visible: false }
let socket: WebSocket | null = null
let reconnectTimer = 0
let renderFrame = 0
let currentCode = pathCode ?? ''
let roleName = localStorage.getItem('keepbreaker-name') ?? ''
let joinOnly = Boolean(pathCode)
let lastCards = ''
let lastLobby = ''
let lastHud = ''
let lastOverlay = ''
let lastNext = ''
let overtimeUntil = 0
let shakeUntil = 0
let effects: { x: number; y: number; born: number; kind: string; text?: string; fromX?: number; fromY?: number }[] = []
const params = new URLSearchParams(location.search)
const fast = params.get('fast') === '1'

function landing(): void {
  app.innerHTML = joinOnly
    ? `<main class="entry join-entry"><div class="brand">♜ <span>KEEPBREAKER</span></div><h1>Joining room ${escapeHtml(currentCode)}</h1><label>Nickname<input id="nickname" maxlength="16" placeholder="Your name" value="${escapeHtml(roleName)}" autocomplete="nickname"></label><button class="primary" id="join">Join room</button><a class="micro" id="create-own" href="/">Create your own room</a></main>`
    : `<main class="entry"><div class="brand">♜ <span>KEEPBREAKER</span></div><p class="tag">Hold the river. Break the keep.</p><label>Nickname<input id="nickname" maxlength="16" placeholder="Your name" value="${escapeHtml(roleName)}" autocomplete="nickname"></label><button class="primary" id="create">Create room</button><div class="join"><input id="code" maxlength="4" placeholder="ROOM CODE" aria-label="Room code"><button id="join">Join room</button></div><p class="micro">1v1 lane battles · friends spectate and queue</p></main>`
  app.querySelector('#create')?.addEventListener('click', async () => {
    readName()
    const response = await fetch('/api/rooms', { method: 'POST' })
    const data = await response.json() as { code: string }
    joinOnly = false
    enter(data.code)
  })
  app.querySelector('#join')!.addEventListener('click', () => {
    readName()
    const code = joinOnly ? currentCode : (app.querySelector<HTMLInputElement>('#code')!.value || '').toUpperCase()
    joinOnly = true
    enter(code)
  })
  app.querySelector<HTMLInputElement>('#nickname')!.addEventListener('keydown', (event) => { if (event.key === 'Enter') app.querySelector<HTMLButtonElement>('#join')?.click() })
  app.querySelector('#create-own')?.addEventListener('click', (event) => { event.preventDefault(); joinOnly = false; history.pushState({}, '', '/'); landing() })
}

function readName(): void { roleName = app.querySelector<HTMLInputElement>('#nickname')?.value.trim() || 'Player'; localStorage.setItem('keepbreaker-name', roleName) }
function enter(code: string): void {
  if (!/^[A-Z0-9]{4}$/.test(code)) { toast('Enter a four-letter room code.'); return }
  if (currentCode && currentCode !== code) {
    room = null; previousRoom = null; playerId = null; selected = null; effects = []
  }
  if (socket) { socket.onclose = null; socket.close(); socket = null }
  if (reconnectTimer) clearTimeout(reconnectTimer)
  cancelAnimationFrame(renderFrame)
  currentCode = code
  if (location.pathname !== `/r/${code}`) history.pushState({}, '', `/r/${code}${fast ? '?fast=1' : ''}`)
  renderRoom()
  const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${code}${fast ? '?fast=1' : ''}`)
  socket = connection
  connection.addEventListener('open', () => connection.send(JSON.stringify({ type: 'join', name: roleName, token })))
  connection.addEventListener('message', (event) => {
    if (socket !== connection) return
    const message = JSON.parse(String(event.data)) as { type: string; room: RoomState; playerId?: string | null }
    if (message.type === 'state' || message.type === 'welcome' || message.type === 'joined') {
      previousRoom = room
      snapshotAt = performance.now()
      room = message.room
      if (message.type === 'joined') playerId = message.playerId ?? null
      detectEffects(previousRoom, room)
      if (!previousRoom?.game?.overtime && room.game?.overtime) overtimeUntil = performance.now() + 2200
      paintUI()
    }
  })
  connection.addEventListener('close', () => {
    if (socket !== connection) return
    socket = null
    const status = document.querySelector('#connection'); if (status) status.textContent = 'Reconnecting…'
    reconnectTimer = window.setTimeout(() => { if (location.pathname === `/r/${currentCode}`) enter(currentCode) }, 1000)
  })
  startLoop()
}

function renderRoom(): void {
  lastCards = ''; lastLobby = ''; lastHud = ''; lastOverlay = ''; lastNext = ''
  app.innerHTML = `<main class="game"><header><div class="brand small">♜ <span>KEEPBREAKER</span></div><button class="share" id="copy">Copy invite</button></header><div class="hud" id="hud"></div><section class="arena"><canvas id="board" width="720" height="1280"></canvas><div class="overlay" id="overlay"></div><div class="emote-pop" id="emotes"></div></section><div class="energy"><span>ENERGY</span><div class="energy-track"><i id="energyfill"></i></div><strong id="energylabel">5 / 10</strong></div><section class="cards" id="cards"></section><section class="next" id="next"></section><nav class="emote-bar"><button>😂</button><button>😡</button><button>👏</button><button>🔥</button><button>😭</button><button>GG</button></nav><section class="lobby" id="lobby"></section><div id="toast"></div></main>`
  app.querySelector('#copy')!.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/r/${currentCode}`); toast('Invite link copied') }
    catch { toast(`${location.origin}/r/${currentCode}`) }
  })
  app.querySelectorAll('.emote-bar button').forEach((button) => button.addEventListener('click', () => socket?.send(JSON.stringify({ type: 'emote', id: button.textContent }))))
  const canvas = app.querySelector<HTMLCanvasElement>('#board')!
  canvas.addEventListener('pointermove', (event) => {
    const point = arenaPoint(canvas, event), flip = room?.game?.playerOrder[1] === playerId
    ghost = { x: point.x, y: flip ? ARENA.height - point.y : point.y, visible: true }
    if (selected) renderFrame = requestAnimationFrame(drawFrame)
  })
  canvas.addEventListener('pointerleave', () => { ghost.visible = false })
  canvas.addEventListener('pointerdown', (event) => {
    if (!selected || !room?.game || !playerId) return
    const active = room.game.playerOrder.includes(playerId)
    if (!active) return
    const point = arenaPoint(canvas, event)
    const side = room.game.playerOrder.indexOf(playerId)
    const world = { x: point.x, y: side === 1 ? ARENA.height - point.y : point.y }
    if (!canDeploy(room.game, playerId, selected, world.x, world.y)) { toast(room.game.players[playerId].energy < CARDS[selected].cost ? 'Not enough energy' : 'Deploy on your side'); return }
    socket?.send(JSON.stringify({ type: 'play', card: selected, ...world }))
    selected = null
    paintUI()
  })
  paintUI()
  startLoop()
}

function paintUI(): void {
  if (!room) return
  const game = room.game
  const me = room.players.find((player) => player.id === playerId)
  const active = game?.playerOrder.includes(playerId ?? '') ?? false
  const flip = active && game?.playerOrder[1] === playerId
  const viewer = flip ? game?.playerOrder[1] : game?.playerOrder[0]
  const player = game && viewer ? game.players[viewer] : null
  const hud = app.querySelector<HTMLDivElement>('#hud')!
  const bottomId = active && flip ? game?.playerOrder[1] : game?.playerOrder[0]
  const topId = game?.playerOrder.find((id) => id !== bottomId)
  const hudMarkup = game ? `<div class="matchtop"><span>${escapeHtml(game.players[topId!].name)} <b>${game.players[topId!].crowns} ♛</b></span><strong>${game.result ? 'RESULT' : game.time < 120 ? clock(120 - game.time) : `OT ${clock(150 - game.time)}`}</strong><span>${escapeHtml(game.players[bottomId!].name)} <b>${game.players[bottomId!].crowns} ♛</b></span></div>` : `<div class="matchtop"><span>ROOM ${escapeHtml(currentCode)}</span><strong>LOBBY</strong></div>`
  if (hudMarkup !== lastHud) { hud.innerHTML = hudMarkup; lastHud = hudMarkup }
  const overlay = app.querySelector<HTMLElement>('#overlay')!
  const overlayMarkup = room.countdown > 0 ? `<div class="countdown"><small>BATTLE BEGINS</small><strong>${Math.ceil(room.countdown)}</strong></div>` : game?.result ? resultMarkup(game, room) : ''
  if (overlayMarkup !== lastOverlay) { overlay.innerHTML = overlayMarkup; lastOverlay = overlayMarkup }
  const amount = player?.energy ?? 5
  app.querySelector<HTMLElement>('#energyfill')!.style.width = `${amount * 10}%`
  app.querySelector<HTMLElement>('#energylabel')!.textContent = `${amount.toFixed(1)} / 10`
  const cards = app.querySelector<HTMLElement>('#cards')!
  const hand = player?.hand ?? STARTING_DECK.slice(0, 4)
  const cardMarkup = hand.map((card) => `<button class="card ${selected === card ? 'chosen' : ''}" data-card="${card}" ${active ? '' : 'disabled'}><span class="face">${CARDS[card].emoji}</span><span class="cardname">${card}</span><span class="cost">${CARDS[card].cost}</span></button>`).join('')
  if (cardMarkup !== lastCards) {
    cards.innerHTML = cardMarkup; lastCards = cardMarkup
    cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => button.addEventListener('click', () => {
      const card = button.dataset.card as CardName
      if (!active) return
      selected = selected === card ? null : card
      paintUI()
    }))
  }
  cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => {
    const card = button.dataset.card as CardName
    button.classList.toggle('unaffordable', amount < CARDS[card].cost)
  })
  const next = player ? player.deck[(player.deck.indexOf(player.hand[3]) + 1) % player.deck.length] : STARTING_DECK[4]
  const nextMarkup = `<span>Next</span><b>${CARDS[next].emoji} ${next}</b>${selected ? '<small>Tap a valid spot</small>' : ''}`
  if (nextMarkup !== lastNext) { app.querySelector('#next')!.innerHTML = nextMarkup; lastNext = nextMarkup }
  const state = room
  const lobbyMarkup = `<strong>ROOM ${escapeHtml(currentCode)}</strong><span id="connection">${me ? `You: ${escapeHtml(me.name)}` : 'Connecting…'}</span><ol>${state.queue.map((id, i) => { const participant = state.players.find((p) => p.id === id); const score = state.scoreboard[id]; return `<li>${i + 1}. ${escapeHtml(participant?.name ?? 'Player')} ${id === playerId ? '(you)' : ''}${score ? ` · ${score.wins}W ${score.crowns}♛ · streak ${score.streak}/${score.bestStreak}` : ''}</li>` }).join('')}</ol><small>${active ? 'You are playing' : game ? 'Spectating live match' : 'Waiting for a challenger'}</small>`
  if (lobbyMarkup !== lastLobby) { app.querySelector('#lobby')!.innerHTML = lobbyMarkup; lastLobby = lobbyMarkup }
  renderEmotes(room)
}

function resultMarkup(game: NonNullable<RoomState['game']>, state: RoomState): string {
  const winner = game.result!.winner
  const viewerWinner = winner === playerId
  const title = playerId && game.playerOrder.includes(playerId) ? (viewerWinner ? 'VICTORY' : winner ? 'DEFEAT' : 'DRAW') : winner ? `${escapeHtml(game.players[winner].name)} wins` : 'Draw'
  const order = game.playerOrder
  const bottom = playerId && order.includes(playerId) && order[1] === playerId ? order[1] : order[0]
  const champ = order.find((id) => id !== bottom)!
  const other = bottom
  const nextQueue = enqueue(state.queue.filter((id) => state.presence[id] !== false), game, winner)
  const next = nextQueue.slice(0, 2).map((id) => escapeHtml(state.players.find((p) => p.id === id)?.name ?? 'Player'))
  const crownSlots = [0, 1, 2].map((i) => `<i class="${(game.players[winner ?? champ].crowns > i) ? 'filled' : ''}">♛</i>`).join('')
  const streak = winner ? state.scoreboard[winner]?.streak ?? 0 : 0
  return `<div class="result"><h1>${title}</h1><div class="crowns">${crownSlots}</div><p>${escapeHtml(game.players[champ].name)} ${game.players[champ].crowns} · ${game.players[other].crowns} ${escapeHtml(game.players[other].name)}</p>${streak > 0 && winner ? `<small>${escapeHtml(game.players[winner].name)} is on a ${streak}-win streak</small>` : ''}<small>Next: ${next.join(' vs ') || 'waiting'} in ${Math.max(0, 5 - Math.floor(state.resultTime))}..</small></div>`
}

function startLoop(): void { if (!renderFrame) renderFrame = requestAnimationFrame(drawFrame) }
function drawFrame(): void { renderFrame = 0; draw(); if (room) renderFrame = requestAnimationFrame(drawFrame) }
function draw(): void {
  const game = interpolatedGame(room?.game ?? null)
  const active = game?.playerOrder.includes(playerId ?? '') ?? false
  const flip = active && game?.playerOrder[1] === playerId
  const main = app.querySelector<HTMLElement>('.game')
  if (main) main.classList.toggle('shaking', performance.now() < shakeUntil)
  let banner = app.querySelector<HTMLElement>('#overtime-banner')
  if (!banner) { banner = document.createElement('div'); banner.id = 'overtime-banner'; banner.className = 'overtime'; app.querySelector('.arena')?.appendChild(banner) }
  banner.textContent = performance.now() < overtimeUntil ? 'OVERTIME · 2x ENERGY' : ''
  banner.hidden = performance.now() >= overtimeUntil
  drawArena(game, flip, active)
}
function interpolatedGame(game: RoomState['game']): RoomState['game'] {
  const previous = previousRoom?.game
  if (!game || !previous || game.playerOrder.some((id, index) => id !== previous.playerOrder[index])) return game
  const alpha = Math.min(1, Math.max(0, (performance.now() - snapshotAt) / 50))
  const oldUnits = new Map(previous.units.map((unit) => [unit.id, unit]))
  return { ...game, units: game.units.map((unit) => { const old = oldUnits.get(unit.id); return old ? { ...unit, x: old.x + (unit.x - old.x) * alpha, y: old.y + (unit.y - old.y) * alpha } : unit }) }
}
function arenaPoint(canvas: HTMLCanvasElement, event: PointerEvent): typeof ghost {
  const rect = canvas.getBoundingClientRect(), scale = Math.min(rect.width / ARENA.width, rect.height / ARENA.height)
  const width = ARENA.width * scale, height = ARENA.height * scale, left = (rect.width - width) / 2, top = (rect.height - height) / 2
  return { x: (event.clientX - rect.left - left) / scale, y: (event.clientY - rect.top - top) / scale, visible: true }
}
function drawArena(game: RoomState['game'], flip: boolean, active: boolean): void {
  const canvas = app.querySelector<HTMLCanvasElement>('#board'); if (!canvas) return
  const ctx = canvas.getContext('2d')!, w = canvas.width, h = canvas.height, scale = Math.min(w / ARENA.width, h / ARENA.height), ox = (w - ARENA.width * scale) / 2, oy = (h - ARENA.height * scale) / 2
  ctx.clearRect(0, 0, w, h); ctx.save(); ctx.translate(ox, oy); ctx.scale(scale, scale)
  const gradient = ctx.createLinearGradient(0, 0, 0, ARENA.height); gradient.addColorStop(0, '#526c51'); gradient.addColorStop(.5, '#637b58'); gradient.addColorStop(1, '#495f48')
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, ARENA.width, ARENA.height)
  for (let i = 0; i < ARENA.width; i++) for (let j = 0; j < ARENA.height; j++) { ctx.fillStyle = (i + j) % 2 ? '#ffffff07' : '#13291a09'; ctx.fillRect(i, j, 1, 1) }
  ctx.fillStyle = '#388aa0'; ctx.fillRect(0, 15, ARENA.width, 2)
  ctx.fillStyle = '#af9869'; for (const x of ARENA.bridges) ctx.fillRect(x - 1, 15, 2, 2)
  if (selected && active) {
    if (CARDS[selected].type === 'spell') { ctx.fillStyle = '#d4ed7f20'; ctx.fillRect(0, 0, ARENA.width, ARENA.height) }
    else { ctx.fillStyle = '#d4ed7f2b'; ctx.fillRect(0, 17, ARENA.width, 15) }
    if (game) {
      const enemy = flip ? game.playerOrder[0] : game.playerOrder[1]
      for (const [lane, x] of [['left', 0], ['right', 9]] as const) {
        if (!game.towers.some((tower) => tower.owner === enemy && tower.id === `${enemy}-${lane}`)) {
          ctx.fillStyle = '#d4ed7f35'; ctx.fillRect(x, 9, 9, 6)
        }
      }
    }
  }
  if (game) {
    const sides = game.playerOrder, bottomId = flip ? sides[1] : sides[0]
    for (const tower of game.towers) {
      const y = flip ? 32 - tower.y : tower.y, own = tower.owner === bottomId
      ctx.fillStyle = own ? '#418de7' : '#db5148'; ctx.beginPath(); ctx.roundRect(tower.x - .7, y - .55, 1.4, 1.1, .22); ctx.fill()
      ctx.strokeStyle = own ? '#f2ca61' : '#ffd2ca'; ctx.lineWidth = .09; ctx.stroke()
      ctx.fillStyle = '#211f1c'; ctx.fillRect(tower.x - .6, y - .82, 1.2, .08); ctx.fillStyle = '#8edb77'; ctx.fillRect(tower.x - .6, y - .82, 1.2 * Math.max(0, tower.hp / tower.maxHp), .08)
      ctx.font = '1px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(tower.kind === 'keep' ? '🏰' : '🗼', tower.x, y + .16)
      if (tower.frozen > 0) { ctx.fillStyle = '#8ce9ff44'; ctx.beginPath(); ctx.arc(tower.x, y, .85, 0, Math.PI * 2); ctx.fill() }
    }
    for (const unit of game.units) {
      const y = flip ? 32 - unit.y : unit.y, own = unit.owner === bottomId
      ctx.fillStyle = '#0005'; ctx.beginPath(); ctx.ellipse(unit.x, y + .28, .35, .12, 0, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = own ? '#f0c65c' : '#f05c56'; ctx.lineWidth = .1; ctx.beginPath(); ctx.ellipse(unit.x, y + .22, .4, .18, 0, 0, Math.PI * 2); ctx.stroke()
      ctx.font = '.8px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[unit.card].emoji, unit.x, y + .12)
      ctx.fillStyle = '#1f2922'; ctx.fillRect(unit.x - .32, y - .45, .64, .07); ctx.fillStyle = '#84dc74'; ctx.fillRect(unit.x - .32, y - .45, .64 * Math.max(0, unit.hp / unit.maxHp), .07)
      if (unit.frozen > 0) { ctx.fillStyle = '#73dfff66'; ctx.beginPath(); ctx.arc(unit.x, y, .55, 0, Math.PI * 2); ctx.fill() }
    }
    for (const pending of game.pending) {
      const total = pending.card === 'Fireball' ? .8 : 1, progress = Math.max(0, Math.min(1, 1 - pending.delay / total))
      const x = pending.card === 'Fireball' ? pending.startX + (pending.x - pending.startX) * progress : pending.x
      const worldY = pending.card === 'Fireball' ? pending.startY + (pending.y - pending.startY) * progress : pending.y
      const y = flip ? 32 - worldY : worldY
      ctx.globalAlpha = .55; ctx.font = '.8px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[pending.card].emoji, x, y + .15); ctx.globalAlpha = 1
      if (pending.card !== 'Fireball') { ctx.strokeStyle = '#fff9'; ctx.lineWidth = .04; ctx.beginPath(); ctx.arc(pending.x, flip ? 32 - pending.y : pending.y, .5 * progress, 0, Math.PI * 2); ctx.stroke() }
    }
  }
  if (selected && active && ghost.visible) {
    const y = flip ? ARENA.height - ghost.y : ghost.y
    const valid = room?.game && playerId ? canDeploy(room.game, playerId, selected, ghost.x, ghost.y) : false
    ctx.globalAlpha = .5; ctx.font = '.65px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('👻', ghost.x, y + .12); ctx.globalAlpha = 1
    const def = CARDS[selected]
    if (def.type === 'spell') { ctx.strokeStyle = '#eee8'; ctx.lineWidth = .05; ctx.beginPath(); ctx.arc(ghost.x, y, def.radius, 0, Math.PI * 2); ctx.stroke() }
    if (!valid) { ctx.fillStyle = '#ee726655'; ctx.beginPath(); ctx.arc(ghost.x, y, .6, 0, Math.PI * 2); ctx.fill() }
  }
  for (const effect of effects) {
    const age = (performance.now() - effect.born) / 1000, y = flip ? 32 - effect.y : effect.y
    if (age > .9) continue
    if (effect.kind === 'damage') { ctx.fillStyle = `rgba(255,255,255,${1 - age})`; ctx.font = '.35px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(effect.text ?? '', effect.x, y - age * .5) }
    else if (effect.kind === 'flash') { ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - age * 5)})`; ctx.beginPath(); ctx.arc(effect.x, y, .5, 0, Math.PI * 2); ctx.fill() }
    else if (effect.kind === 'arrow') { ctx.strokeStyle = `rgba(255,255,225,${1 - age})`; ctx.lineWidth = .06; ctx.beginPath(); ctx.moveTo(effect.fromX!, flip ? 32 - effect.fromY! : effect.fromY!); ctx.lineTo(effect.x, y); ctx.stroke() }
    else if (effect.kind === 'burst') {
      ctx.strokeStyle = `rgba(255,220,150,${1 - age})`; ctx.lineWidth = .06
      for (let shard = 0; shard < 8; shard++) {
        const angle = shard * Math.PI / 4, distance = age * 3
        ctx.beginPath(); ctx.moveTo(effect.x + Math.cos(angle) * distance, y + Math.sin(angle) * distance); ctx.lineTo(effect.x + Math.cos(angle) * (distance + .4), y + Math.sin(angle) * (distance + .4)); ctx.stroke()
      }
    }
    else { ctx.strokeStyle = `${effect.kind === 'ice' ? '#85eaff' : '#ffe6aa'}${Math.round((1 - age) * 255).toString(16).padStart(2, '0')}`; ctx.lineWidth = .08; ctx.beginPath(); ctx.arc(effect.x, y, age * (effect.kind === 'ice' ? 3 : 2), 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = `rgba(255,255,255,${Math.max(0, .45 - age)})`; ctx.beginPath(); ctx.arc(effect.x, y, .5, 0, Math.PI * 2); ctx.fill() }
  }
  ctx.restore()
}
function detectEffects(before: RoomState | null, after: RoomState): void {
  if (!before?.game || !after.game) return
  const prior = new Map(before.game.units.map((u) => [u.id, u]))
  for (const unit of after.game.units) {
    const old = prior.get(unit.id)
    if (old && unit.hp < old.hp) {
      effects.push({ x: unit.x, y: unit.y, born: performance.now(), kind: 'damage', text: `-${Math.round(old.hp - unit.hp)}` })
        effects.push({ x: unit.x, y: unit.y, born: performance.now(), kind: 'flash' })
      const source = [...after.game.units.filter((item) => item.owner !== unit.owner && ranged(item.card)), ...after.game.towers.filter((item) => item.owner !== unit.owner)].sort((a, b) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(b.x - unit.x, b.y - unit.y))[0]
      if (source) effects.push({ x: unit.x, y: unit.y, fromX: source.x, fromY: source.y, born: performance.now(), kind: 'arrow' })
    }
    if (old && unit.frozen > 0 && old.frozen <= 0) effects.push({ x: unit.x, y: unit.y, born: performance.now(), kind: 'ice' })
  }
  const oldTowers = new Set(before.game.towers.map((t) => t.id))
  for (const tower of after.game.towers) {
    const old = before.game.towers.find((item) => item.id === tower.id)
    if (old && tower.frozen > 0 && old.frozen <= 0) effects.push({ x: tower.x, y: tower.y, born: performance.now(), kind: 'ice' })
    if (old && tower.hp < old.hp) {
      effects.push({ x: tower.x, y: tower.y, born: performance.now(), kind: 'damage', text: `-${Math.round(old.hp - tower.hp)}` })
      effects.push({ x: tower.x, y: tower.y, born: performance.now(), kind: 'flash' })
    }
  }
  for (const tower of before.game.towers) if (!oldTowers.has(tower.id)) { effects.push({ x: tower.x, y: tower.y, born: performance.now(), kind: 'burst' }); shakeUntil = performance.now() + 200 }
  for (const pending of before.game.pending) if (pending.card === 'Fireball' && !after.game.pending.some((item) => item.card === pending.card && item.x === pending.x && item.y === pending.y)) effects.push({ x: pending.x, y: pending.y, born: performance.now(), kind: 'fireball' })
  effects = effects.filter((effect) => performance.now() - effect.born < 1000)
}
function renderEmotes(state: RoomState): void {
  const container = app.querySelector<HTMLElement>('#emotes')!
  const keys = new Set(state.emotes.map((item) => `${item.time}:${item.name}:${item.id}`))
  for (const node of [...container.querySelectorAll<HTMLElement>('[data-key]')]) if (!keys.has(node.dataset.key ?? '')) node.remove()
  for (const item of state.emotes) {
    const key = `${item.time}:${item.name}:${item.id}`
    if (container.querySelector(`[data-key="${CSS.escape(key)}"]`)) continue
    const node = document.createElement('span'); node.className = 'floating'; node.dataset.key = key
    node.textContent = `${item.name} ${item.id}`; container.appendChild(node)
  }
}
function clock(s: number): string { return `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}` }
function ranged(card: CardName): boolean { const def = CARDS[card]; return 'range' in def && def.range > 1 }
function toast(message: string): void { const el = app.querySelector<HTMLElement>('#toast'); if (el) { el.textContent = message; el.classList.add('show'); setTimeout(() => { el.classList.remove('show'); el.textContent = '' }, 1800) } }
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!) }

if (pathCode) { joinOnly = true; landing() } else landing()
window.addEventListener('popstate', () => {
  if (location.pathname === '/') { if (socket) { socket.onclose = null; socket.close(); socket = null }; if (reconnectTimer) clearTimeout(reconnectTimer); cancelAnimationFrame(renderFrame); room = null; previousRoom = null; playerId = null; selected = null; joinOnly = false; landing() }
  else { const code = location.pathname.match(/^\/r\/([A-Z0-9]{4})/i)?.[1]; if (code && code !== currentCode) enter(code.toUpperCase()) }
})
