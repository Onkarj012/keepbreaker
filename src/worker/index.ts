import { createRoom, runRoomStep, step } from '../shared/game'
import { CARDS, TICK_SECONDS } from '../shared/constants'
import type { CardName, GameInput, RoomState } from '../shared/types'
import { allowIntent, canAddMember, hasOpenSocket, mayBindIdentity } from './limits'

interface Env { ROOMS: DurableObjectNamespace; ASSETS: Fetcher; DEV_FAST?: string }
const EMOTES = new Set(['😂', '😡', '👏', '🔥', '😭', 'GG'])

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
      const bytes = crypto.getRandomValues(new Uint8Array(4))
      const code = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('')
      return Response.json({ code, url: `/r/${code}` }, { headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    const match = url.pathname.match(/^\/(?:ws|r)\/([A-Z0-9]{4})$/i)
    if (match) {
      const code = match[1].toUpperCase()
      if (url.pathname.startsWith('/ws/')) {
        if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket required', { status: 426 })
        const id = env.ROOMS.idFromName(code)
        return env.ROOMS.get(id).fetch(new Request(`https://room/ws?code=${code}&fast=${env.DEV_FAST === '1' && url.searchParams.get('fast') === '1' ? '1' : '0'}`, { headers: request.headers }))
      }
      return env.ASSETS.fetch(new Request(new URL('/', request.url), request))
    }
    if (url.pathname === '/api/health') return Response.json({ ok: true })
    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>

export class Room {
  state: DurableObjectState
  env: Env
  room: RoomState
  sockets = new Map<WebSocket, { id: string; token: string; name: string }>()
  inputs: GameInput[] = []
  emoteTimes = new Map<string, number>()
  playTimes = new Map<string, number[]>()
  joinTimes = new WeakMap<WebSocket, number[]>()
  disconnectedAt = new Map<string, number>()
  fast = false
  lastCheckpointAt = Date.now()

  constructor(state: DurableObjectState, env: Env) {
    this.state = state; this.env = env; this.room = createRoom('ROOM')
    state.blockConcurrencyWhile(async () => {
      this.room = (await state.storage.get<RoomState>('room')) ?? createRoom('ROOM')
      this.room.presence ??= {}
      this.room.presenceSince ??= {}
      this.room.scoreboard ??= {}
      if (this.room.game) this.room.game.events = []
      for (const player of this.room.players) this.room.scoreboard[player.id] ??= { wins: 0, crowns: 0, streak: 0, bestStreak: 0 }
      for (const player of this.room.players) {
        this.room.presence[player.id] = false
        this.room.presenceSince[player.id] ??= Date.now()
        if (this.room.game?.disconnected[player.id] === null) this.room.game.disconnected[player.id] = 0
      }
      for (const [id, since] of Object.entries(this.room.presenceSince)) this.disconnectedAt.set(id, since)
      const expiry = this.nextIdleAlarm()
      if (Number.isFinite(expiry)) await this.state.storage.setAlarm(expiry)
    })
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket required', { status: 426 })
    this.room.code = new URL(request.url).searchParams.get('code') ?? this.room.code
    this.fast = new URL(request.url).searchParams.get('fast') === '1' && this.env.DEV_FAST === '1'
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    server.accept()
    server.addEventListener('message', (event) => { void this.message(server, String(event.data)) })
    server.addEventListener('close', () => { this.disconnect(server) })
    server.addEventListener('error', () => { this.disconnect(server) })
    this.send(server, { type: 'welcome', room: this.publicRoom(), playerId: null })
    return new Response(null, { status: 101, webSocket: client })
  }

  async message(socket: WebSocket, raw: string): Promise<void> {
    let message: Record<string, unknown>
    try { message = JSON.parse(raw) as Record<string, unknown> } catch { return }
    if (message.type === 'join' && typeof message.name === 'string' && typeof message.token === 'string') {
      const bound = this.sockets.get(socket)
      if (!mayBindIdentity(bound?.token, message.token)) { socket.close(1008, 'Socket already joined'); return }
      const attempts = allowIntent(Date.now(), this.joinTimes.get(socket) ?? [], 4)
      if (!attempts) return
      this.joinTimes.set(socket, attempts)
      const token = message.token
      if (bound?.token === token) return
      let player = this.room.players.find((p) => p.token === token)
      if (!player) {
        if (!canAddMember(this.room.players.length)) { socket.close(1008, 'Room is full'); return }
        const id = crypto.randomUUID()
        player = { id, token, name: message.name.slice(0, 16) || 'Player' }
        this.room.players.push(player); this.room.queue.push(id)
        this.room.scoreboard[id] = { wins: 0, crowns: 0, streak: 0, bestStreak: 0 }
      }
      this.sockets.set(socket, player)
      if (!this.room.queue.includes(player.id)) this.room.queue.push(player.id)
      this.room.presence[player.id] = true
      delete this.room.presenceSince[player.id]
      this.disconnectedAt.delete(player.id)
      if (this.room.game?.disconnected[player.id] !== undefined) this.room.game.disconnected[player.id] = null
      this.send(socket, { type: 'joined', room: this.publicRoom(), playerId: player.id })
      await this.persist()
      await this.state.storage.setAlarm(Date.now() + 50)
      this.broadcast()
      return
    }
    const player = this.sockets.get(socket)
    if (!player) return
    if (message.type === 'play' && typeof message.card === 'string' && message.card in CARDS && typeof message.x === 'number' && typeof message.y === 'number') {
      const recent = allowIntent(Date.now(), this.playTimes.get(player.id) ?? [], 4)
      if (!recent || this.inputs.length >= 128) return
      this.playTimes.set(player.id, recent)
      this.inputs.push({ kind: 'play', player: player.id, card: message.card as CardName, x: message.x, y: message.y })
    } else if (message.type === 'emote' && typeof message.id === 'string' && EMOTES.has(message.id)) {
      const now = Date.now(), last = this.emoteTimes.get(player.id) ?? 0
      if (!allowIntent(now, [last], 1)) return
      this.emoteTimes.set(player.id, now)
      this.room.emotes.push({ id: message.id, name: player.name, x: 9, y: 16, time: now })
      this.broadcast()
    }
  }

  disconnect(socket: WebSocket): void {
    const player = this.sockets.get(socket)
    this.sockets.delete(socket)
    if (player && !hasOpenSocket(this.sockets.values(), player.id)) {
      this.room.presence[player.id] = false
      this.disconnectedAt.set(player.id, Date.now())
      this.room.presenceSince[player.id] = Date.now()
      if (this.room.game?.disconnected[player.id] !== undefined) this.room.game.disconnected[player.id] = 0
      void this.persist()
    }
    if (!this.sockets.size && this.room.players.length) {
      void this.state.storage.setAlarm(this.nextIdleAlarm())
    }
    else if (this.sockets.size) void this.state.storage.setAlarm(Date.now() + 50)
    else void this.state.storage.deleteAlarm()
  }

  async tick(): Promise<void> {
    if (!this.sockets.size) {
      const now = Date.now()
      const resultBefore = this.room.game?.result
      const recordedBefore = this.room.recordedResult
      if (this.room.game && !this.room.game.result && Object.values(this.room.game.disconnected).some((since) => since !== null)) {
        step(this.room.game, [], 10)
        runRoomStep(this.room, 0)
      }
      const expired = Object.entries(this.room.presenceSince).filter(([, since]) => now - since > 120_000).map(([id]) => id)
      for (const id of expired) {
        this.room.players = this.room.players.filter((player) => player.id !== id)
        this.room.queue = this.room.queue.filter((queued) => queued !== id)
        delete this.room.presence[id]; delete this.room.presenceSince[id]; delete this.room.scoreboard[id]
      }
      this.room.queue = this.room.queue.filter((id) => this.room.players.some((player) => player.id === id) && this.room.presence[id] === true)
      if (expired.some((id) => this.room.game?.result && this.room.game.playerOrder.includes(id))) {
        this.room.game = null; this.room.resultTime = 0; this.room.countdown = 0
      }
      if (expired.length || resultBefore !== this.room.game?.result || recordedBefore !== this.room.recordedResult) await this.persist()
      const nextExpiry = this.nextIdleAlarm()
      if (Number.isFinite(nextExpiry)) await this.state.storage.setAlarm(nextExpiry)
      else await this.state.storage.deleteAlarm()
      return
    }
    const dt = this.fast ? TICK_SECONDS * 4 : TICK_SECONDS
    const oldGame = this.room.game
    const oldResult = oldGame?.result ? { ...oldGame.result } : null
    const oldTick = oldGame?.tick
    const oldRecorded = this.room.recordedResult
    if (this.room.game && !this.room.game.result) step(this.room.game, this.inputs.splice(0), dt)
    else { this.inputs = []; runRoomStep(this.room, dt) }
    const now = Date.now()
    for (const [id, since] of this.disconnectedAt) if (now - since > 120_000) {
      this.room.players = this.room.players.filter((p) => p.id !== id)
      this.room.queue = this.room.queue.filter((queued) => queued !== id)
      delete this.room.presence[id]
      delete this.room.presenceSince[id]
      delete this.room.scoreboard[id]
      this.disconnectedAt.delete(id)
      if (this.room.game?.result && this.room.game.playerOrder.includes(id)) { this.room.game = null; this.room.resultTime = 0; this.room.countdown = 0 }
      await this.persist()
    }
    for (const emote of this.room.emotes) if (Date.now() - emote.time > 2400) this.room.emotes.splice(this.room.emotes.indexOf(emote), 1)
    const resultChanged = JSON.stringify(oldResult) !== JSON.stringify(this.room.game?.result ?? null) || oldRecorded !== this.room.recordedResult
    if (this.room.game !== oldGame || (this.room.game && oldTick !== undefined && this.room.game.tick === 0) || resultChanged || (this.room.game && Date.now() - this.lastCheckpointAt >= 2000)) await this.persist()
    await this.state.storage.setAlarm(Date.now() + 50)
    this.broadcast()
  }

  async alarm(): Promise<void> { await this.tick() }

  nextIdleAlarm(): number {
    const expirations = Object.entries(this.room.presenceSince).map(([id, since]) => {
      const grace = this.room.game && !this.room.game.result && this.room.game.playerOrder.includes(id) && this.room.game.disconnected[id] !== null ? since + 10_000 : Infinity
      return Math.min(since + 120_000, grace)
    })
    return Math.min(...expirations, Infinity)
  }

  async persist(): Promise<void> { await this.state.storage.put('room', this.room); this.lastCheckpointAt = Date.now() }

  broadcast(): void {
    const payload = JSON.stringify({ type: 'state', room: this.publicRoom() })
    for (const socket of this.sockets.keys()) this.send(socket, payload)
  }

  publicRoom(): RoomState {
    return { ...this.room, players: this.room.players.map(({ id, name }) => ({ id, name, token: '' })) }
  }

  send(socket: WebSocket, value: unknown): void {
    try { socket.send(typeof value === 'string' ? value : JSON.stringify(value)) } catch { this.disconnect(socket) }
  }
}
