import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { MAX_IMPORT_BATCH, parseImport, type ImportBook, type ImportResult, type ParsedImport } from '../../shared/importCsv'
import { importBatch, useRefreshAfterImport } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { Button, Collapse, NavBar } from '../components/ui'
import { CheckIcon, ChevronDownIcon, UploadIcon } from '../components/icons'
import { countTo, shakeElement } from '../lib/motion'

const SOURCE_NAME = { goodreads: 'Goodreads', storygraph: 'StoryGraph' } as const
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

type Phase =
  | { kind: 'choose'; error?: string }
  | { kind: 'preview'; parsed: ParsedImport }
  | { kind: 'running'; parsed: ParsedImport }
  | { kind: 'done'; parsed: ParsedImport; stopped?: string; failed?: boolean }

/**
 * Brings in your reading history from Goodreads or StoryGraph. The file is read on
 * the phone; books go to Folio twenty at a time, so a long history takes a minute
 * or two, and can be stopped and picked up again.
 */
const STEPS = ['Choose', 'Preview', 'Importing', 'Summary'] as const
const STEP_OF: Record<Phase['kind'], (typeof STEPS)[number]> = { choose: 'Choose', preview: 'Preview', running: 'Importing', done: 'Summary' }

export function ImportScreen() {
  const [phase, setPhaseNow] = useState<Phase>({ kind: 'choose' })
  const [backwards, setBackwards] = useState(false)
  // Going back a step slides the earlier one in from the left.
  const setPhase = (next: Phase, back = false) => {
    setBackwards(back)
    setPhaseNow(next)
  }
  const [addOwned, setAddOwned] = useState(true)
  const [results, setResults] = useState<ImportResult[]>([])
  const cancelled = useRef(false)
  const refresh = useRefreshAfterImport()

  useEffect(() => () => void (cancelled.current = true), [])

  async function readFile(file: File) {
    try {
      const parsed = parseImport(await file.text())
      if (!parsed.books.length) return setPhase({ kind: 'choose', error: 'There are no books in that file to bring in.' })
      setResults([])
      setPhase({ kind: 'preview', parsed })
    } catch (e) {
      setPhase({ kind: 'choose', error: e instanceof Error ? e.message : 'That file couldn’t be read.' })
    }
  }

  /** Sends the books from `start` on; results arrive in order, so the count is where to resume. */
  async function run(parsed: ParsedImport, books: ImportBook[], done: ImportResult[]) {
    cancelled.current = false
    setPhase({ kind: 'running', parsed })
    const all = [...done]
    let stopped: string | undefined
    for (let i = done.length; i < books.length && !cancelled.current; i += MAX_IMPORT_BATCH) {
      const batch = books.slice(i, i + MAX_IMPORT_BATCH)
      let attempt = 0
      for (;;) {
        try {
          all.push(...(await importBatch({ books: batch, addOwned })).results)
          setResults([...all])
          break
        } catch (e) {
          // A hiccup gets two more tries; being rate limited or offline stops, to resume later.
          const retryable = !(e instanceof ApiError) || e.status >= 500
          if (retryable && ++attempt < 3) {
            await new Promise((r) => setTimeout(r, 1500 * attempt))
            continue
          }
          stopped = errorMessage(e)
          break
        }
      }
      if (stopped) break
    }
    refresh()
    if (!cancelled.current) setPhase({ kind: 'done', parsed, stopped, failed: stopped !== undefined })
  }

  const retryFailed = (parsed: ParsedImport) => {
    const failed = parsed.books.filter((_, i) => results[i]?.outcome === 'failed')
    const next = { ...parsed, books: failed }
    setResults([])
    void run(next, failed, [])
  }

  return (
    <main className="pb-16">
      <NavBar title="Import" />
      <ol aria-label="Steps" className="mx-5 mt-1.5 grid grid-cols-4 gap-1.5">
        {STEPS.map((label, i) => {
          const at = STEPS.indexOf(STEP_OF[phase.kind])
          return (
            <li key={label} aria-current={i === at ? 'step' : undefined} className="h-1 overflow-hidden rounded-[2px] bg-line-strong">
              {/* Each step fills from the left as it's reached. */}
              <span
                className="block h-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]"
                style={{ width: i <= at ? '100%' : '0%', transitionDelay: i === at && !backwards ? '120ms' : undefined }}
              />
              <span className="sr-only">
                Step {i + 1}: {label}
              </span>
            </li>
          )
        })}
      </ol>

      <div key={phase.kind} className="anim-step space-y-4 px-5 pt-[18px]" style={backwards ? { ['--step-from' as string]: '-16px' } : undefined}>
        {phase.kind === 'choose' && <Choose error={phase.error} onFile={(f) => void readFile(f)} />}

        {phase.kind === 'preview' && (
          <Preview parsed={phase.parsed} addOwned={addOwned} onAddOwned={setAddOwned} onStart={() => void run(phase.parsed, phase.parsed.books, [])} onCancel={() => setPhase({ kind: 'choose' }, true)} />
        )}

        {phase.kind === 'running' && (
          <Progress
            done={results.length}
            total={phase.parsed.books.length}
            onStop={() => {
              cancelled.current = true
              refresh()
              setPhase({ kind: 'done', parsed: phase.parsed, stopped: 'Stopped. Everything imported so far is saved.' })
            }}
          />
        )}

        {phase.kind === 'done' && (
          <Summary
            parsed={phase.parsed}
            results={results}
            stopped={phase.stopped}
            failed={phase.failed}
            onResume={() => void run(phase.parsed, phase.parsed.books, results)}
            onRetryFailed={() => retryFailed(phase.parsed)}
          />
        )}
      </div>
    </main>
  )
}

