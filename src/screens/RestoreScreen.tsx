import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { addCounts, emptyCounts, planRestore, restoreBatches, type RestoreCounts, type RestorePlan } from '../../shared/restore'
import { api, ApiError, errorMessage } from '../api/client'
import { useRefreshAfterImport } from '../api/queries'
import { useMe } from '../auth/AuthProvider'
import { Button, NavBar } from '../components/ui'
import { UploadIcon } from '../components/icons'
import { formatDate } from '../lib/format'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

type Phase =
  | { kind: 'choose'; error?: string }
  | { kind: 'preview'; plan: RestorePlan }
  | { kind: 'running'; plan: RestorePlan; done: number }
  | { kind: 'done'; plan: RestorePlan; stopped?: string }

/**
 * Restores a Folio export: your books, reading history, lists and notes. It merges,
 * so nothing already here changes and restoring the same file twice is safe.
 */
export default function RestoreScreen() {
  const { me } = useMe()
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' })
  const [counts, setCounts] = useState<RestoreCounts>(emptyCounts)
  const cancelled = useRef(false)
  const refresh = useRefreshAfterImport()
  useEffect(() => () => void (cancelled.current = true), [])

  async function readFile(file: File) {
    try {
      const plan = planRestore(await file.text())
      if (!plan.books.length) return setPhase({ kind: 'choose', error: 'There are no books in that export.' })
      setPhase({ kind: 'preview', plan })
    } catch (e) {
      setPhase({ kind: 'choose', error: e instanceof Error ? e.message : 'That file couldn’t be read.' })
    }
  }

  async function run(plan: RestorePlan) {
    cancelled.current = false
    let total = emptyCounts()
    setCounts(total)
    setPhase({ kind: 'running', plan, done: 0 })
    let stopped: string | undefined
    for (const books of restoreBatches(plan.books)) {
      if (cancelled.current) break
      let attempt = 0
      for (;;) {
        try {
          total = addCounts(total, await api.post<RestoreCounts>('/restore', { books }))
          setCounts(total)
          setPhase({ kind: 'running', plan, done: total.books })
          break
        } catch (e) {
          const retryable = !(e instanceof ApiError) || e.status >= 500
          if (retryable && ++attempt < 3) {
            await new Promise((r) => setTimeout(r, 1500 * attempt))
            continue
          }
          stopped = `${errorMessage(e)} Restoring again picks up where this stopped (nothing is added twice).`
          break
        }
      }
      if (stopped) break
    }
    refresh()
    if (!cancelled.current) setPhase({ kind: 'done', plan, stopped })
  }

  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5">
        <h1 className="font-display text-[40px] leading-none font-[350]">Restore</h1>
      </header>
      <div key={phase.kind} className="anim-step space-y-4 px-5 pt-[18px]">
        {phase.kind === 'choose' && (
          <>
            <p className="font-display text-[20px] leading-[1.35]">Bring back a Folio export: your books, reading history, lists and notes.</p>
            <ul className="list-disc space-y-0.5 pl-[18px] text-[14px] leading-[1.6] text-ink-soft">
              <li>It merges: nothing already in Folio is changed or removed.</li>
              <li>Restoring the same file twice adds nothing the second time.</li>
              <li>Your copies come back with their places. Bookcases aren’t in the export, so build them again under Bookshelves (copies whose place is a shelf’s name go on it).</li>
            </ul>
            <label className="tap mt-2 flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-[18px] bg-accent px-5 text-[16px] font-semibold text-accent-ink focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-2 focus-within:ring-offset-paper">
              <UploadIcon />
              Choose the .json export
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void readFile(file)
                  e.target.value = ''
                }}
              />
            </label>
            {phase.error && (
              <p className="text-center text-[15px] text-danger" role="alert">
                {phase.error}
              </p>
            )}
          </>
        )}

        {phase.kind === 'preview' && (
          <>
            <p className="text-[15px] text-ink-soft">
              {phase.plan.from.displayName || 'Someone'}’s export{phase.plan.from.exportedAt ? ` from ${formatDate(Date.parse(phase.plan.from.exportedAt))}` : ''}.
            </p>
            {phase.plan.from.username && phase.plan.from.username !== me.username && (
              <p className="rounded-2xl bg-surface p-4 text-[14px] text-danger" role="alert">
                This export belongs to {phase.plan.from.displayName || phase.plan.from.username}, not you. Their reading history would become yours. Only go on if that’s what you want.
              </p>
            )}
            <dl className="divide-y divide-line rounded-[20px] bg-surface px-4">
              {(
                [
                  ['Books', phase.plan.totals.books],
                  ['Copies on the shelf', phase.plan.totals.copies],
                  ['Reads', phase.plan.totals.reads],
                  ['On your wishlist', phase.plan.totals.wishlist],
                  ['Notes and quotes', phase.plan.totals.notes],
                  ['Reading sessions', phase.plan.totals.sessions],
                ] as [string, number][]
              ).map(([label, n]) => (
                <div key={label} className="flex min-h-12 items-center justify-between text-[15px]">
                  <dt>{label}</dt>
                  <dd className="text-ink-soft tabular-nums">{n.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
            <Button size="lg" className="w-full" onClick={() => void run(phase.plan)}>
              Restore
            </Button>
            <Button variant="secondary" size="lg" className="w-full" onClick={() => setPhase({ kind: 'choose' })}>
              Choose another file
            </Button>
          </>
        )}

        {phase.kind === 'running' && (
          <>
            <p className="font-display text-[20px]">Restoring…</p>
            <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={phase.plan.books.length} aria-valuenow={phase.done}>
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(phase.done / phase.plan.books.length) * 100}%` }} />
            </div>
            <p className="text-[14px] text-ink-muted">
              {phase.done.toLocaleString()} of {plural(phase.plan.books.length, 'book')}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                cancelled.current = true
                refresh()
                setPhase({ kind: 'done', plan: phase.plan, stopped: 'Stopped. Everything restored so far is saved; restore again to finish.' })
              }}
            >
              Stop
            </Button>
          </>
        )}

        {phase.kind === 'done' && (
          <>
            <p className="font-display text-[20px]">{phase.stopped ? 'Partly restored' : 'Restored'}</p>
            {phase.stopped && <p className="text-[14px] text-danger">{phase.stopped}</p>}
            <RestoreSummary counts={counts} />
            {phase.stopped && (
              <Button size="lg" className="w-full" onClick={() => void run(phase.plan)}>
                Carry on restoring
              </Button>
            )}
            <Link to="/" className="flex min-h-12 items-center justify-center text-[15px] font-semibold text-accent">
              Go to the library
            </Link>
          </>
        )}
      </div>
    </main>
  )
}

function RestoreSummary({ counts }: { counts: RestoreCounts }) {
  const added: [string, number][] = (
    [
      ['copies on the shelf', counts.copies],
      ['reading statuses', counts.reading],
      ['earlier reads', counts.pastReads],
      ['reading sessions', counts.sessions],
      ['notes and quotes', counts.notes],
      ['on your wishlist', counts.wishlist],
      ['in your Up Next', counts.upNext],
      ['tags', counts.tags],
      ['loans', counts.loans],
      ['borrowed books', counts.borrowings],
    ] as [string, number][]
  ).filter(([, n]) => n > 0)
  return (
    <div className="rounded-[20px] bg-surface p-4 text-[15px]">
      <p>
        Went through {plural(counts.books, 'book')}
        {counts.created ? `, ${counts.created.toLocaleString()} of them new to Folio` : ''}.
      </p>
      {added.length ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-[18px] text-ink-soft">
          {added.map(([label, n]) => (
            <li key={label}>
              {n.toLocaleString()} {label}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-ink-soft">Everything in the file was already here, so nothing changed.</p>
      )}
    </div>
  )
}
