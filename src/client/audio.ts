const storageKey = 'keepbreaker-muted'
let context: AudioContext | null = null
let muted = readMuted()

function readMuted(): boolean {
  try { return localStorage.getItem(storageKey) === 'true' } catch { return false }
}

function saveMuted(): void {
  try { localStorage.setItem(storageKey, String(muted)) } catch { return }
}

export function isMuted(): boolean { return muted }

export function toggleMute(): boolean {
  muted = !muted
  saveMuted()
  return muted
}

export function unlockAudio(): void {
  if (!context) context = new AudioContext()
  if (context.state === 'suspended') void context.resume()
}

function tone(frequency: number, duration: number, wave: OscillatorType, volume: number, endFrequency = frequency, delay = 0): void {
  if (muted || !context) return
  const start = context.currentTime + delay
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = wave
  oscillator.frequency.setValueAtTime(frequency, start)
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + duration)
}

export function playSound(name: string): void {
  if (!context || muted) return
  if (name === 'deploy') tone(150, 0.12, 'triangle', 0.035, 58)
  else if (name === 'hit') tone(115, 0.07, 'square', 0.018, 72)
  else if (name === 'arrow') tone(780, 0.09, 'triangle', 0.014, 360)
  else if (name === 'fireball') { tone(90, 0.32, 'sawtooth', 0.045, 35); tone(190, 0.2, 'triangle', 0.025, 60, 0.04) }
  else if (name === 'frost') { tone(920, 0.3, 'sine', 0.024, 1350); tone(1380, 0.23, 'sine', 0.018, 970, 0.08) }
  else if (name === 'tower') { tone(110, 0.5, 'sawtooth', 0.04, 35); tone(68, 0.55, 'triangle', 0.035, 28, 0.12) }
  else if (name === 'overtime') { tone(220, 0.42, 'sawtooth', 0.025, 175); tone(220, 0.42, 'sawtooth', 0.025, 175, 0.48) }
  else if (name === 'victory') { tone(523, 0.35, 'triangle', 0.03, 660); tone(659, 0.45, 'triangle', 0.03, 784, 0.18); tone(784, 0.55, 'triangle', 0.03, 1046, 0.38) }
  else if (name === 'defeat') { tone(392, 0.35, 'triangle', 0.028, 330); tone(330, 0.45, 'triangle', 0.028, 262, 0.2); tone(262, 0.6, 'triangle', 0.03, 196, 0.4) }
  else if (name === 'countdown') tone(520, 0.11, 'sine', 0.02, 660)
}
