import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { StatsResponse } from '../../shared/api'
import { useCountries, useRecommendations, useStats, useSuggestions } from '../api/queries'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { PageHeader, PageSpinner } from '../components/ui'
import { ChartIcon, ChevronRightIcon, ClockIcon, DnaIcon, GlobeIcon } from '../components/icons'
import { countTo, reducedMotion } from '../lib/motion'

const ROTATE_MS = 7000
const MONTHS = 'JFMAMJJASOND'

/**
 * Explore: your reading, looking back. A card at the top takes turns between your year
 * against its goal, a book you finished on this day in an earlier year, and one you'd
 * like; then the places to dig in (Year in Books, Literary DNA, Around the world) and
 * your year month by month.
 */
export function ExploreScreen() {
  const { others } = useMe()
  const stats = useStats(null)
  const world = useCountries('me', 'authors')
  const countries = world.data?.countries.length ?? null
  const memories = stats.data?.onThisDay ?? []

  return (
    <main className="pb-tabbar">
      <PageHeader title="Explore" subtitle="Your reading, looking back" lamp="right" />
      {stats.isPending ? (
        <PageSpinner variant="cards" rows={4} />
      ) : (
        <div className="anim-content">
          {stats.data && <HeroCards stats={stats.data} />}
          <div className="stagger mx-5 mt-4 grid grid-cols-2 gap-3">
            <Tile i={0} to="/stats" icon={<ChartIcon />} title="Year in Books" detail={stats.data ? plural(stats.data.booksRead, 'book') + ' so far' : 'Stats and goals'} />
            <Tile i={1} to="/dna" icon={<DnaIcon />} title="Literary DNA" detail={others.length ? `Your tastes and ${others.map((m) => m.displayName).join(' and ')}’s` : 'Your tastes'} />
            <Tile i={2} to="/world" icon={<GlobeIcon />} title="Around the world" detail={countries === null ? 'Where your authors are from' : plural(countries, 'country', 'countries')} />
            <Tile i={3} to="/stats#on-this-day" icon={<ClockIcon />} title="On this day" detail={memories.length ? plural(memories.length, 'memory', 'memories') : 'Nothing from today yet'} />
          </div>
          {stats.data && <MonthByMonth stats={stats.data} />}
        </div>
      )}
    </main>
  )
}

function Tile({ to, icon, title, detail, i }: { to: string; icon: ReactNode; title: string; detail: string; i: number }) {
  return (
    <Link to={to} className="tap flex min-h-[118px] flex-col rounded-[20px] bg-surface p-4" style={{ ['--i' as string]: i + 2 }}>
      <span className="flex size-9 items-center justify-center rounded-xl bg-accent-tint text-accent [&_svg]:size-[19px]">{icon}</span>
      <span className="mt-auto pt-3 text-[15px] font-semibold">{title}</span>
      <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-ink-muted">{detail}</span>
    </Link>
  )
}

// ─── The card at the top ─────────────────────────────────────────────────────────

