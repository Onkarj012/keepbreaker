import { createRoom, runRoomStep, step } from '../shared/game'
import { CARDS, TICK_SECONDS } from '../shared/constants'
import type { CardName, GameInput, RoomState } from '../shared/types'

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
  fast = false

  constructor(state: DurableObjectState, env: Env) {
    this.state = state; this.env = env; this.room = createRoom('ROOM')
    state.blockConcurrencyWhile(async () => {
      this.room = (await state.storage.get<RoomState>('room')) ?? createRoom('ROOM')
      await this.state.storage.setAlarm(Date.now() + 50)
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
      const token = message.token
      let player = this.room.players.find((p) => p.token === token)
      if (!player) {
        const id = crypto.randomUUID()
        player = { id, token, name: message.name.slice(0, 16) || 'Player' }
        this.room.players.push(player); this.room.queue.push(id)
      }
      this.sockets.set(socket, player)
      if (this.room.game?.disconnected[player.id] !== undefined) this.room.game.disconnected[player.id] = null
      this.send(socket, { type: 'joined', room: this.publicRoom(), playerId: player.id })
      this.broadcast()
      return
    }
    const player = this.sockets.get(socket)
    if (!player) return
    if (message.type === 'play' && typeof message.card === 'string' && message.card in CARDS && typeof message.x === 'number' && typeof message.y === 'number') {
      this.inputs.push({ kind: 'play', player: player.id, card: message.card as CardName, x: message.x, y: message.y })
    } else if (message.type === 'emote' && typeof message.id === 'string' && EMOTES.has(message.id)) {
      const now = Date.now(), last = this.emoteTimes.get(player.id) ?? 0
      if (now - last < 1000) return
      this.emoteTimes.set(player.id, now)
      this.room.emotes.push({ id: message.id, name: player.name, x: 9, y: 16, time: now })
      this.broadcast()
    }
  }

  disconnect(socket: WebSocket): void {
    const player = this.sockets.get(socket)
    if (player && this.room.game?.disconnected[player.id] !== undefined) this.room.game.disconnected[player.id] = 0
    this.sockets.delete(socket)
  }

  async tick(): Promise<void> {
    const dt = this.fast ? TICK_SECONDS * 4 : TICK_SECONDS
    if (this.room.game && !this.room.game.result) step(this.room.game, this.inputs.splice(0), dt)
    else { this.inputs = []; runRoomStep(this.room, dt) }
    for (const emote of this.room.emotes) if (Date.now() - emote.time > 2400) this.room.emotes.splice(this.room.emotes.indexOf(emote), 1)
    await this.state.storage.put('room', this.room)
    await this.state.storage.setAlarm(Date.now() + 50)
    this.broadcast()
  }

  async alarm(): Promise<void> { await this.tick() }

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
