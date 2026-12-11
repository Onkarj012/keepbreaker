import type { RoomState } from '../shared/types'

export type RoomMessage = { type: string; room: RoomState; playerId?: string | null }

export function openRoomSocket(code: string, name: string, token: string, onMessage: (message: RoomMessage) => void, onClose: () => void): WebSocket {
  const fast = new URLSearchParams(location.search).get('fast') === '1'
  const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${code}${fast ? '?fast=1' : ''}`)
  socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'join', name, token })))
  socket.addEventListener('message', (event) => onMessage(JSON.parse(String(event.data)) as RoomMessage))
  socket.addEventListener('close', onClose)
  return socket
}

export function sendEmote(socket: WebSocket | null, id: string): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  try { socket.send(JSON.stringify({ type: 'emote', id })) } catch { return }
}
