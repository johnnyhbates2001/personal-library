import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { PickLength, PickResponse } from '../../shared/api'
import { pickNextRead, useLocations, useSetStatus, useToggleUpNext, type PickFilters } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Button, NavBar, Spinner } from '../components/ui'
import { useToast } from '../components/Toast'
import { CLOTH, hash } from '../lib/cloth'
import { useSpineColour } from '../lib/useSpineColour'
import { DUR, flyToTab, popElement, reducedMotion } from '../lib/motion'

const LENGTHS: { value: PickLength; label: string; hint: string }[] = [
  { value: 'any', label: 'Any', hint: 'Any length.' },
  { value: 'short', label: 'Short', hint: 'Short: under 250 pages.' },
  { value: 'medium', label: 'Medium', hint: 'Medium: 250 to 450 pages.' },
  { value: 'long', label: 'Long', hint: 'Long: over 450 pages.' },
]

const FILTERS_KEY = 'folio-pick-filters'

function savedFilters(): PickFilters {
  try {
    const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}') as Partial<PickFilters>
    return { who: saved.who === 'both' ? 'both' : 'me', length: LENGTHS.some((l) => l.value === saved.length) ? saved.length! : 'any', location: saved.location ?? null }
  } catch {
    return { who: 'me', length: 'any', location: null }
  }
}

/**
 * "Pick our next read": a random unread book from the shelf, filtered by who
 * hasn't read it, how long it is and where it's kept. Another, and another.
 */
