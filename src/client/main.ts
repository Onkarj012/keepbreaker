import { ARENA, CARDS, STARTING_DECK } from '../shared/constants'
import { canDeploy, deploy } from '../shared/game'
import { createSiegeGame, isLevelUnlocked, SIEGE_LEVELS, siegeStep, starsForResult } from '../shared/levels'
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
let ghost = { x: 9, y: 24 }
let socket: WebSocket | null = null
let currentCode = pathCode ?? ''
let roleName = localStorage.getItem('keepbreaker-name') ?? ''
let siegeGame: RoomState['game'] = null
let siegeLevel = SIEGE_LEVELS[0]
let siegeTimer = 0
let energySpent = 0
let siegeStars: number[] = []
let siegeResultStars = 0
const params = new URLSearchParams(location.search)
const fast = params.get('fast') === '1'

function landing(): void {
  app.innerHTML = `<main class="entry"><div class="brand">♜ <span>KEEPBREAKER</span></div><p class="tag">Hold the river. Break the keep.</p><label>Nickname<input id="nickname" maxlength="16" placeholder="Your name" value="${escapeHtml(roleName)}" autocomplete="nickname"></label><button class="primary" id="create">Create room</button><div class="join"><input id="code" maxlength="4" placeholder="ROOM CODE" value="${pathCode ?? ''}" aria-label="Room code"><button id="join">Join room</button></div><button class="siege-entry" id="siege">Siege levels</button><p class="micro">1v1 lane battles · friends spectate and queue</p></main>`
  app.querySelector('#siege')!.addEventListener('click', () => { siegeStars = readSiegeStars(); renderSiegeSelect() })
  app.querySelector('#create')!.addEventListener('click', async () => {
    readName()
    const response = await fetch('/api/rooms', { method: 'POST' })
    const data = await response.json() as { code: string }
    enter(data.code)
  })
  app.querySelector('#join')!.addEventListener('click', () => { readName(); enter((app.querySelector<HTMLInputElement>('#code')!.value || '').toUpperCase()) })
  app.querySelector<HTMLInputElement>('#nickname')!.addEventListener('keydown', (e) => { if (e.key === 'Enter') (app.querySelector<HTMLButtonElement>('#create')!).click() })
}