function Choose({ error, onFile }: { error?: string; onFile: (file: File) => void }) {
  const picker = useRef<HTMLLabelElement>(null)
  // A file that couldn't be used: the picker shakes as the message shows.
  useEffect(() => {
    if (error) shakeElement(picker.current)
  }, [error])
  return (
    <>
      <p className="font-display text-[20px] leading-[1.35]">Bring in what you’ve read from Goodreads or StoryGraph.</p>
      <ul className="list-disc space-y-0.5 pl-[18px] text-[14px] leading-[1.6] text-ink-soft">
        <li>Read books join your reading history, Year in Books and Discover.</li>
        <li>Your to-read list goes on your wishlist. Paused and did-not-finish books keep their status.</li>
        <li>Nothing already in Folio is changed. Importing twice is safe.</li>
      </ul>
      <div className="space-y-2 pt-1">
        <Disclosure label="Getting the file from Goodreads">
          <p className="pb-3.5 text-[14px] leading-normal text-ink-soft">
            On the Goodreads website: My Books › Import and export › Export Library. When the link appears, download the file.
          </p>
        </Disclosure>
        <Disclosure label="Getting the file from StoryGraph">
          <p className="pb-3.5 text-[14px] leading-normal text-ink-soft">Manage Account › Export StoryGraph Library. It arrives by email.</p>
        </Disclosure>
      </div>
      <label ref={picker} className="tap mt-2 flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-[18px] bg-accent px-5 text-[16px] font-semibold text-accent-ink focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-2 focus-within:ring-offset-paper">
        <UploadIcon />
        Choose the .csv file
        <input
          type="file"
          accept=".csv,text/csv,text/comma-separated-values"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onFile(file)
            e.target.value = ''
          }}
        />
      </label>
      {error && (
        <p key={error} className="anim-fade text-center text-[15px] text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

/** A heading that opens to show more, in place of <details>, so it can glide open. */
function Disclosure({ label, tone = '', children }: { label: string; tone?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="rounded-2xl bg-surface px-4">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={`flex min-h-12 w-full items-center justify-between gap-3 text-left text-[15px] ${tone}`}>
        {label}
        <ChevronDownIcon className={`size-4 shrink-0 text-ink-faint transition-transform duration-[var(--dur-short)] ease-[var(--ease-out-soft)] ${open ? 'rotate-180' : ''}`} />
      </button>
      <Collapse open={open} id={id}>
        {children}
      </Collapse>
    </div>
  )
}

/** Counts a number up from 0 on first show, then on to each new value. */
function useCount<E extends Element>(value: number) {
  const ref = useRef<E>(null)
  const was = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current as unknown as HTMLElement | null
    if (!el) return
    el.textContent = was.current.toLocaleString()
    const stop = countTo(el, was.current, value)
    was.current = value
    return stop
  }, [value])
  return ref
}

