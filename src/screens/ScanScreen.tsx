import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { lookupIsbn } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { BarcodeScanner, CameraError, startCamera, stopCamera, type CameraProblem, type Detection } from '../scan/scanner'
import { scanReject, scanSuccess, unlockAudio } from '../lib/feedback'
import { BookResult, type ResultOutcome } from '../components/BookResult'
import { Button, IconButton, Sheet, Spinner } from '../components/ui'
import { CameraOffIcon, CheckIcon, CloseIcon, KeyboardIcon, PinIcon } from '../components/icons'
import { LocationField } from '../components/LocationField'

const SHELF_MODE_KEY = 'folio-shelf-mode'
const SHELF_PLACE_KEY = 'folio-shelf-place'

type Phase =
  | { kind: 'starting' }
  | { kind: 'needs-tap' }
  | { kind: 'scanning' }
  | { kind: 'camera-problem'; problem: CameraProblem }
  | { kind: 'looking-up'; isbn: string }
  | { kind: 'found'; result: LookupResponse }
  | { kind: 'not-found'; isbn: string }
  | { kind: 'lookup-failed'; isbn: string; message: string }

const CAMERA_MESSAGES: Record<CameraProblem, { title: string; message: string }> = {
  denied: {
    title: 'Camera access is off',
    message: 'To scan, Folio needs your camera. Close and reopen Folio and tap Allow, or check Settings › Safari › Camera. You can always type the ISBN instead.',
  },
  unavailable: { title: 'No camera found', message: 'This device doesn’t seem to have a camera Folio can use. Type the ISBN instead.' },
  in_use: { title: 'The camera is busy', message: 'Another app may be using it. Close that app, then try again.' },
  unsupported: { title: 'Scanning isn’t supported here', message: 'This browser can’t use the camera. Try Safari, or type the ISBN instead.' },
  insecure: { title: 'Scanning needs a secure connection', message: 'Open Folio over https to use the camera.' },
  unknown: { title: 'The camera didn’t start', message: 'Something stopped the camera. Try again, or type the ISBN instead.' },
}