function readName(): void { roleName = app.querySelector<HTMLInputElement>('#nickname')?.value.trim() || 'Player'; localStorage.setItem('keepbreaker-name', roleName) }
function enter(code: string): void {
  if (!/^[A-Z0-9]{4}$/.test(code)) return alert('Enter a four-letter room code.')
  currentCode = code
  history.pushState({}, '', `/r/${code}${fast ? '?fast=1' : ''}`)
  renderRoom()
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${code}${fast ? '?fast=1' : ''}`)
  socket.addEventListener('open', () => socket?.send(JSON.stringify({ type: 'join', name: roleName, token })))
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { type: string; room: RoomState; playerId?: string | null }
    if (message.type === 'state' || message.type === 'welcome' || message.type === 'joined') {
      previousRoom = room
      snapshotAt = performance.now()
      room = message.room
      if (message.type === 'joined') playerId = message.playerId ?? null
      paint()
    }
  })
  socket.addEventListener('close', () => { const status = document.querySelector('#connection'); if (status) status.textContent = 'Reconnecting…'; setTimeout(() => enter(currentCode), 1000) })
}

function renderRoom(): void {
  app.innerHTML = `<main class="game"><header><div class="brand small">♜ <span>KEEPBREAKER</span></div><button class="share" id="copy">Copy invite</button></header><section class="arena"><canvas id="board" width="720" height="1280"></canvas><div class="hud" id="hud"></div><div class="emote-pop" id="emotes"></div></section><div class="energy"><span>ENERGY</span><div class="energy-track"><i id="energyfill"></i></div><strong id="energylabel">5 / 10</strong></div><section class="cards" id="cards"></section><section class="next" id="next"></section><nav class="emote-bar"><button>😂</button><button>😡</button><button>👏</button><button>🔥</button><button>😭</button><button>GG</button></nav><section class="lobby" id="lobby"></section><div id="toast"></div></main>`
  app.querySelector('#copy')!.addEventListener('click', () => { void navigator.clipboard.writeText(`${location.origin}/r/${currentCode}`); toast('Invite link copied') })
  app.querySelectorAll('.emote-bar button').forEach((button) => button.addEventListener('click', () => socket?.send(JSON.stringify({ type: 'emote', id: button.textContent }))))
  const canvas = app.querySelector<HTMLCanvasElement>('#board')!
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect(), x = (event.clientX - rect.left) / rect.width * ARENA.width, y = (event.clientY - rect.top) / rect.height * ARENA.height
    ghost = { x, y: room?.game && playerId && room.game.playerOrder.indexOf(playerId) === 1 ? ARENA.height - y : y }
    if (selected) paint()
  })
  canvas.addEventListener('pointerdown', (event) => {
    if (!selected || !room?.game || !playerId) return
    const rect = canvas.getBoundingClientRect(), x = (event.clientX - rect.left) / rect.width * ARENA.width, y = (event.clientY - rect.top) / rect.height * ARENA.height
    const side = room.game.playerOrder.indexOf(playerId)
    const yy = side === 1 ? ARENA.height - y : y
    socket?.send(JSON.stringify({ type: 'play', card: selected, x, y: yy })); selected = null; paint()
  })
  paint()
}

function paint(): void {
  if (!room) return
  const game = room.game
  const me = room.players.find((p) => p.id === playerId)
  const active = game?.playerOrder.includes(playerId ?? '') ?? false
  const idx = game && playerId ? game.playerOrder.indexOf(playerId) : -1
  const flip = active && idx === 1
  const displayPlayer = active ? playerId : game?.playerOrder[0]
  const player = game && displayPlayer ? game.players[displayPlayer] : null
  const hud = app.querySelector<HTMLDivElement>('#hud')!
  hud.innerHTML = game ? `<div class="matchtop"><span>${game.players[game.playerOrder[1]].crowns} 👑</span><strong>${game.result ? 'MATCH OVER' : game.time < 120 ? clock(120 - game.time) : `OT ${clock(150 - game.time)}`}</strong><span>👑 ${game.players[game.playerOrder[0]].crowns}</span></div>${room.countdown ? `<div class="overlay-msg">Battle begins in ${Math.ceil(room.countdown)}</div>` : ''}${game.result ? `<div class="result"><h2>${game.result.winner ? `${game.players[game.result.winner].name} wins!` : 'Draw'}</h2><p>${game.players[game.playerOrder[0]].crowns} — ${game.players[game.playerOrder[1]].crowns}</p></div>` : ''}` : `<div class="matchtop"><strong>LOBBY · ${currentCode}</strong></div>`
  const amount = player?.energy ?? 5
  app.querySelector<HTMLElement>('#energyfill')!.style.width = `${amount * 10}%`
  app.querySelector<HTMLElement>('#energylabel')!.textContent = `${amount.toFixed(1)} / 10`
  const cards = app.querySelector<HTMLElement>('#cards')!
  const cardMarkup = (player?.hand ?? STARTING_DECK.slice(0, 4)).map((card) => `<button class="card ${selected === card ? 'chosen' : ''}" data-card="${card}"><span class="face">${CARDS[card].emoji}</span><span class="cardname">${card}</span><span class="cost">${CARDS[card].cost}</span></button>`).join('')
  if (cards.innerHTML !== cardMarkup) {
    cards.innerHTML = cardMarkup
    cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => button.addEventListener('click', () => { selected = button.dataset.card as CardName; paint() }))
  }
  const next = player ? player.deck[(player.deck.indexOf(player.hand[3]) + 1) % player.deck.length] : STARTING_DECK[4]
  app.querySelector('#next')!.innerHTML = `<span>Next</span><b>${CARDS[next].emoji} ${next}</b>${selected ? '<small>Tap your half of the arena</small>' : ''}`
  app.querySelector('#lobby')!.innerHTML = `<strong>ROOM ${currentCode}</strong><span id="connection">${me ? `You: ${me.name}` : 'Connecting…'}</span><ol>${room!.queue.map((id, i) => `<li>${i < 2 && game ? '⚔️' : `${i + 1}.`} ${room!.players.find((p) => p.id === id)?.name ?? 'Player'} ${id === playerId ? '(you)' : ''}</li>`).join('')}</ol>${active ? '<small>You are playing</small>' : game ? '<small>Spectating live match</small>' : '<small>Waiting for a challenger</small>'}</section>`
  app.querySelector('#emotes')!.innerHTML = room.emotes.map((e) => `<span class="floating">${escapeHtml(e.name)} ${escapeHtml(e.id)}</span>`).join('')
  draw(interpolatedGame(game), flip, active)
}

function interpolatedGame(game: RoomState['game']): RoomState['game'] {
  const previous = previousRoom?.game
  if (!game || !previous || game.playerOrder.some((id, index) => id !== previous.playerOrder[index])) return game
  const alpha = Math.min(1, Math.max(0, (performance.now() - snapshotAt) / 50))
  const oldUnits = new Map(previous.units.map((unit) => [unit.id, unit]))
  return { ...game, units: game.units.map((unit) => {
    const old = oldUnits.get(unit.id)
    return old ? { ...unit, x: old.x + (unit.x - old.x) * alpha, y: old.y + (unit.y - old.y) * alpha } : unit
  }) }
}

function readSiegeStars(): number[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('keepbreaker-siege-stars') ?? '[]')
    return Array.isArray(value) ? SIEGE_LEVELS.map((_, index) => typeof value[index] === 'number' ? Math.max(0, Math.min(3, value[index])) : 0) : SIEGE_LEVELS.map(() => 0)
  } catch { return SIEGE_LEVELS.map(() => 0) }
}

function saveSiegeStars(): void {
  try { localStorage.setItem('keepbreaker-siege-stars', JSON.stringify(siegeStars)) } catch { /* Keep the run playable when storage is disabled. */ }
}

function renderSiegeSelect(): void {
  app.innerHTML = `<main class="siege-select"><header><button class="back" id="back">← Back</button><div class="brand small">♜ <span>SIEGE</span></div><span></span></header><h1>Choose your battle</h1><p class="siege-sub">Break the enemy keep. Earn up to three stars.</p><div class="level-list">${SIEGE_LEVELS.map((level, index) => {
    const unlocked = isLevelUnlocked(level.id, siegeStars)
    const stars = siegeStars[index] ?? 0
    return `<button class="level-card ${unlocked ? '' : 'locked'}" data-level="${level.id}" ${unlocked ? '' : 'disabled'}><span class="level-num">${String(level.id).padStart(2, '0')}</span><span class="level-copy"><b>${level.name}</b><small>${level.timeLimit}s · ${unlocked ? level.enemy.name : 'Locked'}</small></span><span class="level-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span></button>`
  }).join('')}</div></main>`
  app.querySelector('#back')!.addEventListener('click', landing)
  app.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((button) => button.addEventListener('click', () => {
    const level = SIEGE_LEVELS.find((item) => item.id === Number(button.dataset.level))
    if (level) showSiegeBriefing(level)
  }))
}

function showSiegeBriefing(level: typeof siegeLevel): void {
  siegeLevel = level
  app.innerHTML = `<main class="briefing"><button class="back" id="back">← Levels</button><div class="brief-icon">⚔️</div><p class="eyebrow">SIEGE ${String(level.id).padStart(2, '0')}</p><h1>${level.name}</h1><p class="siege-sub">Break ${escapeHtml(level.enemy.name)}'s keep in ${level.timeLimit} seconds.</p><div class="goals"><b>Bonus stars</b>${level.goals.map((goal) => `<p>☆ ${goal.label}</p>`).join('')}<p>★ Destroy the keep before time runs out</p></div><button class="primary" id="start">Start siege</button></main>`
  app.querySelector('#back')!.addEventListener('click', renderSiegeSelect)
  app.querySelector('#start')!.addEventListener('click', () => startSiege(level))
}

