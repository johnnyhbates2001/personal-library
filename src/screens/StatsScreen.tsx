import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MAX_RATING, type ActivityDay, type LibraryGlance, type StatsBook, type StatsResponse } from '../../shared/api'
import { useSetGoal, useStats } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Button, Chip, EmptyState, ErrorNotice, NavBar, PageSpinner, Sheet, TextField } from '../components/ui'
import { ChartIcon, StarIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { formatDate } from '../lib/format'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Reading stats and "Year in Books": everything comes from what you mark as read. */
export function StatsScreen() {
  const [year, setYear] = useState<number | null>(null)
  const stats = useStats(year)

  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5 pb-1">
        <h1 className="page-title">Year in Books</h1>
      </header>
      {stats.isPending ? (
        <PageSpinner />
      ) : stats.isError && !stats.data ? (
        <ErrorNotice message={errorMessage(stats.error)} onRetry={() => void stats.refetch()} />
      ) : (
        <StatsView stats={stats.data!} onYear={setYear} loading={stats.isPlaceholderData} />
      )}
    </main>
  )
}

function StatsView({ stats, onYear, loading }: { stats: StatsResponse; onYear: (year: number) => void; loading: boolean }) {
  const [thisYear] = useState(() => new Date().getFullYear())
  const isThisYear = stats.year === thisYear
  return (
    <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
      {stats.years.length > 1 && (
        <div className="scroll-x mt-2 flex gap-2 px-5" role="group" aria-label="Year">
          {stats.years.map((y) => (
            <Chip key={y} active={y === stats.year} onClick={() => onYear(y)}>
              {y}
            </Chip>
          ))}
        </div>
      )}

      <Hero stats={stats} isThisYear={isThisYear} />

      {stats.booksRead === 0 ? (
        <EmptyState
          icon={<ChartIcon />}
          title={isThisYear ? 'Your year starts with one book' : `Nothing marked read in ${stats.year}`}
          message="Mark books as read (or import your Goodreads or StoryGraph history) and your year will fill in here."
          action={
            <Link to="/import" className="min-h-11 content-center text-[15px] font-semibold text-accent">
              Import reading history
            </Link>
          }
        />
      ) : (
        <>
          <Tiles stats={stats} />
          <MonthChart stats={stats} />
          {stats.activity && <ReadingCalendar year={stats.year} days={stats.activity} />}
          <Highlights stats={stats} />
          <RatingBars stats={stats} />
          <TopLists stats={stats} />
          <CoverWall books={stats.books} year={stats.year} />
        </>
      )}

      {stats.library && stats.library.books > 0 && <LibraryAtAGlance library={stats.library} year={stats.year} />}

      <p className="mt-10 px-8 text-center text-[13px] text-ink-faint">
        All time: {plural(stats.allTime.booksRead, 'book')} read
        {stats.allTime.pagesRead ? `, ${plural(stats.allTime.pagesRead, 'page')}` : ''}.
        {stats.undated.length > 0 && ` ${plural(stats.undated.length, 'book')} without a finish date ${stats.undated.length === 1 ? 'isn’t' : 'aren’t'} in any year.`}
      </p>
    </div>
  )
}

// ─── Headline: books read, against the goal ──────────────────────────────────────

