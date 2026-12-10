export function mayBindIdentity(currentToken: string | undefined, incomingToken: string): boolean {
  return currentToken === undefined || currentToken === incomingToken
}

export function canAddMember(memberCount: number): boolean {
  return memberCount < 12
}

export function allowIntent(now: number, history: number[], limit: number): number[] | null {
  const recent = history.filter((time) => now - time < 1000)
  return recent.length >= limit ? null : [...recent, now]
}

export function hasOpenSocket<T extends { id: string }>(sockets: Iterable<T>, playerId: string): boolean {
  for (const socket of sockets) if (socket.id === playerId) return true
  return false
}