function startSiege(level: typeof siegeLevel): void {
  siegeLevel = level
  siegeGame = createSiegeGame(level)
  siegeTimer = performance.now()
  energySpent = 0
  selected = null
  renderSiegeGame()
  const timer = window.setInterval(() => {
    if (!siegeGame || location.pathname !== '/siege') { window.clearInterval(timer); return }
    const now = performance.now(), dt = Math.min(.2, (now - siegeTimer) / 1000)
    siegeTimer = now
    siegeStep(siegeGame, siegeLevel, dt)
    siegePaint()
    if (siegeGame.result) {
      window.clearInterval(timer)
      const earned = starsForResult(siegeLevel, siegeGame, energySpent)
      const index = siegeLevel.id - 1
      siegeStars[index] = Math.max(siegeStars[index] ?? 0, earned)
      saveSiegeStars()
      showSiegeResult()
    }
  }, 50)
}

function renderSiegeGame(): void {
  history.pushState({}, '', '/siege')
  app.innerHTML = `<main class="game siege-game"><header><button class="back" id="levels">← Levels</button><div class="brand small">♜ <span>${siegeLevel.name}</span></div><span class="siege-clock" id="siege-clock"></span></header><section class="arena"><canvas id="board" width="720" height="1280"></canvas><div class="hud" id="hud"></div></section><div class="energy"><span>ENERGY</span><div class="energy-track"><i id="energyfill"></i></div><strong id="energylabel"></strong></div><section class="cards" id="cards"></section><section class="next" id="next"></section></main>`
  app.querySelector('#levels')!.addEventListener('click', () => { siegeGame = null; renderSiegeSelect() })
  const canvas = app.querySelector<HTMLCanvasElement>('#board')!
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect()
    ghost = { x: (event.clientX - rect.left) / rect.width * ARENA.width, y: (event.clientY - rect.top) / rect.height * ARENA.height }
  })
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect()
    ghost = { x: (event.clientX - rect.left) / rect.width * ARENA.width, y: (event.clientY - rect.top) / rect.height * ARENA.height }
    if (!selected || !siegeGame || !canDeploy(siegeGame, 'hero', selected, ghost.x, ghost.y)) return
    if (deploy(siegeGame, 'hero', selected, ghost.x, ghost.y)) { energySpent += CARDS[selected].cost; selected = null; siegePaint() }
  })
  siegePaint()
}