export default function PickScreen() {
  const { others } = useMe()
  const places = useLocations()
  const [filters, setFilters] = useState<PickFilters>(savedFilters)
  const [result, setResult] = useState<PickResponse | null>(null)
  const [seen, setSeen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  // The shown pick steps out while the next is fetched, then the new one comes in.
  const [swapping, setSwapping] = useState(false)

  const pick = async (next: PickFilters, exclude: string[]) => {
    setBusy(true)
    setError(null)
    const swap = !!result?.book
    if (swap) setSwapping(true)
    // Let the old card finish leaving before the new one arrives, however quick the answer.
    const exited = new Promise((r) => setTimeout(r, swap && !reducedMotion() ? DUR.short : 0))
    try {
      let res = await pickNextRead(next, exclude)
      // Seen every match: start again from the top.
      if (!res.book && exclude.length) {
        exclude = []
        res = await pickNextRead(next, [])
      }
      await exited
      setResult(res)
      setSeen(res.book ? [...exclude, res.book.editionId] : exclude)
      setRound((r) => r + 1)
    } catch (e) {
      await exited
      setError(errorMessage(e))
    } finally {
      setSwapping(false)
      setBusy(false)
    }
  }

  // A first pick straight away.
  useEffect(() => {
    const t = setTimeout(() => void pick(filters, []), 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const change = (patch: Partial<PickFilters>) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(next))
    } catch {
      // Private browsing: just don't remember them.
    }
    void pick(next, [])
  }

  const placeList = places.data?.locations ?? []
  const groups: { name: string; options: { label: string; on: boolean; pick: () => void }[] }[] = [
    ...(others.length
      ? [
          {
            name: 'Who hasn’t read it',
            options: [
              { label: 'New to me', on: filters.who === 'me', pick: () => change({ who: 'me' }) },
              { label: 'New to both of us', on: filters.who === 'both', pick: () => change({ who: 'both' }) },
            ],
          },
        ]
      : []),
    { name: 'Length', options: LENGTHS.map((l) => ({ label: l.label, on: filters.length === l.value, pick: () => change({ length: l.value }) })) },
    ...(placeList.length
      ? [
          {
            name: 'Where',
            options: [
              { label: 'Anywhere', on: filters.location === null, pick: () => change({ location: null }) },
              ...placeList.map((p) => ({ label: p.name, on: filters.location?.toLowerCase() === p.name.toLowerCase(), pick: () => change({ location: p.name }) })),
            ],
          },
        ]
      : []),
  ]

  return (
    <main className="pb-10">
      <NavBar title="Pick our next read" />
      <LitShelf book={result?.book ?? null} round={round} />

      {error && (
        <p className="anim-fade mx-5 mt-5 text-[15px] text-danger" role="alert">
          {error}
        </p>
      )}

      {result === null ? (
        busy ? <PickSkeleton /> : <div className="h-40" />
      ) : result.book ? (
        <PickedCard key={round} result={result} busy={busy} leaving={swapping} onAnother={() => void pick(filters, seen)} />
      ) : (
        <div key={round} className="anim-content mx-5 mt-[22px] rounded-[22px] bg-surface p-[22px]">
          <p className="font-display text-[21px]">Nothing matches</p>
          <p className="mt-1.5 text-[14px] leading-[1.45] text-ink-soft">
            {filters.who === 'both' ? 'Everything like that has been read or started by one of you.' : 'You’ve read or started everything like that.'} Try fewer filters.
          </p>
          {busy && (
            <span className="anim-fade mt-3 inline-flex">
              <Spinner className="size-5" />
            </span>
          )}
        </div>
      )}

      <section aria-label="Filters" className="mx-5 mt-[26px] flex flex-col gap-3.5">
        {groups.map((g) => (
          <div key={g.name}>
            <p className="eyebrow mb-1.5">{g.name}</p>
            <div role="radiogroup" aria-label={g.name} className="scroll-x -mx-5 flex gap-1.5 px-5">
              {g.options.map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={o.on}
                  onClick={o.pick}
                  className={`tap h-10 shrink-0 rounded-full border px-3.5 text-[14px] whitespace-nowrap transition-colors ${o.on ? 'border-ink bg-ink font-semibold text-paper' : 'border-line-strong text-ink'}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <p className="text-[12px] text-ink-faint">
          {LENGTHS.find((l) => l.value === filters.length)!.hint} Skips lent books, and books partway through a series you haven’t started.
        </p>
      </section>
    </main>
  )
}

/** A little shelf of spines; the picked one lifts out, lit by the lamp. */
function LitShelf({ book, round }: { book: PickResponse['book']; round: number }) {
  const fromCover = useSpineColour(book?.coverUrl ?? null)
  const pickedColour = fromCover?.cloth ?? (book ? CLOTH[hash(book.title) % CLOTH.length]![0] : 'var(--line-strong)')
  // Same shelf every time, a different neighbour each round.
  const spines = Array.from({ length: 10 }, (_, i) => {
    const h = hash(`${i}-${round % 3}`)
    return { w: 16 + (h % 22), h: 104 + (h % 4) * 9, colour: CLOTH[(i + round) % CLOTH.length]![0] }
  })
  return (
    <div aria-hidden="true" className="mx-5 mt-6">
      <div className="flex h-[150px] items-end justify-center gap-[3px]">
        {spines.slice(0, 5).map((s, i) => (
          <span key={i} className="block rounded-[2px] opacity-40" style={{ width: s.w, height: s.h, background: s.colour }} />
        ))}
        {book && (
          <span
            key={round}
            className="anim-lift block rounded-[2px] transition-transform duration-700"
            style={{
              width: Math.max(20, Math.min(40, Math.round((book.pageCount ?? 300) / 14))),
              height: 124,
              background: pickedColour,
              transform: 'translateY(-26px) rotate(-3deg)',
              boxShadow: 'inset 2px 0 0 rgb(255 255 255 / 0.1), inset -3px 0 0 rgb(0 0 0 / 0.22), 0 0 30px 6px color-mix(in srgb, var(--accent) 45%, transparent)',
            }}
          />
        )}
        {spines.slice(5).map((s, i) => (
          <span key={i} className="block rounded-[2px] opacity-40" style={{ width: s.w, height: s.h, background: s.colour }} />
        ))}
      </div>
      <div className="h-[9px] rounded-[2px] bg-plank shadow-[0_14px_22px_-8px_rgb(0_0_0/0.8)]" />
    </div>
  )
}

/** The picked card's shape while the first pick comes. */
function PickSkeleton() {
  return (
    <div className="anim-fade mx-5 mt-[22px] flex gap-4 rounded-[22px] bg-surface p-[18px]" role="status" aria-label="Picking a book" style={{ animationDelay: '120ms' }}>
      <div className="skeleton aspect-[2/3] w-[76px] shrink-0 rounded-[4px_8px_8px_4px]" />
      <div className="min-w-0 flex-1 space-y-2.5 pt-1">
        <div className="skeleton h-2.5 w-1/3 rounded" />
        <div className="skeleton h-5 w-4/5 rounded" />
        <div className="skeleton h-3.5 w-1/2 rounded" />
        <div className="skeleton mt-3 h-3 w-2/3 rounded" />
      </div>
    </div>
  )
}

/** Delays for the reveal: the card arrives, the cover lifts out, then the words rise after it. */
const after = (ms: number) => ({ animationDelay: `${ms}ms` })

function PickedCard({ result, busy, leaving, onAnother }: { result: PickResponse; busy: boolean; leaving: boolean; onAnother: () => void }) {
  const book = result.book!
  const { me } = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const upNext = useToggleUpNext()
  const start = useSetStatus(book.editionId, me.id)
  const [added, setAdded] = useState(book.inMyUpNext)
  const coverRef = useRef<HTMLDivElement>(null)
  const fail = (e: unknown) => toast.show(errorMessage(e), { tone: 'error' })
  const facts = [book.series && (book.seriesNumber ? `${book.series} #${book.seriesNumber}` : book.series), book.pageCount && `${book.pageCount} pages`, book.locations.join(', ')].filter(Boolean)

  return (
    <>
      <Link
        to={`/book/${book.editionId}`}
        aria-live="polite"
        className={`${leaving ? 'anim-pop-out' : 'anim-pop'} tap mx-5 mt-[22px] flex gap-4 rounded-[22px] bg-surface p-[18px]`}
      >
        <div ref={coverRef} className="anim-lift w-[76px] shrink-0" style={after(60)}>
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="anim-rise text-[11px] tracking-[0.14em] text-accent uppercase" style={after(200)}>
            {result.matches === 1 ? 'The only match' : `One of ${result.matches} matches`}
          </p>
          <p className="anim-rise font-display mt-1.5 text-[23px] leading-[1.1]" style={after(260)}>
            {book.title}
          </p>
          {book.authors && (
            <p className="anim-rise mt-1 truncate text-[14px] text-ink-soft" style={after(320)}>
              {book.authors}
            </p>
          )}
          {facts.length > 0 && (
            <p className="anim-rise mt-2.5 text-[13px] text-ink-muted" style={after(380)}>
              {facts.join(' · ')}
            </p>
          )}
        </div>
      </Link>
      <div className="mx-5 mt-3 flex gap-2">
        <Button variant={result.matches < 2 ? 'secondary' : 'solid'} className="h-[50px] flex-[1.2] !rounded-2xl" busy={busy} disabled={result.matches < 2} onClick={onAnother}>
          {result.matches < 2 ? 'No others match' : 'Pick another'}
        </Button>
        <Button
          variant="secondary"
          className="h-[50px] flex-1 !rounded-2xl !font-normal"
          disabled={added}
          busy={upNext.isPending}
          onClick={(e) => {
            const button = e.currentTarget
            upNext.mutate(
              { editionId: book.editionId, add: true },
              {
                onSuccess: () => {
                  setAdded(true)
                  popElement(button)
                  flyToTab(coverRef.current?.querySelector('[data-cover]'), 'reading')
                  toast.show('Added to your Up Next')
                },
                onError: fail,
              },
            )
          }}
        >
          {added ? 'In Up Next' : 'Add to Up Next'}
        </Button>
      </div>
      <Button
        size="lg"
        className="mx-5 mt-2 w-[calc(100%-2.5rem)]"
        busy={start.isPending}
        onClick={() => start.mutate('reading', { onSuccess: () => navigate(`/book/${book.editionId}`, { replace: true }), onError: fail })}
      >
        Start reading
      </Button>
    </>
  )
}
