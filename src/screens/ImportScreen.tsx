import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MAX_IMPORT_BATCH, parseImport, type ImportBook, type ImportResult, type ParsedImport } from '../../shared/importCsv'
import { importBatch, useRefreshAfterImport } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { Button, NavBar } from '../components/ui'
import { UploadIcon } from '../components/icons'

const SOURCE_NAME = { goodreads: 'Goodreads', storygraph: 'StoryGraph' } as const
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

type Phase =
  | { kind: 'choose'; error?: string }
  | { kind: 'preview'; parsed: ParsedImport }
  | { kind: 'running'; parsed: ParsedImport }
  | { kind: 'done'; parsed: ParsedImport; stopped?: string }

/**
 * Brings in your reading history from Goodreads or StoryGraph. The file is read on
 * the phone; books go to Folio twenty at a time, so a long history takes a minute
 * or two, and can be stopped and picked up again.
 */
export function ImportScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' })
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
    if (!cancelled.current) setPhase({ kind: 'done', parsed, stopped })
  }

  const retryFailed = (parsed: ParsedImport) => {
    const failed = parsed.books.filter((_, i) => results[i]?.outcome === 'failed')
    const next = { ...parsed, books: failed }
    setResults([])
    void run(next, failed, [])
  }

  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5 pb-2">
        <h1 className="page-title">Import</h1>
        <p className="mt-1 text-[15px] text-ink-muted">Bring in your books from Goodreads or StoryGraph.</p>
      </header>

      <div className="space-y-5 px-5 pt-2">
        {phase.kind === 'choose' && <Choose error={phase.error} onFile={(f) => void readFile(f)} />}

        {phase.kind === 'preview' && (
          <Preview parsed={phase.parsed} addOwned={addOwned} onAddOwned={setAddOwned} onStart={() => void run(phase.parsed, phase.parsed.books, [])} onCancel={() => setPhase({ kind: 'choose' })} />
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
            onResume={() => void run(phase.parsed, phase.parsed.books, results)}
            onRetryFailed={() => retryFailed(phase.parsed)}
          />
        )}
      </div>
    </main>
  )
}