function Preview({
  parsed,
  addOwned,
  onAddOwned,
  onStart,
  onCancel,
}: {
  parsed: ParsedImport
  addOwned: boolean
  onAddOwned: (value: boolean) => void
  onStart: () => void
  onCancel: () => void
}) {
  const count = (status: ImportBook['status']) => parsed.books.filter((b) => b.status === status).length
  const owned = parsed.books.filter((b) => b.owned).length
  const rated = parsed.books.filter((b) => b.rating).length
  const rows: [string, number][] = [
    ['Read', count('read')],
    ['Reading now', count('reading')],
    ['Paused or not finished', count('paused') + count('did_not_finish')],
    ['Want to read · to your wishlist', count('to-read')],
    ['With your star ratings', rated],
  ]
  // Twenty books a request, a few seconds each.
  const minutes = Math.max(1, Math.round((parsed.books.length / MAX_IMPORT_BATCH) * 4 / 60))
  const total = useCount<HTMLSpanElement>(parsed.books.length)

  return (
    <>
      <section>
        <p className="text-[13px] tracking-[0.14em] text-accent uppercase">From {SOURCE_NAME[parsed.source]}</p>
        <p className="font-display mt-1 text-[44px] leading-none font-light">
          <span ref={total}>{parsed.books.length.toLocaleString()}</span> {parsed.books.length === 1 ? 'book' : 'books'}
        </p>
        <dl className="stagger mt-4 border-b border-line">
          {rows.map(([label, n], i) => (
            <div key={label} style={{ ['--i' as string]: i }} className="flex min-h-[46px] items-center justify-between gap-4 border-t border-line text-[15px]">
              <dt>{label}</dt>
              <dd className="text-ink-soft tabular-nums">{n.toLocaleString()}</dd>
            </div>
          ))}
          {parsed.skipped > 0 && (
            <div style={{ ['--i' as string]: rows.length }} className="flex min-h-[46px] items-center justify-between gap-4 border-t border-line text-[15px] text-ink-muted">
              <dt>Left out (custom shelves)</dt>
              <dd className="tabular-nums">{parsed.skipped.toLocaleString()}</dd>
            </div>
          )}
        </dl>
      </section>

      {owned > 0 && (
        <label className="flex cursor-pointer items-center justify-between gap-3.5 rounded-2xl bg-surface px-4 py-3.5">
          <span>
            <span className="block text-[15px]">Put owned books on the shelf</span>
            <span className="mt-0.5 block text-[12px] leading-[1.4] text-ink-muted">
              {plural(owned, 'book is', 'books are')} marked as owned. They’ll be added as yours, unless your household already has a copy.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={addOwned}
            onChange={(e) => onAddOwned(e.target.checked)}
            className="relative h-[30px] w-[50px] shrink-0 cursor-pointer appearance-none rounded-full bg-line-strong transition-colors duration-300 checked:bg-accent before:absolute before:top-[3px] before:left-[3px] before:size-6 before:rounded-full before:bg-paper before:transition-transform before:duration-300 before:ease-[var(--ease-land)] checked:before:translate-x-5 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          />
        </label>
      )}

      <Button size="lg" className="w-full" onClick={onStart}>
        Import {plural(parsed.books.length, 'book')}
      </Button>
      <p className="-mt-2 text-center text-[13px] text-ink-faint">About {plural(minutes, 'minute')}. Keep Folio open while it runs.</p>
      <Button variant="ghost" className="-mt-2 w-full !text-ink-muted" onClick={onCancel}>
        Choose a different file
      </Button>
    </>
  )
}

const RING = 2 * Math.PI * 76

function Progress({ done, total, onStop }: { done: number; total: number; onStop: () => void }) {
  const share = total ? done / total : 0
  const count = useCount<SVGTextElement>(done)
  return (
    <section className="flex flex-col items-center pt-4 text-center">
      <svg width="180" height="180" viewBox="0 0 180 180" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Import progress">
        <circle cx="90" cy="90" r="76" fill="none" stroke="var(--line-strong)" strokeWidth="10" />
        <circle
          cx="90"
          cy="90"
          r="76"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={RING}
          strokeDashoffset={RING * (1 - share)}
          transform="rotate(-90 90 90)"
          className="transition-[stroke-dashoffset] duration-[700ms] ease-[var(--ease-out-soft)]"
        />
        <text ref={count} x="90" y="100" textAnchor="middle" fill="var(--ink)" className="font-display" fontSize="34">
          {done.toLocaleString()}
        </text>
      </svg>
      <p className="mt-3.5 text-[16px]" aria-live="polite">
        {done.toLocaleString()} of {plural(total, 'book')}
      </p>
      <p className="mt-1 text-[13px] text-ink-muted">Finding covers and details on Open Library</p>
      <Button variant="secondary" size="md" className="mt-8 w-full" onClick={onStop}>
        Stop
      </Button>
    </section>
  )
}