/** Takes turns between a few cards, each for a while; the dot under it fills as it waits. Tap a dot to choose. */
function HeroCards({ stats }: { stats: StatsResponse }) {
  const suggestions = useSuggestions()
  const recs = useRecommendations()
  const cards: { key: string; node: ReactNode }[] = [{ key: 'year', node: <YearCard stats={stats} /> }]
  const memory = stats.onThisDay?.[0]
  if (memory) {
    cards.push({
      key: 'otd',
      node: (
        <BookCard
          to={`/book/${memory.book.editionId}`}
          book={memory.book}
          eyebrow="On this day"
          title={
            <>
              {memory.yearsAgo === 1 ? 'A year' : `${memory.yearsAgo} years`} ago {memory.daysOff === 0 ? 'today' : 'this week'} you finished <i>{memory.book.title}</i>
            </>
          }
          detail={memory.book.rating ? `You gave it ${memory.book.rating} star${memory.book.rating === 1 ? '' : 's'}` : memory.book.authors}
        />
      ),
    })
  }
  const suggested = suggestions.data?.received[0]
  const pick = recs.data?.picks[0]
  if (suggested) {
    cards.push({
      key: 'like',
      node: <BookCard to={`/book/${suggested.editionId}`} book={suggested} eyebrow="You’d like this" title={suggested.title} detail={suggested.message ? `“${suggested.message}”` : suggested.authors} />,
    })
  } else if (pick) {
    cards.push({
      key: 'like',
      node: <BookCard to={`/add/work/${pick.workId}`} book={pick} eyebrow="You’d like this" title={pick.title} detail={pick.reason} />,
    })
  }

  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(() => reducedMotion())
  const current = Math.min(index, cards.length - 1)
  const [shown, setShown] = useState({ index: current, dir: 1 })
  if (shown.index !== current) setShown({ index: current, dir: current > shown.index || (shown.index === cards.length - 1 && current === 0) ? 1 : -1 })

  useEffect(() => {
    if (paused || cards.length < 2) return
    const t = setTimeout(() => setIndex((i) => (i + 1) % cards.length), ROTATE_MS)
    return () => clearTimeout(t)
  }, [index, paused, cards.length])

  return (
    <section aria-roledescription="carousel" aria-label="Highlights" className="mx-5 mt-2" onPointerDown={() => setPaused(true)}>
      <div className="relative">
        <div key={cards[current].key} className={shown.dir > 0 ? 'anim-step' : 'anim-step [--step-from:-16px]'} aria-live={paused ? 'polite' : 'off'}>
          {cards[current].node}
        </div>
      </div>
      {cards.length > 1 && (
        <div className="mt-2.5 flex justify-center gap-1.5">
          {cards.map((c, i) => (
            <button
              key={c.key}
              type="button"
              aria-label={`Show card ${i + 1} of ${cards.length}`}
              aria-current={i === current}
              onClick={() => {
                setPaused(true)
                setIndex(i)
              }}
              className="flex h-6 items-center"
            >
              <span className={`relative block h-1.5 overflow-hidden rounded-full bg-line-strong transition-[width] duration-[var(--dur-base)] ease-[var(--ease-nav)] ${i === current ? 'w-5' : 'w-1.5'}`}>
                {i === current && (
                  <span
                    key={`${index}-${paused}`}
                    className="absolute inset-0 origin-left rounded-full bg-accent"
                    style={paused ? undefined : { animation: `count-dot ${ROTATE_MS}ms linear both` }}
                  />
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

/** This year against the goal: the ring sweeps round and the count runs up. */
function YearCard({ stats }: { stats: StatsResponse }) {
  const goal = stats.goal
  const read = stats.booksRead
  const share = goal ? Math.min(1, read / goal) : read ? 1 : 0
  const R = 30
  const C = 2 * Math.PI * R
  const [swept, setSwept] = useState(false)
  const countRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setSwept(true))
    const stop = countRef.current ? countTo(countRef.current, 0, read) : undefined
    return () => {
      cancelAnimationFrame(raf)
      stop?.()
    }
  }, [read])
  const [today] = useState(() => Date.now())
  let line = 'Set a goal for the year'
  if (goal) {
    const now = new Date(today)
    const start = new Date(now.getFullYear(), 0, 1).getTime()
    const end = new Date(now.getFullYear() + 1, 0, 1).getTime()
    const due = Math.floor((goal * (now.getTime() - start)) / (end - start))
    const ahead = read - due
    line = read >= goal ? 'Goal reached' : ahead > 0 ? `${ahead} ahead of schedule` : ahead < 0 ? `${-ahead} behind schedule` : 'On schedule'
  }
  return (
    <Link to="/stats" className="tap flex min-h-[124px] items-center gap-4 rounded-[24px] border border-accent/30 bg-gradient-to-br from-accent-tint to-surface p-[18px]">
      <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={goal ? `${read} of ${goal} books, ${Math.round(share * 100)}%` : `${read} books this year`} className="shrink-0">
        <circle cx="38" cy="38" r={R} fill="none" stroke="var(--line)" strokeWidth="8" />
        <circle
          cx="38"
          cy="38"
          r={R}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={swept ? C * (1 - share) : C}
          transform="rotate(-90 38 38)"
          className="transition-[stroke-dashoffset] duration-[1100ms] ease-[var(--ease-out-soft)]"
        />
      </svg>
      <span className="min-w-0 flex-1">
        <span className="eyebrow block !text-accent">Year in Books {stats.year}</span>
        <span className="font-display mt-1 block text-[25px] leading-tight">
          <span ref={countRef}>{read}</span>
          {goal ? ` of ${goal} books` : read === 1 ? ' book' : ' books'}
        </span>
        <span className="mt-0.5 block text-[13px] text-ink-muted">{line}</span>
      </span>
      <ChevronRightIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />
    </Link>
  )
}

function BookCard({ to, book, eyebrow, title, detail }: { to: string; book: { title: string; authors: string | null; coverUrl: string | null }; eyebrow: string; title: ReactNode; detail: ReactNode }) {
  return (
    <Link to={to} className="tap flex min-h-[124px] items-center gap-4 rounded-[24px] border border-accent/30 bg-gradient-to-br from-accent-tint to-surface p-[18px]">
      <span className="w-[58px] shrink-0">
        <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="eyebrow block !text-accent">{eyebrow}</span>
        <span className="font-display mt-1 line-clamp-2 block text-[20px] leading-[1.18]">{title}</span>
        {detail && <span className="mt-1 line-clamp-2 block text-[13px] text-ink-muted">{detail}</span>}
      </span>
      <ChevronRightIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />
    </Link>
  )
}

/** Books finished each month this year, as columns that grow in turn. */
function MonthByMonth({ stats }: { stats: StatsResponse }) {
  const max = Math.max(1, ...stats.byMonth)
  const [thisMonth] = useState(() => new Date().getMonth())
  if (!stats.booksRead) return null
  return (
    <Link to="/stats" className="tap mx-5 mt-3 block rounded-[20px] bg-surface p-4">
      <span className="flex items-baseline justify-between">
        <span className="text-[15px] font-semibold">Month by month</span>
        <span className="text-[13px] text-ink-muted">{plural(stats.pagesRead, 'page')} read</span>
      </span>
      <span className="mt-3 flex h-20 items-end gap-1.5" aria-hidden="true">
        {stats.byMonth.map((n, i) => (
          <span key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span
              className={`anim-grow block w-full rounded-t-[4px] ${i === thisMonth ? 'bg-accent' : 'bg-accent/45'}`}
              style={{ height: n ? `${Math.max(8, (n / max) * 100)}%` : 2, animationDelay: `${120 + i * 35}ms` }}
            />
            <span className={`text-[10px] ${i === thisMonth ? 'font-semibold text-accent' : 'text-ink-faint'}`}>{MONTHS[i]}</span>
          </span>
        ))}
      </span>
      <span className="sr-only">{stats.byMonth.map((n, i) => `${MONTHS[i]}: ${n}`).join(', ')}</span>
    </Link>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
