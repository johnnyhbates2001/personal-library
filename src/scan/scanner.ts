/**
 * Camera + barcode reading for the Scan screen.
 *
 * Uses the `barcode-detector` ponyfill (ZXing-C++ compiled to WebAssembly) rather
 * than the browser's own BarcodeDetector, which Safari on iPhone doesn't have. The
 * .wasm file is served by Folio itself (not a CDN) so scanning works offline once
 * it has been used, and the Content-Security-Policy can stay strict.
 */
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
  },
})

export type CameraProblem = 'denied' | 'unavailable' | 'in_use' | 'unsupported' | 'insecure' | 'unknown'

export class CameraError extends Error {
  readonly problem: CameraProblem
  constructor(problem: CameraProblem) {
    super(problem)
    this.problem = problem
  }
}

function cameraProblem(error: unknown): CameraProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'unavailable'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'in_use'
  return 'unknown'
}

/** Starts the rear camera in the given <video>. Throws CameraError. */
export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext) throw new CameraError('insecure')
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    })
  } catch (error) {
    throw new CameraError(cameraProblem(error))
  }
  video.srcObject = stream
  // iOS needs these for inline, silent playback without a fullscreen takeover.
  video.setAttribute('playsinline', '')
  video.muted = true
  try {
    await video.play()
  } catch {
    // Autoplay can be refused before a tap; the caller offers a "Start camera" button.
  }
  return stream
}

export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

export interface Detection {
  /** Digits as read. EAN-13/ISBN-13 is 13 digits; UPC-A 12; EAN-8 8. */
  text: string
  format: string
}

/**
 * Reads barcodes from the video about eight times a second, looking only at the
 * central band where the viewfinder is drawn. A code is reported once it has been
 * read in two consecutive frames (guards against misreads), and the same code isn't
 * reported again while it stays in view.
 */
export class BarcodeScanner {
  private detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] })
  private canvas = document.createElement('canvas')
  private context = this.canvas.getContext('2d', { willReadFrequently: true })
  private timer: number | undefined
  private running = false
  private busy = false
  private candidate: string | null = null
  private lastReported: { text: string; seenAt: number } | null = null

  private readonly video: HTMLVideoElement
  private readonly onDetect: (detection: Detection) => void

  constructor(video: HTMLVideoElement, onDetect: (detection: Detection) => void) {
    this.video = video
    this.onDetect = onDetect
  }

  start() {
    if (this.running) return
    this.running = true
    this.candidate = null
    this.tick()
  }

  stop() {
    this.running = false
    window.clearTimeout(this.timer)
  }

  /** Lets the same code be reported again (e.g. after "Scan again"). */
  forget() {
    this.lastReported = null
    this.candidate = null
  }

  private tick = () => {
    if (!this.running) return
    this.timer = window.setTimeout(this.tick, 120)
    if (this.busy) return
    void this.scanFrame()
  }

  private async scanFrame() {
    const { video, context, canvas } = this
    if (!context || video.readyState < 2 || !video.videoWidth) return
    this.busy = true
    try {
      // The band the viewfinder outlines: full width, middle ~40% of the height.
      const sw = video.videoWidth
      const sh = Math.round(video.videoHeight * 0.4)
      const sy = Math.round((video.videoHeight - sh) / 2)
      const scale = Math.min(1, 1280 / sw)
      canvas.width = Math.round(sw * scale)
      canvas.height = Math.round(sh * scale)
      context.drawImage(video, 0, sy, sw, sh, 0, 0, canvas.width, canvas.height)
      const results = await this.detector.detect(canvas)
      const now = performance.now()
      const found = results.find((r) => /^\d{8,13}/.test(r.rawValue))
      if (!found) {
        this.candidate = null
        return
      }
      const text = found.rawValue.replace(/\D.*$/, '') // drop any EAN add-on after the main code

      if (this.lastReported?.text === text && now - this.lastReported.seenAt < 2500) {
        this.lastReported.seenAt = now // still in view: stay quiet
        return
      }
      if (this.candidate !== text) {
        this.candidate = text
        return
      }
      this.candidate = null
      this.lastReported = { text, seenAt: now }
      if (this.running) this.onDetect({ text, format: found.format })
    } catch {
      // A frame that fails to decode is just skipped.
    } finally {
      this.busy = false
    }
  }
}