function siegePaint(): void {
  if (!siegeGame) return
  const player = siegeGame.players.hero
  const remaining = Math.max(0, siegeLevel.timeLimit - siegeGame.time)
  app.querySelector('#siege-clock')!.textContent = `${Math.floor(remaining / 60)}:${String(Math.floor(remaining % 60)).padStart(2, '0')}`
  app.querySelector('#energyfill')!.setAttribute('style', `width:${player.energy * 10}%`)
  app.querySelector('#energylabel')!.textContent = `${player.energy.toFixed(1)} / 10`
  const cards = app.querySelector<HTMLElement>('#cards')!
  const markup = player.hand.map((card) => `<button class="card ${selected === card ? 'chosen' : ''}" data-card="${card}"><span class="face">${CARDS[card].emoji}</span><span class="cardname">${card}</span><span class="cost">${CARDS[card].cost}</span></button>`).join('')
  if (cards.innerHTML !== markup) {
    cards.innerHTML = markup
    cards.querySelectorAll<HTMLButtonElement>('.card').forEach((button) => button.addEventListener('click', () => { selected = button.dataset.card as CardName; siegePaint() }))
  }
  app.querySelector('#next')!.innerHTML = `<span>VS ${escapeHtml(siegeLevel.enemy.name)}</span><b>${selected ? 'Tap your side to deploy' : `${siegeGame.units.length} troops on the field`}</b>`
  draw(siegeGame, false, true, true)
}

function showSiegeResult(): void {
  if (!siegeGame) return
  siegeResultStars = starsForResult(siegeLevel, siegeGame, energySpent)
  const won = siegeResultStars > 0
  app.innerHTML = `<main class="siege-result"><div class="result-icon">${won ? '🏰' : '🛡️'}</div><p class="eyebrow">${won ? 'KEEP DESTROYED' : 'SIEGE ENDED'}</p><h1>${won ? 'Victory!' : 'The keep stands'}</h1><div class="earned-stars">${[1, 2, 3].map((star) => `<span class="${star <= siegeResultStars ? 'earned' : ''}" style="--i:${star}">★</span>`).join('')}</div><p class="siege-sub">${siegeResultStars} of 3 stars earned</p><div class="result-actions"><button class="primary" id="retry">Retry</button><button id="next">${siegeLevel.id < SIEGE_LEVELS.length ? 'Next' : 'Levels'}</button></div></main>`
  app.querySelector('#retry')!.addEventListener('click', () => showSiegeBriefing(siegeLevel))
  app.querySelector('#next')!.addEventListener('click', () => {
    const next = SIEGE_LEVELS[siegeLevel.id]
    siegeGame = null
    if (next && isLevelUnlocked(next.id, siegeStars)) showSiegeBriefing(next)
    else renderSiegeSelect()
  })
}