function Hero({ stats, isThisYear }: { stats: StatsResponse; isThisYear: boolean }) {
  const [editing, setEditing] = useState(false)
  const goal = stats.goal
  const share = goal ? Math.min(1, stats.booksRead / goal) : 0
  // On track: where you'd be by today if you read evenly through the year.
  const [dayOfYear] = useState(() => {
    const now = new Date()
    return (now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86_400_000
  })
  const expected = goal && isThisYear ? Math.floor((goal * dayOfYear) / 365) : null

  return (
    <section className="mx-5 mt-5 rounded-2xl bg-surface p-5 shadow-card">
      <p className="text-[56px] leading-none font-semibold tracking-tight">{stats.booksRead.toLocaleString()}</p>
      <p className="mt-1.5 text-[16px] text-ink-muted">
        {stats.booksRead === 1 ? 'book' : 'books'} read in {stats.year}
      </p>

      {goal ? (
        <div className="mt-5">
          <div
            className="h-2.5 overflow-hidden rounded-full bg-accent-tint"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.min(stats.booksRead, goal)}
            aria-label={`Reading goal: ${stats.booksRead} of ${goal} books`}
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${share * 100}%` }} />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-3 text-[14px]">
            <span className="font-medium">
              {stats.booksRead >= goal ? `Goal reached: ${goal} books` : `${stats.booksRead} of ${goal} · ${Math.round(share * 100)}%`}
            </span>
            <button type="button" className="min-h-11 shrink-0 font-semibold text-accent" onClick={() => setEditing(true)}>
              Change goal
            </button>
          </div>
          {expected !== null && stats.booksRead < goal && (
            <p className="text-[13px] text-ink-faint">
              {stats.booksRead >= expected
                ? stats.booksRead > expected
                  ? `${plural(stats.booksRead - expected, 'book')} ahead of schedule`
                  : 'Right on schedule'
                : `${plural(expected - stats.booksRead, 'book')} behind schedule`}
            </p>
          )}
        </div>
      ) : (
        <Button variant="secondary" className="mt-4" onClick={() => setEditing(true)}>
          Set a reading goal for {stats.year}
        </Button>
      )}
      <GoalSheet open={editing} year={stats.year} current={goal} onClose={() => setEditing(false)} />
    </section>
  )
}

function GoalSheet({ open, year, current, onClose }: { open: boolean; year: number; current: number | null; onClose: () => void }) {
  const setGoal = useSetGoal()
  const toast = useToast()
  const [value, setValue] = useState(current ? String(current) : '')
  const target = Number(value)
  const valid = Number.isInteger(target) && target >= 1 && target <= 1000
  const save = (t: number | null) =>
    setGoal.mutate(
      { year, target: t },
      {
        onSuccess: () => {
          toast.show(t ? `Goal set: ${plural(t, 'book')} in ${year}` : 'Goal cleared')
          onClose()
        },
        onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
      },
    )
  return (
    <Sheet open={open} onClose={onClose} title={`Reading goal for ${year}`}>
      <form
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save(target)
        }}
      >
        <TextField label="Books to read" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} autoFocus />
        <div className="flex flex-wrap gap-2">
          {[12, 24, 36, 52].map((n) => (
            <Chip key={n} active={value === String(n)} onClick={() => setValue(String(n))}>
              {n}
            </Chip>
          ))}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={!valid} busy={setGoal.isPending}>
          Save goal
        </Button>
        {current !== null && (
          <Button variant="ghost" className="w-full" onClick={() => save(null)} disabled={setGoal.isPending}>
            No goal this year
          </Button>
        )}
      </form>
    </Sheet>
  )
}

// ─── Tiles ───────────────────────────────────────────────────────────────────────

function Tiles({ stats }: { stats: StatsResponse }) {
  const { nameOf } = useMe()
  return (
    <section className="mx-5 mt-3 grid grid-cols-2 gap-3">
      <Tile label="Pages read" value={stats.pagesRead.toLocaleString()} note={stats.booksWithoutPages ? `${plural(stats.booksWithoutPages, 'book')} without a page count` : undefined} />
      <Tile
        label="Average rating"
        value={stats.averageRating === null ? '–' : stats.averageRating.toFixed(1)}
        note={stats.averageRating === null ? 'Rate books to see this' : `from ${plural(stats.ratings.reduce((a, b) => a + b, 0), 'rating')}`}
        star={stats.averageRating !== null}
      />
      {stats.household.map((h) => (
        <Tile key={h.memberId} label={`${nameOf(h.memberId)} read`} value={plural(h.booksRead, 'book')} note={h.pagesRead ? `${h.pagesRead.toLocaleString()} pages` : undefined} />
      ))}
    </section>
  )
}

function Tile({ label, value, note, star }: { label: string; value: string; note?: string; star?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-[13px] text-ink-muted">{label}</p>
      <p className="mt-1 flex items-center gap-1 text-[26px] leading-tight font-semibold">
        {value}
        {star && <StarIcon filled className="size-5 text-brass" />}
      </p>
      {note && <p className="mt-0.5 text-[12px] text-ink-faint">{note}</p>}
    </div>
  )
}

// ─── Books per month ─────────────────────────────────────────────────────────────

const CHART_H = 132

function MonthChart({ stats }: { stats: StatsResponse }) {
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...stats.byMonth)
  // A clean top tick: the max rounded up to an even number (or 1).
  const top = max <= 2 ? max : Math.ceil(max / 2) * 2
  const busiest = stats.byMonth.indexOf(max)
  const caption =
    active === null
      ? `Busiest: ${MONTHS[busiest]}, ${plural(max, 'book')}`
      : `${MONTHS[active]}: ${plural(stats.byMonth[active], 'book')}`

  return (
    <section className="mx-5 mt-6 rounded-2xl bg-surface p-4 shadow-card">
      <h2 className="text-[13px] font-semibold tracking-wide text-ink-faint uppercase">Books each month</h2>
      <p className="mt-1 min-h-5 text-[15px] font-medium" aria-live="polite">
        {caption}
      </p>
      <div className="relative mt-3" onPointerLeave={() => setActive(null)}>
        {/* Recessive hairline grid: the top tick and the baseline. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-line" style={{ top: 0 }} aria-hidden="true">
          <span className="absolute -top-2.5 right-0 bg-surface pl-1 text-[11px] text-ink-faint tabular-nums">{top}</span>
        </div>
        <ol className="relative flex items-end border-b border-line" style={{ height: CHART_H }} aria-label="Books finished each month">
          {stats.byMonth.map((count, m) => (
            <li key={m} className="flex h-full flex-1 justify-center">
              <button
                type="button"
                aria-label={`${MONTHS[m]}: ${plural(count, 'book')}`}
                aria-pressed={active === m}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(m)}
                onClick={() => setActive(active === m ? null : m)}
                onFocus={() => setActive(m)}
                className="group flex h-full w-full items-end justify-center outline-none"
              >
                <span
                  className={`block w-full max-w-[22px] rounded-t-[4px] transition-[height,opacity] duration-500 ${active === null || active === m ? 'bg-accent' : 'bg-accent opacity-35'} group-focus-visible:ring-2 group-focus-visible:ring-accent group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-surface`}
                  style={{ height: count ? `${(count / top) * (CHART_H - 8)}px` : 0, marginInline: '1px' }}
                />
              </button>
            </li>
          ))}
        </ol>
        <ol className="mt-1.5 flex text-center text-[11px] text-ink-faint" aria-hidden="true">
          {MONTHS.map((name, m) => (
            <li key={name} className={`flex-1 ${active === m ? 'font-semibold text-ink' : ''}`}>
              {name[0]}
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

// ─── Reading calendar ────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')

/** How much happened on a day, as a step of the map's one-hue ramp: started only, one finish, two or more. */
const dayFill = (d: ActivityDay | undefined) =>
  !d ? 'var(--map-empty)' : d.finished.length >= 2 ? 'var(--map-5)' : d.finished.length ? 'var(--map-4)' : 'var(--map-2)'

function describeDay(d: ActivityDay) {
  const titles = (books: { title: string }[]) => books.map((b) => b.title).join(', ')
  return [d.finished.length && `finished ${titles(d.finished)}`, d.started.length && `started ${titles(d.started)}`].filter(Boolean).join('; ')
}

const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' })
}

function ReadingCalendar({ year, days }: { year: number; days: ActivityDay[] }) {
  const [active, setActive] = useState<string | null>(null)
  const [today] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
  const byDate = new Map(days.map((d) => [d.date, d]))
  const finishedDays = days.filter((d) => d.finished.length).length
  const chosen = active ? byDate.get(active) : undefined
  const caption = chosen
    ? `${dayLabel(chosen.date)}: ${describeDay(chosen)}`
    : days.length
      ? `${plural(days.length, 'day')} with a book started or finished, ${finishedDays} with a finish`
      : 'No start or finish dates this year yet'

  return (
    <section className="mx-5 mt-6 rounded-2xl bg-surface p-4 shadow-card">
      <h2 className="text-[13px] font-semibold tracking-wide text-ink-faint uppercase">Reading days</h2>
      <p className="mt-1 min-h-10 text-[15px] font-medium" aria-live="polite">
        {caption}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3" onPointerLeave={() => setActive(null)}>
        {MONTHS.map((name, m) => {
          const lead = (new Date(year, m, 1).getDay() + 6) % 7
          const length = new Date(year, m + 1, 0).getDate()
          return (
            <div key={name}>
              <p className="mb-1 text-[11px] font-medium text-ink-muted">{name.slice(0, 3)}</p>
              <ol className="grid grid-cols-7 gap-[2px]" aria-label={name}>
                {Array.from({ length: lead }, (_, i) => (
                  <li key={`lead${i}`} aria-hidden="true" />
                ))}
                {Array.from({ length }, (_, i) => {
                  const iso = `${year}-${pad(m + 1)}-${pad(i + 1)}`
                  const d = byDate.get(iso)
                  const cell = `block aspect-square w-full rounded-[2px] ${iso > today ? 'opacity-40' : ''} ${iso === today ? 'ring-1 ring-ink-muted' : ''}`
                  return (
                    <li key={iso}>
                      {d ? (
                        <button
                          type="button"
                          aria-label={`${dayLabel(iso)}: ${describeDay(d)}`}
                          aria-pressed={active === iso}
                          onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(iso)}
                          onClick={() => setActive(iso)}
                          onFocus={() => setActive(iso)}
                          className={`${cell} outline-none focus-visible:ring-2 focus-visible:ring-accent ${active === iso ? 'ring-2 ring-ink' : ''}`}
                          style={{ background: dayFill(d) }}
                        />
                      ) : (
                        <span className={cell} style={{ background: dayFill(undefined) }} aria-hidden="true" />
                      )}
                    </li>
                  )
                })}
              </ol>
            </div>
          )
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-muted" aria-hidden="true">
        {[
          ['var(--map-2)', 'Started'],
          ['var(--map-4)', 'Finished'],
          ['var(--map-5)', '2+ finished'],
        ].map(([fill, label]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="size-3 rounded-[2px]" style={{ background: fill }} />
            {label}
          </span>
        ))}
      </div>
      {days.length > 0 && (
        <details className="mt-3 border-t border-line pt-2">
          <summary className="min-h-11 content-center text-[14px] font-semibold text-accent">Show as a list</summary>
          <ul className="divide-y divide-line">
            {[...days].reverse().map((d) => (
              <li key={d.date} className="py-2 text-[14px]">
                <p className="text-[12px] text-ink-faint">{dayLabel(d.date)}</p>
                {([['Finished', d.finished], ['Started', d.started]] as const).map(([verb, books]) =>
                  books.map((b) => (
                    <p key={verb + b.editionId}>
                      {verb}{' '}
                      <Link to={`/book/${b.editionId}`} className="font-display text-accent">
                        {b.title}
                      </Link>
                    </p>
                  )),
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

// ─── Highlights ──────────────────────────────────────────────────────────────────

function Highlights({ stats }: { stats: StatsResponse }) {
  const h = stats.highlights
  const items = [
    h.favourite && { label: 'Favourite', book: h.favourite, detail: h.favourite.rating ? `${h.favourite.rating} stars` : '' },
    h.longest && { label: 'Longest', book: h.longest, detail: `${h.longest.pageCount!.toLocaleString()} pages` },
    h.shortest && { label: 'Shortest', book: h.shortest, detail: `${h.shortest.pageCount!.toLocaleString()} pages` },
    h.first && stats.booksRead > 1 && { label: 'First of the year', book: h.first, detail: formatDate(h.first.finishedAt!) },
    h.latest && { label: stats.booksRead > 1 ? 'Most recent' : 'Finished', book: h.latest, detail: formatDate(h.latest.finishedAt!) },
  ].filter((x): x is { label: string; book: StatsBook; detail: string } => !!x)

  return (
    <section className="mt-7">
      <h2 className="font-display px-5 text-[22px] font-medium">Highlights</h2>
      <ul className="scroll-x mt-3 flex gap-4 px-5 pt-1 pb-2">
        {items.map(({ label, book, detail }) => (
          <li key={label} className="w-[112px] shrink-0">
            <Link to={`/book/${book.editionId}`} className="tap block">
              <p className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-faint uppercase">{label}</p>
              <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
              <p className="font-display mt-1.5 line-clamp-2 text-[14px] leading-tight">{book.title}</p>
              <p className="mt-0.5 text-[12px] text-ink-muted">{detail}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ─── Ratings ─────────────────────────────────────────────────────────────────────

function RatingBars({ stats }: { stats: StatsResponse }) {
  const total = stats.ratings.reduce((a, b) => a + b, 0)
  if (!total) return null
  const max = Math.max(...stats.ratings)
  return (
    <section className="mx-5 mt-6 rounded-2xl bg-surface p-4 shadow-card">
      <h2 className="text-[13px] font-semibold tracking-wide text-ink-faint uppercase">How you rated them</h2>
      <ul className="mt-3 space-y-2">
        {Array.from({ length: MAX_RATING }, (_, i) => MAX_RATING - i).map((stars) => {
          const count = stats.ratings[stars - 1]
          return (
            <li key={stars} className="flex items-center gap-3" aria-label={`${stars} stars: ${plural(count, 'book')}`}>
              <span className="flex w-[72px] shrink-0 text-brass" aria-hidden="true">
                {Array.from({ length: stars }, (_, j) => (
                  <StarIcon key={j} filled className="size-3.5" />
                ))}
              </span>
              <span className="flex flex-1 items-center gap-2" aria-hidden="true">
                <span className="h-3.5 rounded-r-[4px] bg-accent transition-[width] duration-500" style={{ width: `${(count / max) * 85}%` }} />
                <span className="text-[13px] text-ink-muted tabular-nums">{count}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ─── Authors and subjects ────────────────────────────────────────────────────────

function TopLists({ stats }: { stats: StatsResponse }) {
  return (
    <>
      {stats.topAuthors.length > 0 && stats.topAuthors[0].count > 1 && (
        <section className="mx-5 mt-6">
          <h2 className="mb-2 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">Authors you read most</h2>
          <ol className="divide-y divide-line rounded-2xl bg-surface px-4 shadow-card">
            {stats.topAuthors
              .filter((a) => a.count > 1)
              .map((a, i) => (
                <li key={a.name} className="flex min-h-12 items-center gap-3 py-2.5">
                  <span className="w-4 text-[13px] text-ink-faint tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[16px]">{a.name}</span>
                  <span className="text-[14px] text-ink-muted">{plural(a.count, 'book')}</span>
                </li>
              ))}
          </ol>
        </section>
      )}
      {stats.topSubjects.length > 0 && (
        <section className="mx-5 mt-6">
          <h2 className="mb-2 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">What you read about</h2>
          <ul className="flex flex-wrap gap-2">
            {stats.topSubjects.map((s) => (
              <li key={s.name} className="rounded-full bg-surface px-3.5 py-1.5 text-[14px] capitalize shadow-card">
                {s.name} <span className="text-ink-faint">· {s.count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

// ─── The shelf at a glance ────────────────────────────────────────────────────────

function LibraryAtAGlance({ library, year }: { library: LibraryGlance; year: number }) {
  const { nameOf } = useMe()
  const [you, ...others] = library.readers
  const unread = Math.max(0, library.books - you!.read - you!.reading)
  return (
    <section className="mt-8">
      <h2 className="font-display px-5 text-[22px] font-medium">Your library</h2>
      <div className="mx-5 mt-3 rounded-2xl bg-surface p-5 shadow-card">
        <p className="text-[40px] leading-none font-semibold tracking-tight">{library.books.toLocaleString()}</p>
        <p className="mt-1.5 text-[15px] text-ink-muted">
          {library.books === 1 ? 'book' : 'books'} on the shelf
          {library.copies > library.books && ` · ${plural(library.copies, 'copy', 'copies')}`}
        </p>
        <div className="mt-4 space-y-3">
          {[you!, ...others].map((r) => (
            <ShareRead key={r.memberId} who={r.memberId === you!.memberId ? 'You’ve' : `${nameOf(r.memberId)} has`} read={r.read} total={library.books} />
          ))}
        </div>
      </div>
      <div className="mx-5 mt-3 grid grid-cols-2 gap-3">
        <Tile label="Unread by you" value={unread.toLocaleString()} note={you!.reading ? `and ${you!.reading} on the go` : undefined} />
        <Tile label="Special copies" value={library.special.toLocaleString()} note={library.special ? 'signed, firsts and keepsakes' : 'mark one on a book’s page'} />
        <Tile label="Average length" value={library.averagePages === null ? '–' : `${library.averagePages.toLocaleString()}`} note={library.averagePages === null ? 'no page counts yet' : 'pages'} />
        <Tile label={`Added in ${year}`} value={library.addedInYear.toLocaleString()} note={library.addedInYear === 1 ? 'book' : 'books'} />
      </div>
    </section>
  )
}

function ShareRead({ who, read, total }: { who: string; read: number; total: number }) {
  const share = total ? read / total : 0
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3 text-[14px]">
        <span className="font-medium">
          {who} read {read.toLocaleString()}
        </span>
        <span className="text-ink-muted tabular-nums">{Math.round(share * 100)}%</span>
      </p>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-accent-tint"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={read}
        aria-label={`${who} read ${read} of ${total} books on the shelf`}
      >
        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  )
}

// ─── Every book of the year (also the table behind the charts) ───────────────────

function CoverWall({ books, year }: { books: StatsBook[]; year: number }) {
  return (
    <section className="mt-8">
      <h2 className="font-display px-5 text-[22px] font-medium">Your {year} in covers</h2>
      <ul className="mt-3 grid grid-cols-4 gap-2.5 px-5 sm:grid-cols-6">
        {books.map((b) => (
          <li key={b.editionId}>
            <Link
              to={`/book/${b.editionId}`}
              className="tap block"
              aria-label={`${b.title}${b.authors ? ` by ${b.authors}` : ''}, finished ${formatDate(b.finishedAt!)}${b.rating ? `, ${b.rating} stars` : ''}${b.pageCount ? `, ${b.pageCount} pages` : ''}`}
            >
              <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default StatsScreen