export default function ScanScreen() {
  const navigate = useNavigate()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const scannerRef = useRef<BarcodeScanner | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'starting' })
  const phaseRef = useRef(phase)
  useEffect(() => {
    phaseRef.current = phase
  })
  const [shelfMode, setShelfMode] = useState(() => localStorage.getItem(SHELF_MODE_KEY) === 'on')
  // Where this shelf is: every book scanned in shelf mode is filed there.
  const [place, setPlace] = useState(() => localStorage.getItem(SHELF_PLACE_KEY) ?? '')
  const [placing, setPlacing] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [flash, setFlash] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)

  const lookUp = useCallback(async (isbn13: string) => {
    scannerRef.current?.stop()
    setPhase({ kind: 'looking-up', isbn: isbn13 })
    try {
      setPhase({ kind: 'found', result: await lookupIsbn(isbn13) })
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setPhase({ kind: 'not-found', isbn: isbn13 })
      else setPhase({ kind: 'lookup-failed', isbn: isbn13, message: errorMessage(error) })
    }
  }, [])

  const onDetect = useCallback(
    ({ text }: Detection) => {
      const parsed = parseIsbn(text)
      if (!parsed.ok) {
        // Valid barcode, but not a book: say so, keep scanning.
        scanReject()
        setHint(text.length === 12 ? 'That’s a product barcode. Look for the one with “ISBN” printed above it.' : 'That barcode isn’t a book’s ISBN. Try the one on the back cover.')
        return
      }
      setHint(null)
      scanSuccess()
      void lookUp(parsed.isbn13)
    },
    [lookUp],
  )

  const start = useCallback(async () => {
    const video = videoRef.current
    if (!video) return
    setPhase({ kind: 'starting' })
    try {
      stopCamera(streamRef.current)
      streamRef.current = await startCamera(video)
      if (video.paused) {
        setPhase({ kind: 'needs-tap' })
        return
      }
      scannerRef.current ??= new BarcodeScanner(video, onDetect)
      scannerRef.current.start()
      setPhase({ kind: 'scanning' })
    } catch (error) {
      setPhase({ kind: 'camera-problem', problem: error instanceof CameraError ? error.problem : 'unknown' })
    }
  }, [onDetect])

  // Start on arrival; release the camera on the way out and while in the background
  // (iOS stops the stream anyway when the app is hidden).
  useEffect(() => {
    void start()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        scannerRef.current?.stop()
        stopCamera(streamRef.current)
        streamRef.current = null
      } else {
        // Back from the background: restart only if we were watching for barcodes.
        const { kind } = phaseRef.current
        if (kind === 'scanning' || kind === 'starting') void start()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      scannerRef.current?.stop()
      stopCamera(streamRef.current)
    }
  }, [start])

  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => setHint(null), 3500)
    return () => clearTimeout(t)
  }, [hint])

  /** Back to the viewfinder, ready for the next book. */
  const resume = (forgetLast = false) => {
    if (forgetLast) scannerRef.current?.forget()
    if (streamRef.current?.active) {
      scannerRef.current?.start()
      setPhase({ kind: 'scanning' })
    } else {
      void start()
    }
  }

  const onResult = (outcome: ResultOutcome) => {
    if (outcome.kind === 'view') {
      navigate(`/book/${outcome.editionId}`)
      return
    }
    setAdded((list) => [...list, outcome.title])
    const message = outcome.kind === 'library' ? 'Added to your library' : 'Added to your wishlist'
    if (shelfMode) {
      setFlash(`${message}: ${outcome.title}`)
      setTimeout(() => setFlash(null), 2200)
      resume()
    } else if (outcome.kind === 'library') {
      navigate(`/book/${outcome.editionId}`, { replace: true })
    } else {
      setFlash(message)
      setTimeout(() => setFlash(null), 2200)
      resume()
    }
  }

  const toggleShelfMode = () => {
    setShelfMode((on) => {
      localStorage.setItem(SHELF_MODE_KEY, on ? 'off' : 'on')
      return !on
    })
  }

  const close = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'))
  const cameraLive = phase.kind !== 'camera-problem'

  return (
    <main className="fixed inset-0 z-40 overflow-hidden bg-black text-white select-none">
      <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted aria-hidden="true" />

      {/* Dim everything except the viewfinder band. */}
      {cameraLive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-[min(30vh,220px)] w-[86%] max-w-md rounded-[22px] shadow-[0_0_0_200vmax_rgb(0_0_0/0.5)]">
            <Corners />
            {phase.kind === 'scanning' && <span className="absolute inset-x-6 top-1/2 h-0.5 rounded-full bg-[oklch(80%_0.12_155)] shadow-[0_0_14px_oklch(80%_0.12_155)]" style={{ animation: 'scan-line 2.2s ease-in-out infinite' }} />}
            {phase.kind === 'looking-up' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[22px] bg-black/40">
                <Spinner className="size-7" />
                <span className="text-[15px] font-medium">Finding your book…</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3" style={{ paddingTop: 'max(var(--safe-top), 0.75rem)' }}>
        <IconButton label="Close scanner" onClick={close} className="bg-black/40 text-white backdrop-blur-md">
          <CloseIcon />
        </IconButton>
        <button
          type="button"
          role="switch"
          aria-checked={shelfMode}
          onClick={toggleShelfMode}
          className={`tap flex min-h-11 items-center gap-2 rounded-full px-4 text-[15px] font-semibold backdrop-blur-md ${shelfMode ? 'bg-white text-black' : 'bg-black/40 text-white'}`}
        >
          <span className={`size-2 rounded-full ${shelfMode ? 'bg-[oklch(55%_0.12_155)]' : 'bg-white/50'}`} />
          Shelf mode
        </button>
      </div>
      {shelfMode && (
        <div className="absolute inset-x-0 flex justify-end px-3" style={{ top: 'calc(max(var(--safe-top), 0.75rem) + 3.25rem)' }}>
          <button
            type="button"
            onClick={() => {
              scannerRef.current?.stop()
              setPlacing(true)
            }}
            className="tap flex min-h-11 max-w-[75vw] items-center gap-1.5 rounded-full bg-black/40 px-4 text-[15px] font-semibold text-white backdrop-blur-md"
          >
            <PinIcon className="size-4.5 shrink-0" />
            <span className="truncate">{place || 'Which shelf is this?'}</span>
          </button>
        </div>
      )}

      {/* Guidance */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(50%+min(15vh,110px)+1.25rem)] px-8 text-center">
        {flash ? (
          <p className="anim-pop mx-auto inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[15px] font-semibold text-black" role="status">
            <CheckIcon className="size-5 text-[oklch(45%_0.1_155)]" />
            {flash}
          </p>
        ) : hint ? (
          <p className="anim-pop mx-auto max-w-xs rounded-2xl bg-black/60 px-4 py-2.5 text-[15px] backdrop-blur-md" role="status">
            {hint}
          </p>
        ) : phase.kind === 'scanning' ? (
          <p className="text-[16px] font-medium text-white/90 drop-shadow">{shelfMode ? 'Scan one book after another' : 'Point at the barcode on the back of a book'}</p>
        ) : phase.kind === 'starting' ? (
          <p className="text-[16px] text-white/80">Starting camera…</p>
        ) : null}
      </div>

      {phase.kind === 'needs-tap' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Button
            size="lg"
            onClick={() => {
              unlockAudio()
              void videoRef.current?.play().then(() => void start())
            }}
          >
            Start camera
          </Button>
        </div>
      )}

      {phase.kind === 'camera-problem' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <CameraOffIcon className="mb-4 size-12 text-white/70" />
          <h1 className="font-display text-[24px] font-medium">{CAMERA_MESSAGES[phase.problem].title}</h1>
          <p className="mt-2 max-w-sm text-[16px] text-white/75">{CAMERA_MESSAGES[phase.problem].message}</p>
          <div className="mt-6 flex flex-col gap-3">
            <Button size="lg" icon={<KeyboardIcon />} onClick={() => setTyping(true)}>
              Type the ISBN
            </Button>
            {phase.problem !== 'unsupported' && phase.problem !== 'insecure' && (
              <Button size="lg" variant="secondary" className="!bg-white/15 !text-white" onClick={() => void start()}>
                Try again
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Bottom bar */}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4" style={{ paddingBottom: 'max(var(--safe-bottom), 1rem)' }}>
        <div className="min-h-11 content-center text-[14px] font-medium text-white/85">{added.length > 0 && `${added.length} added this session`}</div>
        {phase.kind !== 'camera-problem' && (
          <button type="button" onClick={() => setTyping(true)} className="tap flex min-h-12 items-center gap-2 rounded-full bg-black/45 px-5 text-[15px] font-semibold backdrop-blur-md">
            <KeyboardIcon className="size-5" />
            Type ISBN
          </button>
        )}
      </div>

      {/* Results */}
      <Sheet open={phase.kind === 'found'} onClose={() => resume()} title="Found it">
        {phase.kind === 'found' && <BookResult result={phase.result} onDone={onResult} location={shelfMode ? place.trim() || null : null} />}
      </Sheet>
      <Sheet open={phase.kind === 'not-found'} onClose={() => resume(true)} title="We couldn’t find this book">
        {phase.kind === 'not-found' && (
          <div className="space-y-3 pt-1 pb-3">
            <p className="text-[15px] text-ink-muted">
              ISBN <span className="font-mono">{phase.isbn}</span> isn’t in Open Library or Google Books. You can add it by hand. The ISBN is filled in for you.
            </p>
            <Button size="lg" className="w-full" icon={<KeyboardIcon />} onClick={() => navigate(`/add/manual?isbn=${phase.isbn}`)}>
              Enter details by hand
            </Button>
            <Button size="lg" variant="secondary" className="w-full" onClick={() => resume(true)}>
              Scan another book
            </Button>
          </div>
        )}
      </Sheet>
      <Sheet open={phase.kind === 'lookup-failed'} onClose={() => resume(true)} title="Couldn’t look that up">
        {phase.kind === 'lookup-failed' && (
          <div className="space-y-3 pt-1 pb-3">
            <p className="text-[15px] text-ink-muted">{phase.message}</p>
            <Button size="lg" className="w-full" onClick={() => void lookUp(phase.isbn)}>
              Try again
            </Button>
            <Button size="lg" variant="secondary" className="w-full" onClick={() => resume(true)}>
              Scan another book
            </Button>
          </div>
        )}
      </Sheet>
      <PlaceSheet
        open={placing}
        initial={place}
        onClose={(next) => {
          setPlacing(false)
          if (next !== undefined) {
            setPlace(next)
            localStorage.setItem(SHELF_PLACE_KEY, next)
          }
          if (phaseRef.current.kind === 'scanning') resume()
        }}
      />
      <TypeIsbnSheet
        open={typing}
        onClose={() => setTyping(false)}
        onSubmit={(isbn13) => {
          setTyping(false)
          void lookUp(isbn13)
        }}
      />
    </main>
  )
}

function Corners() {
  const corner = 'absolute size-7 border-white'
  return (
    <>
      <span className={`${corner} top-0 left-0 rounded-tl-[22px] border-t-[3px] border-l-[3px]`} />
      <span className={`${corner} top-0 right-0 rounded-tr-[22px] border-t-[3px] border-r-[3px]`} />
      <span className={`${corner} bottom-0 left-0 rounded-bl-[22px] border-b-[3px] border-l-[3px]`} />
      <span className={`${corner} right-0 bottom-0 rounded-br-[22px] border-r-[3px] border-b-[3px]`} />
    </>
  )
}

function TypeIsbnSheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (isbn13: string) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseIsbn(value)
    if (parsed.ok) {
      setValue('')
      setError(null)
      onSubmit(parsed.isbn13)
    } else {
      setError(
        parsed.reason === 'checksum'
          ? 'One of the digits looks wrong. Check it against the book.'
          : parsed.reason === 'not_a_book'
            ? 'That number isn’t a book ISBN.'
            : 'ISBNs have 10 or 13 digits.',
      )
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Type the ISBN">
      <form onSubmit={submit} className="space-y-3 pt-1 pb-3">
        <p className="text-[15px] text-ink-muted">It’s printed above the barcode, or on the copyright page. 10 or 13 digits.</p>
        <input
          autoFocus
          inputMode="numeric"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="978…"
          aria-label="ISBN"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setError(null)
          }}
          className="min-h-13 w-full rounded-xl bg-surface px-4 py-3 font-mono text-[20px] tracking-wider ring-1 ring-line outline-none focus:ring-2 focus:ring-accent"
        />
        {error && (
          <p className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={value.replace(/\D/g, '').length < 9}>
          Look up
        </Button>
      </form>
    </Sheet>
  )
}

/** Which shelf you're scanning: books added in shelf mode are filed there. */
function PlaceSheet({ open, initial, onClose }: { open: boolean; initial: string; onClose: (place?: string) => void }) {
  const [value, setValue] = useState(initial)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setValue(initial)
  }
  return (
    <Sheet open={open} onClose={() => onClose()} title="Which shelf is this?">
      <form
        className="space-y-4 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          onClose(value.replace(/\s+/g, ' ').trim())
        }}
      >
        <p className="text-[15px] text-ink-muted">Books you add while shelf mode is on are filed here, so you can find them later.</p>
        <LocationField value={value} onChange={setValue} autoFocus />
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" className="flex-1" onClick={() => onClose('')}>
            No place
          </Button>
          <Button type="submit" size="lg" className="flex-1">
            Done
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
