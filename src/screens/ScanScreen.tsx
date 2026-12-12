import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { lookupIsbn, useAppendToShelf, useShelves } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { BarcodeScanner, CameraError, startCamera, stopCamera, type CameraProblem, type Detection } from '../scan/scanner'
import { formatIsbn } from '../lib/format'
import { scanReject, scanSuccess, unlockAudio } from '../lib/feedback'
import { BookResult, type ResultOutcome } from '../components/BookResult'
import { Button, Sheet, Spinner, usePresence } from '../components/ui'
import { CameraOffIcon, CheckIcon, CloseIcon, KeyboardIcon, PinIcon } from '../components/icons'
import { LocationField } from '../components/LocationField'
import { ShelfPicker } from '../components/ShelfPicker'
import { popElement, reducedMotion, shakeElement } from '../lib/motion'

const SHELF_MODE_KEY = 'folio-shelf-mode'
const SHELF_PLACE_KEY = 'folio-shelf-place'
const SHELF_ID_KEY = 'folio-shelf-id'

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
  const [params] = useSearchParams()
  const fromShelf = params.get('shelf')
  // Opened from a shelf ("Scan this shelf"): shelf mode, filing onto that shelf.
  const [shelfMode, setShelfMode] = useState(() => !!fromShelf || localStorage.getItem(SHELF_MODE_KEY) === 'on')
  // Where this shelf is: every book scanned in shelf mode is filed there. One of
  // your bookcase shelves (in the order scanned, left to right) or a typed place.
  const [place, setPlace] = useState(() => localStorage.getItem(SHELF_PLACE_KEY) ?? '')
  const [shelfId, setShelfId] = useState(() => fromShelf ?? localStorage.getItem(SHELF_ID_KEY))
  const shelves = useShelves()
  const shelfLabel = shelfId
    ? (shelves.data?.rooms.flatMap((r) => r.bookcases.flatMap((b) => b.shelves)).find((s) => s.id === shelfId)?.label ?? null)
    : null
  // A shelf that's gone (or not loaded yet) files nowhere rather than somewhere wrong.
  const filing = shelfMode ? (shelfId ? shelfLabel : place.trim() || null) : null
  const appendToShelf = useAppendToShelf()
  // The lookup callback reads these when a barcode arrives.
  const shelving = useRef<{ shelfId: string | null; append: typeof appendToShelf.mutateAsync }>({ shelfId: null, append: appendToShelf.mutateAsync })
  useEffect(() => {
    shelving.current = { shelfId: shelfMode && shelfLabel ? shelfId : null, append: appendToShelf.mutateAsync }
  })
  const [placing, setPlacing] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [flash, setFlash] = useState<{ message: string; title?: string } | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const frameRef = useRef<HTMLDivElement>(null)
  // The result sheet waits a beat after the lookup, so the viewfinder's tick (or shake) is seen first.
  const [sheetFor, setSheetFor] = useState<Phase | null>(null)
  useEffect(() => {
    if (phase.kind !== 'found' && phase.kind !== 'not-found' && phase.kind !== 'lookup-failed') return
    const t = setTimeout(() => setSheetFor(phase), reducedMotion() ? 0 : phase.kind === 'found' ? 520 : 380)
    return () => clearTimeout(t)
  }, [phase])
  const sheetOpen = (kind: Phase['kind']) => phase.kind === kind && sheetFor === phase
  const flashShown = usePresence(flash)
  const hintShown = usePresence(hint)

  const lookUp = useCallback(async (isbn13: string) => {
    scannerRef.current?.stop()
    setPhase({ kind: 'looking-up', isbn: isbn13 })
    try {
      const result = await lookupIsbn(isbn13)
      const { shelfId: scanningShelf, append } = shelving.current
      if (scanningShelf && result.presence.copies.length > 0) {
        // Scanning a shelf left to right: a book you have goes straight on the end.
        await append({ shelfId: scanningShelf, editionId: result.edition.id })
        setAdded((list) => [...list, result.edition.title])
        setFlash({ message: 'On the shelf', title: result.edition.title })
        popElement(frameRef.current)
        setTimeout(() => setFlash(null), 2200)
        scannerRef.current?.start()
        setPhase({ kind: 'scanning' })
        return
      }
      setPhase({ kind: 'found', result })
      popElement(frameRef.current)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setPhase({ kind: 'not-found', isbn: isbn13 })
      else setPhase({ kind: 'lookup-failed', isbn: isbn13, message: errorMessage(error) })
      shakeElement(frameRef.current)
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
    const message = outcome.kind === 'library' ? (shelfMode && shelfId && filing ? 'Added and put on the shelf' : 'Added to your library') : 'Added to your wishlist'
    if (shelfMode) {
      setFlash({ message, title: outcome.title })
      setTimeout(() => setFlash(null), 2200)
      resume()
    } else if (outcome.kind === 'library') {
      navigate(`/book/${outcome.editionId}`, { replace: true })
    } else {
      setFlash({ message })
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

  const glass = 'bg-[rgb(20_17_15/0.6)] backdrop-blur-[16px]'

  return (
    <main className="fixed inset-0 z-40 overflow-hidden bg-[#0b0907] text-[#f2ebe1] select-none">
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(120%_80%_at_40%_40%,#3a3028,#0b0907_70%)]" />
      <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted aria-hidden="true" />

      {/* Dim everything except the viewfinder. */}
      {cameraLive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div ref={frameRef} className="relative h-[min(24vh,170px)] w-[72%] max-w-[300px] rounded-[10px] shadow-[0_0_0_200vmax_rgb(11_9_7/0.45)]">
            <Corners />
            {phase.kind === 'scanning' && <span className="scan-sweep absolute inset-x-4 h-0.5 rounded-[1px] bg-[#e0a86a] shadow-[0_0_16px_3px_rgb(224_168_106/0.6)]" />}
            {phase.kind === 'looking-up' && (
              <div className="anim-fade absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-[rgb(11_9_7/0.55)]">
                <Spinner className="size-7 text-[#e0a86a]" />
                <span className="text-[15px] font-medium">Finding your book…</span>
              </div>
            )}
            {/* Found: the frame lights up and a tick draws, then the sheet rises. */}
            {phase.kind === 'found' && (
              <div className="anim-fade absolute inset-0 flex items-center justify-center rounded-[10px] bg-[rgb(224_168_106/0.16)] ring-2 ring-[#e0a86a]">
                <span className="anim-tick flex size-14 items-center justify-center rounded-full bg-[#e0a86a] text-[#14110f] shadow-[0_0_24px_4px_rgb(224_168_106/0.45)]">
                  <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" className="anim-draw" style={{ ['--len' as string]: 22, animationDelay: '140ms' }} />
                  </svg>
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top bar */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4" style={{ paddingTop: 'max(var(--safe-top), 0.75rem)' }}>
        <button type="button" aria-label="Close scanner" onClick={close} className={`tap flex size-11 items-center justify-center rounded-full ${glass}`}>
          <CloseIcon className="size-5" />
        </button>
        {phase.kind === 'found' || phase.kind === 'not-found' || phase.kind === 'lookup-failed' ? (
          <span className={`flex h-11 items-center rounded-full px-4 text-[14px] text-[#cfc5b8] ${glass}`}>Scanning paused</span>
        ) : (
          <button type="button" role="switch" aria-checked={shelfMode} onClick={toggleShelfMode} className={`tap flex h-11 items-center gap-2.5 rounded-full pr-2 pl-4 text-[14px] font-medium ${glass}`}>
            Shelf mode
            <span aria-hidden="true" className={`relative h-7 w-[46px] rounded-full transition-colors duration-300 ${shelfMode ? 'bg-[#e0a86a]' : 'bg-[#3a322b]'}`}>
              <span
                className={`absolute top-0.5 size-6 rounded-full transition-all duration-300 ease-[var(--ease-spring)] ${shelfMode ? 'left-[20px] bg-[#14110f]' : 'left-0.5 bg-[#a89e92]'}`}
              />
            </span>
          </button>
        )}
      </div>

      <div className="absolute inset-x-4 flex flex-col items-center gap-2.5" style={{ top: 'calc(max(var(--safe-top), 0.75rem) + 3.625rem)' }}>
        {shelfMode && (
          <button
            type="button"
            onClick={() => {
              scannerRef.current?.stop()
              setPlacing(true)
            }}
            className={`tap flex h-10 max-w-full items-center gap-2 rounded-full border border-[rgb(224_168_106/0.5)] px-4 text-[14px] ${glass}`}
          >
            <PinIcon className="size-4 shrink-0 text-[#e0a86a]" />
            <span className="truncate">{filing ? <><span className="text-[#a89e92]">Filing on</span> {filing}</> : 'Which shelf is this?'}</span>
          </button>
        )}
        {added.length > 0 && (
          <p className="anim-fade text-[13px] text-[#cfc5b8]">
            <span key={added.length} className="anim-tick font-display inline-block text-[17px] text-[#f2ebe1]">
              {added.length}
            </span>{' '}
            added this session
          </p>
        )}
        {flashShown.shown && (
          <p className={`${flashShown.leaving ? 'anim-toast-out' : 'anim-toast'} mt-1.5 flex w-full max-w-sm items-center gap-3 rounded-2xl bg-[rgb(242_235_225/0.96)] px-4 py-3 text-[14px] leading-[1.35] text-[#14110f]`} role="status">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#2f6b4a] text-white">
              <CheckIcon className="size-3.5" />
            </span>
            <span>
              {flashShown.shown.message}
              {flashShown.shown.title && (
                <>
                  : <em className="font-display">{flashShown.shown.title}</em>
                </>
              )}
            </span>
          </p>
        )}
      </div>

      {phase.kind === 'needs-tap' && (
        <div className="anim-pop absolute inset-0 flex items-center justify-center">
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
        <div className="anim-rise absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <span className="mb-5 flex size-14 items-center justify-center rounded-[18px] bg-[#2a241f]">
            <CameraOffIcon className="size-7 text-[#e0a86a]" />
          </span>
          <h1 className="font-display text-[24px]">{CAMERA_MESSAGES[phase.problem].title}</h1>
          <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-[#cfc5b8]">{CAMERA_MESSAGES[phase.problem].message}</p>
          <div className="mt-6 flex w-full max-w-xs flex-col gap-2">
            <Button size="lg" icon={<KeyboardIcon />} onClick={() => setTyping(true)}>
              Type the ISBN
            </Button>
            {phase.problem !== 'unsupported' && phase.problem !== 'insecure' && (
              <Button size="md" variant="secondary" className="!border-[#3a322b] !text-[#f2ebe1]" onClick={() => void start()}>
                Try again
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Guidance and typing */}
      {phase.kind !== 'camera-problem' && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3.5 px-6 text-center" style={{ paddingBottom: 'max(var(--safe-bottom), 2.75rem)' }}>
          {hintShown.shown ? (
            <p className={`${hintShown.leaving ? 'anim-pop-out' : 'anim-pop'} max-w-xs rounded-2xl bg-[rgb(20_17_15/0.75)] px-4 py-2.5 text-[15px] backdrop-blur-md`} role="status">
              {hintShown.shown}
            </p>
          ) : phase.kind === 'scanning' ? (
            <p className="anim-fade text-[15px]">{shelfMode ? (shelfId && filing ? 'Scan the books from left to right' : 'Scan one book after another') : 'Point at the barcode on the back of a book'}</p>
          ) : phase.kind === 'starting' ? (
            <p className="anim-fade text-[15px] text-[#cfc5b8]">Starting camera…</p>
          ) : null}
          <button type="button" onClick={() => setTyping(true)} className="tap flex h-11 items-center rounded-full bg-[rgb(242_235_225/0.14)] px-5 text-[15px] font-medium backdrop-blur-[16px]">
            Type the ISBN
          </button>
        </div>
      )}

      {/* Results */}
      <Sheet open={sheetOpen('found')} onClose={() => resume()} label="Book found">
        {phase.kind === 'found' && <BookResult result={phase.result} onDone={onResult} onScanAnother={() => resume()} location={filing} />}
      </Sheet>
      <Sheet open={sheetOpen('not-found')} onClose={() => resume(true)} label="We couldn’t find this book">
        {phase.kind === 'not-found' && (
          <div className="pb-2">
            <span className="flex size-14 items-center justify-center rounded-[18px] bg-raised text-accent">
              <NotFoundIcon />
            </span>
            <h2 className="font-display mt-3.5 text-[24px]">We couldn’t find this book</h2>
            <p className="mt-2 text-[14px] leading-normal text-ink-soft">
              ISBN {formatIsbn(phase.isbn)} isn’t in Open Library or Google Books. You can add it by hand. The ISBN is filled in for you.
            </p>
            <Button size="lg" className="mt-4.5 w-full" onClick={() => navigate(`/add/manual?isbn=${phase.isbn}`)}>
              Enter details by hand
            </Button>
            <Button size="md" variant="secondary" className="mt-2 w-full" onClick={() => resume(true)}>
              Scan another book
            </Button>
          </div>
        )}
      </Sheet>
      <Sheet open={sheetOpen('lookup-failed')} onClose={() => resume(true)} title="Couldn’t look that up">
        {phase.kind === 'lookup-failed' && (
          <div className="space-y-2 pt-1 pb-2">
            <p className="pb-2 text-[15px] text-ink-soft">{phase.message}</p>
            <Button size="lg" className="w-full" onClick={() => void lookUp(phase.isbn)}>
              Try again
            </Button>
            <Button size="md" variant="secondary" className="w-full" onClick={() => resume(true)}>
              Scan another book
            </Button>
          </div>
        )}
      </Sheet>
      <PlaceSheet
        open={placing}
        initial={shelfId ? '' : place}
        shelfId={shelfId}
        hasShelves={(shelves.data?.rooms ?? []).some((r) => r.bookcases.some((b) => b.shelves.length > 0))}
        onClose={(next) => {
          setPlacing(false)
          if (next?.kind === 'place') {
            setPlace(next.text)
            setShelfId(null)
            localStorage.setItem(SHELF_PLACE_KEY, next.text)
            localStorage.removeItem(SHELF_ID_KEY)
          } else if (next?.kind === 'shelf') {
            setShelfId(next.id)
            localStorage.setItem(SHELF_ID_KEY, next.id)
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
  return (
    <svg viewBox="0 0 280 170" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" fill="none" aria-hidden="true">
      <path
        d="M2 30V10a8 8 0 018-8h20M250 2h20a8 8 0 018 8v20M278 140v20a8 8 0 01-8 8h-20M30 168H10a8 8 0 01-8-8v-20"
        stroke="#e0a86a"
        strokeWidth="3"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function NotFoundIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4-4M9 9l4 4M13 9l-4 4" />
    </svg>
  )
}

function TypeIsbnSheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (isbn13: string) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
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
      shakeElement(inputRef.current)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Type the ISBN">
      <form onSubmit={submit} className="space-y-3 pt-1 pb-3">
        <p className="text-[15px] text-ink-muted">It’s printed above the barcode, or on the copyright page. 10 or 13 digits.</p>
        <input
          ref={inputRef}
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
          className="min-h-13 w-full rounded-[14px] border border-line bg-paper px-4 py-3 font-mono text-[20px] tracking-wider outline-none focus:border-accent"
        />
        {error && (
          <p className="anim-fade text-[15px] text-danger" role="alert">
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

/** Which shelf you're scanning: one of your bookcase shelves (books go on in the
 *  order you scan them, left to right) or a place typed in. */
function PlaceSheet({
  open,
  initial,
  shelfId,
  hasShelves,
  onClose,
}: {
  open: boolean
  initial: string
  shelfId: string | null
  hasShelves: boolean
  onClose: (next?: { kind: 'place'; text: string } | { kind: 'shelf'; id: string }) => void
}) {
  const [value, setValue] = useState(initial)
  const [picking, setPicking] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setValue(initial)
  }
  return (
    <>
      <Sheet open={open && !picking} onClose={() => onClose()} title="Which shelf is this?">
        <form
          className="space-y-4 pt-1 pb-3"
          onSubmit={(e) => {
            e.preventDefault()
            onClose({ kind: 'place', text: value.replace(/\s+/g, ' ').trim() })
          }}
        >
          {hasShelves && (
            <>
              <p className="text-[15px] text-ink-muted">Pick one of your shelves, then scan the books from left to right: they go on in that order.</p>
              <Button size="lg" className="w-full" onClick={() => setPicking(true)}>
                {shelfId ? 'Choose a different shelf' : 'Choose a shelf'}
              </Button>
              <p className="pt-2 text-[13px] text-ink-faint">Or type a place instead:</p>
            </>
          )}
          {!hasShelves && <p className="text-[15px] text-ink-muted">Books you add while shelf mode is on are filed here, so you can find them later.</p>}
          <LocationField value={value} onChange={setValue} autoFocus={!hasShelves} />
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" className="flex-1" onClick={() => onClose({ kind: 'place', text: '' })}>
              No place
            </Button>
            <Button type="submit" size="lg" className="flex-1" variant={hasShelves ? 'secondary' : 'primary'}>
              Use this place
            </Button>
          </div>
        </form>
      </Sheet>
      <ShelfPicker
        open={open && picking}
        current={shelfId}
        onClose={() => setPicking(false)}
        onPick={(shelf) => {
          setPicking(false)
          onClose({ kind: 'shelf', id: shelf.id })
        }}
      />
    </>
  )
}