function draw(game: RoomState['game'], flip: boolean, active: boolean, siege = false): void {
  const canvas = app.querySelector<HTMLCanvasElement>('#board')!, ctx = canvas.getContext('2d')!
  const w = canvas.width, h = canvas.height, sx = w / 18, sy = h / 32
  ctx.clearRect(0, 0, w, h)
  const gradient = ctx.createLinearGradient(0, 0, 0, h); gradient.addColorStop(0, '#526c51'); gradient.addColorStop(.48, '#637b58'); gradient.addColorStop(.53, '#6e845e'); gradient.addColorStop(1, '#495f48')
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 18; i++) for (let j = 0; j < 32; j++) { ctx.fillStyle = (i + j) % 2 ? '#ffffff07' : '#13291a09'; ctx.fillRect(i * sx, j * sy, sx, sy) }
  ctx.fillStyle = '#388aa0'; ctx.fillRect(0, 15 * sy, w, 3 * sy)
  ctx.fillStyle = '#af9869'; for (const x of ARENA.bridges) ctx.fillRect((x - 1) * sx, 15 * sy, 2 * sx, 3 * sy)
  if (selected && active) { ctx.fillStyle = '#d4ed7f2b'; ctx.fillRect(0, 17 * sy, w, 15 * sy) }
  if (game) {
    const sides = game.playerOrder
    for (const tower of game.towers) {
      const y = flip ? 32 - tower.y : tower.y
      ctx.fillStyle = tower.owner === sides[0] ? '#e8c56f' : '#c67566'
      ctx.beginPath(); ctx.roundRect((tower.x - .7) * sx, (y - .55) * sy, 1.4 * sx, 1.1 * sy, 16); ctx.fill()
      ctx.fillStyle = '#211f1c'; ctx.fillRect((tower.x - .6) * sx, (y - .82) * sy, 1.2 * sx, 8)
      ctx.fillStyle = '#8edb77'; ctx.fillRect((tower.x - .6) * sx, (y - .82) * sy, 1.2 * sx * Math.max(0, tower.hp / tower.maxHp), 8)
      ctx.font = '46px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(tower.kind === 'keep' ? '🏰' : '🗼', tower.x * sx, y * sy + 16)
    }
    for (const unit of game.units) {
      const y = flip ? 32 - unit.y : unit.y
      ctx.font = '44px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[unit.card].emoji, unit.x * sx, y * sy + 12)
      ctx.fillStyle = '#1f2922'; ctx.fillRect((unit.x - .32) * sx, (y - .45) * sy, .64 * sx, 6); ctx.fillStyle = '#84dc74'; ctx.fillRect((unit.x - .32) * sx, (y - .45) * sy, .64 * sx * Math.max(0, unit.hp / unit.maxHp), 6)
    }
    for (const pending of game.pending) {
      const total = pending.card === 'Fireball' ? 0.8 : 1
      const progress = Math.max(0, Math.min(1, 1 - pending.delay / total))
      const x = pending.startX + (pending.x - pending.startX) * progress
      const worldY = pending.startY + (pending.y - pending.startY) * progress
      const y = flip ? ARENA.height - worldY : worldY
      ctx.globalAlpha = .5; ctx.font = pending.card === 'Fireball' ? '32px sans-serif' : '48px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(CARDS[pending.card].emoji, x * sx, y * sy + 14); ctx.globalAlpha = 1
    }
  }
  if (selected && active) {
    const y = flip ? ARENA.height - ghost.y : ghost.y
    const valid = siege && siegeGame ? canDeploy(siegeGame, 'hero', selected, ghost.x, ghost.y) : room?.game && playerId ? canDeploy(room.game, playerId, selected, ghost.x, ghost.y) : false
    ctx.fillStyle = valid ? '#faf1ad99' : '#ee726699'; ctx.font = '34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('👻', ghost.x * sx, y * sy + 10)
  }
}
function clock(s: number): string { return `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}` }
function toast(message: string): void { const el = app.querySelector<HTMLElement>('#toast'); if (el) { el.textContent = message; setTimeout(() => { el.textContent = '' }, 1800) } }
function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!) }

if (pathCode) { roleName = roleName || ''; landing(); app.querySelector('#join')?.addEventListener('click', () => { /* entry binding handles join */ }) } else landing()
window.addEventListener('popstate', () => { if (location.pathname === '/') landing() })
setInterval(() => { if (room) paint() }, 200)