function Choose({ error, onFile }: { error?: string; onFile: (file: File) => void }) {
  return (
    <>
      <section className="rounded-2xl bg-surface p-4 shadow-card">
        <h2 className="text-[17px] font-semibold">From Goodreads</h2>
        <p className="mt-1 text-[15px] text-ink-muted">
          On the Goodreads website, go to <b className="font-semibold text-ink">My Books</b>, then <b className="font-semibold text-ink">Import and export</b> and{' '}
          <b className="font-semibold text-ink">Export Library</b>. When the link appears, download the file.
        </p>
      </section>
      <section className="rounded-2xl bg-surface p-4 shadow-card">
        <h2 className="text-[17px] font-semibold">From StoryGraph</h2>
        <p className="mt-1 text-[15px] text-ink-muted">
          In StoryGraph, open <b className="font-semibold text-ink">Manage Account</b>, then <b className="font-semibold text-ink">Export StoryGraph Library</b>. They’ll email you
          the file when it’s ready.
        </p>
      </section>
      <section className="rounded-2xl bg-accent-tint px-4 py-3 text-[14px]">
        Books you’ve read join your reading history (so they count in Year in Books and shape Discover). Your to-read list goes on your wishlist. Nothing already in Folio is
        changed, and it’s safe to import the same file twice.
      </section>
      <label className="tap flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[17px] font-semibold text-accent-ink shadow-card">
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
        <p className="text-center text-[15px] text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  )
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
    ['Want to read (to your wishlist)', count('to-read')],
    ['With your star ratings', rated],
  ]
  // Twenty books a request, a few seconds each.
  const minutes = Math.max(1, Math.round((parsed.books.length / MAX_IMPORT_BATCH) * 4 / 60))

  return (
    <>
      <section className="rounded-2xl bg-surface p-4 shadow-card">
        <p className="text-[13px] font-semibold tracking-wide text-ink-faint uppercase">From {SOURCE_NAME[parsed.source]}</p>
        <p className="mt-1 text-[28px] leading-tight font-semibold">{plural(parsed.books.length, 'book')}</p>
        <dl className="mt-3 divide-y divide-line">
          {rows.map(([label, n]) => (
            <div key={label} className="flex min-h-11 items-center justify-between gap-4">
              <dt className="text-[15px] text-ink-muted">{label}</dt>
              <dd className="text-[15px] font-medium tabular-nums">{n.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        {parsed.skipped > 0 && (
          <p className="mt-2 text-[13px] text-ink-faint">{plural(parsed.skipped, 'row')} left out: did-not-finish, paused or custom shelves.</p>
        )}
      </section>

      {owned > 0 && (
        <label className="flex items-center justify-between gap-4 rounded-2xl bg-surface px-4 py-3 shadow-card">
          <span>
            <span className="block text-[16px]">Put owned books on the shelf</span>
            <span className="block text-[13px] text-ink-faint">
              {plural(owned, 'book is', 'books are')} marked as owned. They’ll be added as yours, unless your household already has a copy.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={addOwned}
            onChange={(e) => onAddOwned(e.target.checked)}
            className="relative h-[31px] w-[51px] shrink-0 cursor-pointer appearance-none rounded-full bg-sunken ring-1 ring-line transition-colors checked:bg-accent before:absolute before:top-[2px] before:left-[2px] before:size-[27px] before:rounded-full before:bg-white before:shadow before:transition-transform checked:before:translate-x-[20px]"
          />
        </label>
      )}

      <Button size="lg" className="w-full" onClick={onStart}>
        Import {plural(parsed.books.length, 'book')}
      </Button>
      <p className="text-center text-[13px] text-ink-faint">About {plural(minutes, 'minute')}. Keep Folio open while it runs.</p>
      <Button variant="ghost" className="w-full" onClick={onCancel}>
        Choose a different file
      </Button>
    </>
  )
}

function Progress({ done, total, onStop }: { done: number; total: number; onStop: () => void }) {
  const share = total ? done / total : 0
  return (
    <section className="rounded-2xl bg-surface p-5 shadow-card">
      <p className="text-[17px] font-semibold">Importing…</p>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-accent-tint" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Import progress">
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(3, share * 100)}%` }} />
      </div>
      <p className="mt-2 text-[14px] text-ink-muted" aria-live="polite">
        {done.toLocaleString()} of {plural(total, 'book')} · finding covers and details on Open Library
      </p>
      <Button variant="secondary" className="mt-4 w-full" onClick={onStop}>
        Stop
      </Button>
    </section>
  )
}

function Summary({
  parsed,
  results,
  stopped,
  onResume,
  onRetryFailed,
}: {
  parsed: ParsedImport
  results: ImportResult[]
  stopped?: string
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
      <section className="rounded-2xl bg-surface p-4 shadow-card">
        <p className="text-[28px] leading-tight font-semibold">{remaining > 0 ? 'Partly imported' : 'Import finished'}</p>
        {stopped && <p className="mt-1 text-[15px] text-ink-muted">{stopped}</p>}
        <dl className="mt-3 divide-y divide-line">
          {rows
            .filter(([, count]) => count > 0)
            .map(([label, count]) => (
              <div key={label} className="flex min-h-11 items-center justify-between gap-4">
                <dt className="text-[15px] text-ink-muted">{label}</dt>
                <dd className="text-[15px] font-medium tabular-nums">{count.toLocaleString()}</dd>
              </div>
            ))}
        </dl>
        {manual > 0 && (
          <p className="mt-2 text-[13px] text-ink-faint">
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
          <details className="rounded-2xl bg-surface px-4 py-3 shadow-card">
            <summary className="min-h-8 cursor-pointer text-[15px] font-medium">Which ones didn’t import?</summary>
            <ul className="mt-2 space-y-1 text-[14px] text-ink-muted">
              {failed.map((r, i) => (
                <li key={i}>{r.title}</li>
              ))}
            </ul>
          </details>
          <Button variant="secondary" size="lg" className="w-full" onClick={onRetryFailed}>
            Try those again
          </Button>
        </>
      )}
      <div className="flex gap-3">
        <Link to="/stats" className="tap flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-surface text-[16px] font-semibold text-accent shadow-card">
          Year in Books
        </Link>
        <Link to="/" className="tap flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-surface text-[16px] font-semibold text-accent shadow-card">
          Library
        </Link>
      </div>
    </>
  )
}

export default ImportScreen