function Summary({
  parsed,
  results,
  stopped,
  failed: halted,
  onResume,
  onRetryFailed,
}: {
  parsed: ParsedImport
  results: ImportResult[]
  stopped?: string
  failed?: boolean
  onResume: () => void
  onRetryFailed: () => void
}) {
  const n = (outcome: ImportResult['outcome']) => results.filter((r) => r.outcome === outcome).length
  const shelved = results.filter((r) => r.shelved).length
  const manual = results.filter((r) => r.match === 'manual').length
  const failed = results.filter((r) => r.outcome === 'failed')
  const remaining = parsed.books.length - results.length
  const rows: [string, number][] = [
    // Results come back in the order the books were sent.
    ['Added to your reading history', results.filter((r, i) => r.outcome === 'added' && parsed.books[i]?.status !== 'to-read').length],
    ['Put on the shelf', shelved],
    ['Added to your wishlist', n('wishlisted')],
    ['Already in Folio, gaps filled in', n('updated')],
    ['Already in Folio, nothing to add', n('unchanged')],
    ['Couldn’t be imported', failed.length],
  ]

  return (
    <>
      <section>
        {remaining > 0 ? (
          <p className="font-display text-[32px] leading-tight font-[350]">Partly imported</p>
        ) : (
          // The moment it's all in: a tick pops in beside the word.
          <p className="font-display flex items-center gap-3 text-[32px] leading-tight font-[350]">
            <span className="anim-pop flex size-11 shrink-0 items-center justify-center rounded-full bg-good/15 text-good" style={{ animationDelay: '120ms' }} aria-hidden="true">
              <CheckIcon className="anim-tick size-6" style={{ animationDelay: '260ms' }} strokeWidth={2.6} />
            </span>
            Import finished
          </p>
        )}
        {stopped && <p className={`mt-1 text-[15px] ${halted ? 'anim-shake text-danger' : 'text-ink-muted'}`}>{stopped}</p>}
        <dl className="stagger mt-4 border-b border-line">
          {rows
            .filter(([, count]) => count > 0)
            .map(([label, count], i) => (
              <div key={label} style={{ ['--i' as string]: i }} className="flex min-h-[46px] items-center justify-between gap-4 border-t border-line text-[15px]">
                <dt>{label}</dt>
                <dd className="text-ink-soft tabular-nums">{count.toLocaleString()}</dd>
              </div>
            ))}
        </dl>
        {manual > 0 && (
          <p className="mt-3 text-[13px] text-ink-faint">
            {plural(manual, 'book')} {manual === 1 ? 'wasn’t' : 'weren’t'} on Open Library, so {manual === 1 ? 'it was' : 'they were'} added with the details from your export and no
            cover. You can edit them from the book page.
          </p>
        )}
      </section>

      {remaining > 0 && (
        <Button size="lg" className="w-full" onClick={onResume}>
          Carry on ({plural(remaining, 'book')} to go)
        </Button>
      )}
      {failed.length > 0 && remaining === 0 && (
        <>
          <Disclosure label="Which ones didn’t import?" tone="text-accent">
            <ul className="space-y-1 pb-3.5 text-[14px] text-ink-soft">
              {failed.map((r, i) => (
                <li key={i}>{r.title}</li>
              ))}
            </ul>
          </Disclosure>
          <Button variant="secondary" size="lg" className="w-full" onClick={onRetryFailed}>
            Try those again
          </Button>
        </>
      )}
      <div className="flex flex-col gap-1.5 pt-2">
        <Link to="/stats" className="tap flex min-h-14 items-center justify-center rounded-[18px] bg-accent text-[16px] font-semibold text-accent-ink">
          See your Year in Books
        </Link>
        <Link to="/" className="tap flex min-h-11 items-center justify-center text-[15px]">
          Go to the library
        </Link>
      </div>
    </>
  )
}

export default ImportScreen
