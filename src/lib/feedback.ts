/**
 * Small confirmations when a barcode is read. Everything here is optional: iPhones
 * have no vibration API, sound needs a prior tap to unlock audio, and the visual
 * feedback in the UI is always there regardless.
 */

const SOUND_KEY = 'folio-scan-sound'

export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')
  } catch {
    // Not persisted.
  }
}

let audio: AudioContext | null = null

/** Must run inside a tap (iOS only allows audio after a user gesture). */
export function unlockAudio() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
  } catch {
    audio = null
  }
}

function tone(frequency: number, startOffset: number, duration: number, volume: number) {
  if (!audio || audio.state !== 'running') return
  const t = audio.currentTime + startOffset
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(frequency, t)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(gain).connect(audio.destination)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

/**
 * iOS 18+ plays a system haptic when a switch-style checkbox is toggled through its
 * label. Safari has no vibration API, so this is the only haptic available to web
 * apps on iPhone; on older iOS it does nothing.
 */
let hapticLabel: HTMLLabelElement | null = null
function iosHaptic() {
  if (!hapticLabel) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.id = 'folio-haptic'
    input.style.display = 'none'
    hapticLabel = document.createElement('label')
    hapticLabel.htmlFor = input.id
    hapticLabel.style.display = 'none'
    hapticLabel.setAttribute('aria-hidden', 'true')
    document.body.append(input, hapticLabel)
  }
  hapticLabel.click()
}

export function haptic() {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(18)
    else iosHaptic()
  } catch {
    // Feedback is a nicety.
  }
}

/** A soft two-note chime: found it. */
export function scanSuccess() {
  haptic()
  if (isSoundEnabled()) {
    tone(880, 0, 0.12, 0.12)
    tone(1320, 0.07, 0.16, 0.09)
  }
}

/** A single low note: that barcode isn't a book. */
export function scanReject() {
  haptic()
  if (isSoundEnabled()) tone(220, 0, 0.18, 0.08)
}
