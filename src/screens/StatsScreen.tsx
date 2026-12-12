import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { CHALLENGES, MAX_RATING, type ActivityDay, type ChallengeProgress, type LibraryGlance, type OnThisDay, type StatsBook, type StatsResponse, type TasteYear } from '../../shared/api'
import { useSetChallenge, useSetGoal, useStats } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Button, Chip, Collapse, EmptyState, ErrorNotice, NavBar, PageSpinner, Sheet, TextField } from '../components/ui'
import { ChartIcon, StarIcon } from '../components/icons'
import { CLOTH } from '../lib/cloth'
import { useToast } from '../components/Toast'
import { formatDate, formatMinutes } from '../lib/format'
import { countTo, DUR, popElement, reducedMotion, shakeElement } from '../lib/motion'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Reading stats and "Year in Books": everything comes from what you mark as read. */
export function StatsScreen() {
  const [year, setYear] = useState<number | null>(null)
  const stats = useStats(year)
  const { hash } = useLocation()
  const navType = useNavigationType()
  const ready = !!stats.data

  // Explore links straight to On this day. The section only exists once the stats are in,
  // so scroll to it then (not on Back, where the old place is put back instead).
  const jumped = useRef(false)
  useEffect(() => {
    if (!ready || jumped.current || hash !== '#on-this-day' || navType === 'POP') return
    jumped.current = true
    const raf = requestAnimationFrame(() => document.getElementById('on-this-day')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }))
    return () => cancelAnimationFrame(raf)
  }, [ready, hash, navType])

  return (
    <main className="relative overflow-x-clip pb-16">
      <div aria-hidden="true" className="pointer-events-none absolute top-[60px] left-1/2 -ml-[250px] size-[500px] rounded-full bg-[radial-gradient(circle,var(--glow),transparent_65%)]" />
      <NavBar title="Year in Books" />
      {stats.isPending ? (
        <PageSpinner variant="cards" rows={6} />
      ) : stats.isError && !stats.data ? (
        <ErrorNotice message={errorMessage(stats.error)} onRetry={() => void stats.refetch()} />
      ) : (
        <StatsView stats={stats.data!} onYear={setYear} loading={stats.isPlaceholderData} showMemories={hash === '#on-this-day'} />
      )}
    </main>
  )
}

function StatsView({ stats, onYear, loading, showMemories }: { stats: StatsResponse; onYear: (year: number) => void; loading: boolean; showMemories: boolean }) {
  const [thisYear] = useState(() => new Date().getFullYear())
  const isThisYear = stats.year === thisYear
  return (
    <div className={`transition-opacity duration-[var(--dur-short)] ${loading ? 'opacity-60' : ''}`}>
      {stats.years.length > 1 && (
        <div className="anim-fade scroll-x relative flex gap-1.5 px-5 pt-1" role="group" aria-label="Year">
          {stats.years.map((y) => (
            <Chip key={y} active={y === stats.year} onClick={() => onYear(y)}>
              {y}
            </Chip>
          ))}
        </div>
      )}

      {/* A new year's figures arrive as a whole: they fade up, count up and grow again. */}
      <div key={stats.year} className="anim-content">
        {isThisYear && <OnThisDayCard memories={stats.onThisDay ?? []} always={showMemories} />}
        <Hero stats={stats} isThisYear={isThisYear} />
        <Challenges year={stats.year} challenges={stats.challenges} canChoose={isThisYear} />

        {stats.booksRead === 0 && stats.sessions.days === 0 ? (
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
            {stats.booksRead > 0 && <MonthChart stats={stats} />}
            <ReadingCalendar year={stats.year} days={stats.activity} />
            {stats.booksRead > 0 && (
              <>
                <Highlights stats={stats} />
                <RatingBars stats={stats} />
                <TopLists stats={stats} />
                <CoverWall books={stats.books} year={stats.year} />
              </>
            )}
          </>
        )}

        {stats.tastes.filter((t) => t.booksRead > 0).length > 1 && <TastesOverTime tastes={stats.tastes} current={stats.year} />}

        {stats.library.books > 0 && <LibraryAtAGlance library={stats.library} year={stats.year} />}
        {stats.growth.length > 1 && <LibraryGrowth growth={stats.growth} />}

        <p className="mt-6 px-5 text-[12px] text-ink-faint">
          All time: {plural(stats.allTime.booksRead, 'book')} read
          {stats.allTime.pagesRead ? `, ${plural(stats.allTime.pagesRead, 'page')}` : ''}.
          {stats.undated.length > 0 && ` ${plural(stats.undated.length, 'book')} without a finish date ${stats.undated.length === 1 ? 'isn’t' : 'aren’t'} in any year.`}
        </p>
      </div>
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

  const schedule =
    expected === null || !goal || stats.booksRead >= goal
      ? null
      : stats.booksRead > expected
        ? `${plural(stats.booksRead - expected, 'book')} ahead of schedule`
        : stats.booksRead === expected
          ? 'Right on schedule'
          : `${plural(expected - stats.booksRead, 'book')} behind schedule`

  return (
    <section aria-label={`Books read in ${stats.year}`} className="relative px-5 pt-[26px] text-center">
      <p className="font-display text-[96px] leading-[0.9] font-light tabular-nums">
        <CountUp value={stats.booksRead} />
      </p>
      <p className="font-display mt-1.5 text-[20px]">
        {stats.booksRead === 1 ? 'book' : 'books'} read in {stats.year}
      </p>

      {goal ? (
        <>
          <GoalShelf read={stats.booksRead} goal={goal} />
          <p className="mt-3.5 text-[14px] text-ink-soft">
            {stats.booksRead >= goal ? (
              `Goal reached: ${plural(goal, 'book')}`
            ) : (
              <>
                {stats.booksRead} of {goal} · <CountUp value={Math.round(share * 100)} />%
              </>
            )}
            {schedule && (
              <>
                {' · '}
                <span className="text-accent">{schedule}</span>
              </>
            )}
          </p>
          <button type="button" className="inline-flex h-10 items-center text-[14px] text-accent" onClick={() => setEditing(true)}>
            Change goal
          </button>
        </>
      ) : (
        <Button variant="secondary" size="md" className="mt-5" onClick={() => setEditing(true)}>
          Set a reading goal for {stats.year}
        </Button>
      )}
      <GoalSheet open={editing} year={stats.year} current={goal} onClose={() => setEditing(false)} />
    </section>
  )
}

/** The goal as a shelf: one spine per book, the ones still to read drawn as dashed gaps. */
function GoalShelf({ read, goal }: { read: number; goal: number }) {
  // Past about 40, each spine stands for several books so the row still fits.
  const per = Math.max(1, Math.ceil(goal / 40))
  const slots = Math.ceil(goal / per)
  const filled = Math.min(slots, Math.floor(read / per))
  return (
    <div role="img" aria-label={`Goal: ${Math.min(read, goal)} of ${goal} books`} className="mt-[22px]">
      <div className="flex h-16 items-end justify-center gap-0.5">
        {Array.from({ length: slots }, (_, i) => (
          <span
            key={i}
            className={`anim-spine block w-[9px] rounded-[1px] ${i < filled ? '' : 'border border-dashed border-ink-faint/60'}`}
            style={{ height: 44 + ((i * 7) % 5) * 4, background: i < filled ? CLOTH[(i * 5) % CLOTH.length][0] : undefined, animationDelay: `${i * 30}ms` }}
          />
        ))}
      </div>
      <div className="h-[7px] rounded-[2px] bg-plank shadow-[0_12px_18px_-8px_rgb(0_0_0/0.8)]" />
    </div>
  )
}

function GoalSheet({ open, year, current, onClose }: { open: boolean; year: number; current: number | null; onClose: () => void }) {
  const setGoal = useSetGoal()
  const toast = useToast()
  const [value, setValue] = useState(current ? String(current) : '')
  const field = useRef<HTMLDivElement>(null)
  const target = Number(value)
  const valid = Number.isInteger(target) && target >= 1 && target <= 1000
  // A quick pick runs the number up (or down) to it, rather than swapping it in one go.
  const tween = useRef(0)
  useEffect(() => () => cancelAnimationFrame(tween.current), [])
  const runTo = (to: number) => {
    cancelAnimationFrame(tween.current)
    const from = Number(value) || 0
    if (reducedMotion() || from === to) return setValue(String(to))
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / DUR.long)
      setValue(String(Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3)))))
      if (t < 1) tween.current = requestAnimationFrame(step)
    }
    tween.current = requestAnimationFrame(step)
  }
  const save = (t: number | null) =>
    setGoal.mutate(
      { year, target: t },
      {
        onSuccess: () => {
          toast.show(t ? `Goal set: ${plural(t, 'book')} in ${year}` : 'Goal cleared')
          onClose()
        },
        onError: (e) => {
          shakeElement(field.current)
          toast.show(errorMessage(e), { tone: 'error' })
        },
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
        <div ref={field}>
          <TextField
            label="Books to read"
            inputMode="numeric"
            className="[&_input]:tabular-nums"
            value={value}
            onChange={(e) => {
              cancelAnimationFrame(tween.current)
              setValue(e.target.value.replace(/\D/g, ''))
            }}
            autoFocus
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[12, 24, 36, 52].map((n) => (
            <Chip key={n} active={value === String(n)} onClick={() => runTo(n)}>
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

// ─── Challenges (optional) ───────────────────────────────────────────────────────

/** Challenges you chose for the year, with progress. Entirely optional: until you
 *  choose one, this is a single quiet line. */
function Challenges({ year, challenges, canChoose }: { year: number; challenges: ChallengeProgress[]; canChoose: boolean }) {
  const [choosing, setChoosing] = useState(false)
  const chosen = challenges.filter((c) => c.chosen)
  if (!chosen.length && !canChoose) return null
  return (
    <section aria-labelledby="challenges-h" className="mx-5 mt-6">
      {chosen.length === 0 ? (
        <button type="button" onClick={() => setChoosing(true)} className="tap flex min-h-12 w-full items-center justify-between gap-3 rounded-[18px] border border-dashed border-line-strong px-4 text-left">
          <span>
            <span id="challenges-h" className="block text-[15px] font-medium">
              Fancy a challenge?
            </span>
            <span className="block text-[13px] text-ink-muted">Optional, just for fun: new authors, old books, your unread pile…</span>
          </span>
          <span className="text-[14px] font-semibold text-accent">Choose</span>
        </button>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <h2 id="challenges-h" className="eyebrow">
              Your challenges
            </h2>
            {canChoose && (
              <button type="button" onClick={() => setChoosing(true)} className="min-h-11 text-[13px] text-accent">
                Change challenges
              </button>
            )}
          </div>
          <ul className="stagger space-y-2">
            {chosen.map((c, i) => (
              <ChallengeCard key={c.id} challenge={c} i={i} />
            ))}
          </ul>
        </>
      )}
      {choosing && <ChallengeSheet year={year} challenges={challenges} onClose={() => setChoosing(false)} />}
    </section>
  )
}

function ChallengeCard({ challenge: c, i }: { challenge: ChallengeProgress; i: number }) {
  const info = CHALLENGES[c.id]
  const done = c.progress >= c.target
  const shown = Math.min(c.progress, c.target)
  const swept = useSwept()
  return (
    <li className="rounded-[18px] bg-surface p-3.5" style={{ ['--i' as string]: i }}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-[18px]">
          {info.title}
          {done && <span className="anim-pop ml-2 inline-block align-middle text-[12px] font-semibold text-accent">Done ✓</span>}
        </p>
        <p className="text-[13px] text-ink-muted tabular-nums">
          {shown} of {c.target}
        </p>
      </div>
      <p className="text-[13px] text-ink-soft">{info.description}</p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={c.target}
        aria-valuenow={shown}
        aria-label={`${info.title}: ${shown} of ${c.target}`}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]"
          style={{ width: swept ? `${(shown / c.target) * 100}%` : 0, transitionDelay: swept ? `${120 + i * 35}ms` : undefined }}
        />
      </div>
      {c.books.length > 0 && (
        <ul className="scroll-x -mx-3.5 mt-2.5 flex gap-2 px-3.5">
          {c.books.map((b, i) => (
            <li key={`${b.editionId}-${i}`} className="w-[44px] shrink-0">
              <Link to={`/book/${b.editionId}`} className="tap block" aria-label={b.title}>
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function ChallengeSheet({ year, challenges, onClose }: { year: number; challenges: ChallengeProgress[]; onClose: () => void }) {
  const set = useSetChallenge()
  const toast = useToast()
  // Ticks change straight away; the stats catch up behind.
  const [picked, setPicked] = useState(() => new Set(challenges.filter((c) => c.chosen).map((c) => c.id)))
  const toggle = (id: ChallengeProgress['id'], chosen: boolean, row: HTMLElement | null) => {
    if (chosen) popElement(row)
    setPicked((p) => {
      const next = new Set(p)
      if (chosen) next.add(id)
      else next.delete(id)
      return next
    })
    set.mutate(
      { year, challenge: id, chosen },
      {
        onError: (err) => {
          setPicked((p) => {
            const back = new Set(p)
            if (chosen) back.delete(id)
            else back.add(id)
            return back
          })
          shakeElement(row)
          toast.show(errorMessage(err), { tone: 'error' })
        },
      },
    )
  }
  return (
    <Sheet open onClose={onClose} title={`Challenges for ${year}`}>
      <p className="text-[14px] text-ink-muted">Pick any that sound fun. Books you’ve already finished this year count, and there’s no penalty for not finishing.</p>
      <ul className="mt-3 divide-y divide-line pb-4">
        {challenges.map((c) => {
          const info = CHALLENGES[c.id]
          return (
            <li key={c.id}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{info.title}</span>
                  <span className="block text-[13px] text-ink-muted">
                    {info.description}
                    {c.progress > 0 && ` · ${Math.min(c.progress, c.target)} of ${c.target} so far`}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-[var(--accent)]"
                  checked={picked.has(c.id)}
                  onChange={(e) => toggle(c.id, e.target.checked, e.currentTarget.closest('label'))}
                />
              </label>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

// ─── Tiles ───────────────────────────────────────────────────────────────────────

function Tiles({ stats }: { stats: StatsResponse }) {
  const { nameOf } = useMe()
  const ratings = stats.ratings.reduce((a, b) => a + b, 0)
  const minutes = stats.sessions.minutes
  const household = stats.household.length
  return (
    <dl className="stagger mx-5 mt-[18px] grid grid-cols-3 gap-2">
      <Tile i={0} label="Pages" value={stats.pagesRead} />
      <Tile i={1} label="Rating" value={stats.averageRating ?? '–'} decimals={1} note={ratings ? `from ${ratings}` : undefined} />
      {stats.household.map((h, i) => (
        <Tile key={h.memberId} i={2 + i} label={nameOf(h.memberId)} value={h.booksRead} note={h.booksRead === 1 ? 'book' : 'books'} />
      ))}
      {stats.sessions.days > 0 && <Tile i={2 + household} label="Days read" value={stats.sessions.days} note={stats.sessions.days === 1 ? 'day' : 'days'} />}
      {minutes > 0 && (
        <Tile
          i={3 + household}
          label="Time read"
          value={minutes < 60 ? minutes : minutes / 60}
          decimals={minutes < 60 || minutes >= 600 ? 0 : 1}
          note={minutes < 60 ? 'min' : 'hours'}
        />
      )}
      {stats.booksWithoutPages > 0 && (
        <p className="col-span-3 px-1 text-[12px] text-ink-faint" style={{ ['--i' as string]: 4 + household }}>
          Pages leave out {plural(stats.booksWithoutPages, 'book')} without a page count.
        </p>
      )}
    </dl>
  )
}

/** A figure in a box. Numbers count up to themselves; `decimals` keeps a rating or hours to one place. */
function Tile({ label, value, note, decimals = 0, i = 0 }: { label: string; value: number | string; note?: string; decimals?: number; i?: number }) {
  return (
    <div className="min-w-0 rounded-[18px] bg-surface px-3 py-3.5" style={{ ['--i' as string]: i }}>
      <dt className="eyebrow truncate">{label}</dt>
      <dd className="font-display mt-1.5 text-[24px] leading-tight">
        {typeof value === 'number' ? <CountUp value={value} format={decimals ? (n) => n.toFixed(decimals) : undefined} /> : value}
        {note && <span className="font-sans text-[11px] text-ink-faint"> {note}</span>}
      </dd>
    </div>
  )
}

// ─── Books per month ─────────────────────────────────────────────────────────────

const CHART_H = 118

function MonthChart({ stats }: { stats: StatsResponse }) {
  const max = Math.max(1, ...stats.byMonth)
  const busiest = stats.byMonth.indexOf(max)
  const [active, setActive] = useState(busiest)
  const caption = active === busiest ? `Busiest: ${MONTHS[busiest]}, ${plural(max, 'book')}` : `${MONTHS[active]}: ${plural(stats.byMonth[active], 'book')}`

  return (
    <section aria-labelledby="months-h" className="mx-5 mt-[26px]">
      <h2 id="months-h" className="eyebrow">
        Books each month
      </h2>
      <div role="radiogroup" aria-label="Choose a month" className="mt-3.5 grid grid-cols-12 items-end gap-[5px]" style={{ height: CHART_H }}>
        {stats.byMonth.map((count, m) => {
          const on = m === active
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${MONTHS[m]}, ${plural(count, 'book')}`}
              onClick={() => setActive(m)}
              className="flex h-full flex-col justify-end gap-1.5 outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className={`anim-grow block rounded-[3px] transition-colors duration-200 ${on ? 'bg-accent' : 'bg-line-strong'}`}
                style={{ height: count ? Math.max(4, (count / max) * (CHART_H - 26)) : 2, animationDelay: `${120 + m * 35}ms` }}
              />
              <span className={`text-center text-[11px] ${on ? 'font-semibold text-accent' : 'text-ink-faint'}`}>{MONTHS[m][0]}</span>
            </button>
          )
        })}
      </div>
      <p className="font-display mt-3 text-[17px]" aria-live="polite">
        {caption}
      </p>
      {/* Choosing another month swaps the books beneath with a short fade. */}
      <div key={active} className="anim-content">
        <MonthDetail stats={stats} month={active} />
      </div>
    </section>
  )
}

/** One month up close: the books finished, and the days you read. */
function MonthDetail({ stats, month }: { stats: StatsResponse; month: number }) {
  const books = stats.books.filter((b) => b.finishedAt !== null && new Date(b.finishedAt).getMonth() === month).reverse()
  const prefix = `${stats.year}-${pad(month + 1)}-`
  const days = stats.activity.filter((d) => d.date.startsWith(prefix) && d.read.length)
  const pages = days.reduce((n, d) => n + d.read.reduce((m, r) => m + (r.pages ?? 0), 0), 0)
  const minutes = days.reduce((n, d) => n + d.read.reduce((m, r) => m + (r.minutes ?? 0), 0), 0)
  const finishedPages = books.reduce((n, b) => n + (b.pageCount ?? 0), 0)
  const facts = [
    books.length > 0 && finishedPages > 0 && `${plural(finishedPages, 'page')} in the books finished`,
    days.length > 0 && `${plural(days.length, 'reading day')}${pages ? `, ${plural(pages, 'page')}` : ''}${minutes ? `, ${formatMinutes(minutes)}` : ''}`,
  ].filter(Boolean)
  if (!books.length && !facts.length) return null
  return (
    <div className="mt-2">
      {facts.length > 0 && <p className="text-[13px] text-ink-soft">{facts.join(' · ')}</p>}
      {books.length > 0 && (
        <ul className="stagger scroll-x -mx-5 mt-2.5 flex gap-2.5 px-5" aria-label={`Finished in ${MONTHS[month]}`}>
          {books.map((b, i) => (
            <li key={`${b.editionId}-${i}`} className="w-[60px] shrink-0" style={{ ['--i' as string]: i }}>
              <Link to={`/book/${b.editionId}`} className="tap block" aria-label={`${b.title}, ${b.reread ? 'read again' : 'finished'} ${formatDate(b.finishedAt!)}`}>
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ─── Reading calendar ────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0')

/** How much happened on a day, as a step of the map's one-hue ramp: started only, read, a finish, two or more finishes. */
const dayFill = (d: ActivityDay | undefined) =>
  !d ? 'var(--map-empty)' : d.finished.length >= 2 ? 'var(--map-5)' : d.finished.length ? 'var(--map-4)' : d.read.length ? 'var(--map-3)' : 'var(--map-2)'

function readLine(r: ActivityDay['read'][number]) {
  const bits = [r.pages ? plural(r.pages, 'page') : null, r.minutes ? formatMinutes(r.minutes) : null].filter(Boolean)
  return bits.length ? `${r.title} (${bits.join(', ')})` : r.title
}

function describeDay(d: ActivityDay) {
  const titles = (books: { title: string }[]) => books.map((b) => b.title).join(', ')
  return [
    d.finished.length && `finished ${titles(d.finished)}`,
    d.read.length && `read ${d.read.map(readLine).join(', ')}`,
    d.started.length && `started ${titles(d.started)}`,
  ]
    .filter(Boolean)
    .join('; ')
}

const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' })
}

function ReadingCalendar({ year, days }: { year: number; days: ActivityDay[] }) {
  const [active, setActive] = useState<string | null>(null)
  const [list, setList] = useState(false)
  const [today] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
  const byDate = new Map(days.map((d) => [d.date, d]))
  const finishedDays = days.filter((d) => d.finished.length).length
  const readDays = days.filter((d) => d.read.length).length
  const chosen = active ? byDate.get(active) : undefined
  const caption = chosen
    ? `${dayLabel(chosen.date)}: ${describeDay(chosen)}`
    : readDays
      ? `You read on ${plural(readDays, 'day')}, and finished a book on ${plural(finishedDays, 'day')}.`
      : days.length
        ? `${plural(days.length, 'day')} with a book started or finished, ${finishedDays} with a finish. Move your page on a book you’re reading and the days you read fill in too.`
        : 'No reading days this year yet'

  // A year strip: one column per week, Monday at the top.
  const jan1 = new Date(year, 0, 1)
  const lead = (jan1.getDay() + 6) % 7
  const length = (new Date(year + 1, 0, 1).getTime() - jan1.getTime()) / 86_400_000
  const cells = Array.from({ length: lead + Math.round(length) }, (_, i) => {
    if (i < lead) return null
    const d = new Date(year, 0, 1 + i - lead)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })

  return (
    <section aria-labelledby="days-h" className="mx-5 mt-7">
      <div className="flex items-center justify-between">
        <h2 id="days-h" className="eyebrow">
          Reading days
        </h2>
        {days.length > 0 && (
          <button type="button" onClick={() => setList(!list)} aria-expanded={list} aria-controls="days-list" className="min-h-11 text-[13px] text-accent">
            {list ? 'Show as a calendar' : 'Show as a list'}
          </button>
        )}
      </div>
      <Collapse open={!list}>
        <>
          <div className="anim-fade mt-1 grid grid-flow-col gap-[1.6px]" style={{ gridTemplateRows: 'repeat(7, 5px)', gridAutoColumns: 'minmax(0, 1fr)' }} onPointerLeave={() => setActive(null)}>
            {cells.map((iso, i) => {
              if (!iso) return <span key={i} aria-hidden="true" />
              const d = byDate.get(iso)
              return (
                <span
                  key={iso}
                  aria-hidden="true"
                  onPointerEnter={() => d && setActive(iso)}
                  className={`block rounded-[1px] ${iso > today ? 'bg-surface' : ''}`}
                  style={{
                    background: iso > today ? undefined : dayFill(d),
                    boxShadow: iso === today ? 'inset 0 0 0 1.2px var(--accent)' : undefined,
                  }}
                />
              )
            })}
          </div>
          <div className="mt-2.5 flex gap-3.5 text-[11px] text-ink-muted" aria-hidden="true">
            {[
              ['var(--map-2)', 'Started'],
              ['var(--map-3)', 'Read'],
              ['var(--map-4)', 'Finished'],
              ['var(--map-5)', 'Finished 2+'],
            ].map(([fill, label]) => (
              <span key={label} className="flex items-center gap-[5px]">
                <span className="size-2 rounded-[2px]" style={{ background: fill }} />
                {label}
              </span>
            ))}
          </div>
        </>
      </Collapse>
      <p className="mt-2 text-[13px] text-ink-soft" aria-live="polite">
        {caption}
      </p>
      <Collapse open={list} id="days-list">
        <div className="mt-2">
          <ul className="divide-y divide-line">
            {[...days].reverse().map((d) => (
              <li key={d.date} className="py-2 text-[14px]">
                <p className="text-[12px] text-ink-faint">{dayLabel(d.date)}</p>
                {([['Finished', d.finished], ['Read', d.read], ['Started', d.started]] as const).map(([verb, books]) =>
                  books.map((b, i) => (
                    <p key={`${verb}${b.editionId}-${i}`}>
                      {verb}{' '}
                      <Link to={`/book/${b.editionId}`} className="font-display text-accent">
                        {b.title}
                      </Link>
                      {'pages' in b && (b.pages || b.minutes) ? (
                        <span className="text-ink-muted">
                          {' · '}
                          {[b.pages ? plural(b.pages, 'page') : null, b.minutes ? formatMinutes(b.minutes) : null].filter(Boolean).join(', ')}
                        </span>
                      ) : null}
                    </p>
                  )),
                )}
              </li>
            ))}
          </ul>
        </div>
      </Collapse>
    </section>
  )
}

// ─── Highlights ──────────────────────────────────────────────────────────────────

// ─── On this day ─────────────────────────────────────────────────────────────────

const YEARS_AGO = ['', 'A year', 'Two years', 'Three years', 'Four years', 'Five years', 'Six years', 'Seven years', 'Eight years', 'Nine years', 'Ten years']

/** "A year ago today you finished…", "Two years ago this week…" */
function onThisDayLine(m: OnThisDay): string {
  const ago = `${YEARS_AGO[m.yearsAgo] ?? `${m.yearsAgo} years`} ago`
  return m.daysOff === 0 ? `${ago} today` : `${ago} this week`
}

// Clears the sticky NavBar when the page scrolls to the card.
const UNDER_NAVBAR = 'calc(max(var(--safe-top) + 0.25rem, 0.75rem) + 4.25rem)'

/** `always`: Explore linked here, so say so even when there's nothing from today. */
function OnThisDayCard({ memories, always }: { memories: OnThisDay[]; always: boolean }) {
  if (!memories.length) {
    if (!always) return null
    return (
      <section id="on-this-day" aria-labelledby="otd-h" className="relative mx-5 mt-4 rounded-[22px] border border-dashed border-line-strong p-4" style={{ scrollMarginTop: UNDER_NAVBAR }}>
        <h2 id="otd-h" className="eyebrow">
          On this day
        </h2>
        <p className="mt-1.5 text-[14px] text-ink-soft">Nothing finished around today in earlier years, yet. Check back tomorrow.</p>
      </section>
    )
  }
  const [first, ...rest] = memories
  return (
    <section
      id="on-this-day"
      aria-labelledby="otd-h"
      className="relative mx-5 mt-4 rounded-[22px] border border-accent/40 bg-gradient-to-br from-accent-tint to-surface p-4"
      style={{ scrollMarginTop: UNDER_NAVBAR }}
    >
      <h2 id="otd-h" className="eyebrow">
        On this day
      </h2>
      <Link to={`/book/${first!.book.editionId}`} className="tap mt-3 flex items-center gap-3.5">
        <span className="w-[56px] shrink-0">
          <BookCover title={first!.book.title} authors={first!.book.authors} coverUrl={first!.book.coverUrl} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] text-ink-soft">{onThisDayLine(first!)} you finished</span>
          <span className="font-display mt-0.5 block text-[20px] leading-tight">{first!.book.title}</span>
          {first!.book.rating ? (
            <span className="mt-0.5 block text-[13px] text-accent" aria-label={`${first!.book.rating} stars`}>
              {'★'.repeat(first!.book.rating)}
            </span>
          ) : first!.book.authors ? (
            <span className="mt-0.5 block truncate text-[13px] text-ink-muted">{first!.book.authors}</span>
          ) : null}
        </span>
      </Link>
      {rest.length > 0 && (
        <ul className="stagger mt-3 space-y-1 border-t border-line pt-2.5">
          {rest.map((m, i) => (
            <li key={`${m.book.editionId}-${m.yearsAgo}`} style={{ ['--i' as string]: i + 1 }}>
              <Link to={`/book/${m.book.editionId}`} className="tap block truncate py-1 text-[14px] text-ink-soft">
                {onThisDayLine(m)}: <span className="font-display text-ink italic">{m.book.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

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
    <section aria-labelledby="hl-h" className="mt-7">
      <h2 id="hl-h" className="eyebrow px-5">
        Highlights
      </h2>
      <ul className="stagger scroll-x mt-3 flex gap-2.5 px-5 pb-1">
        {items.map(({ label, book, detail }, i) => (
          <li key={label} className="w-[140px] shrink-0" style={{ ['--i' as string]: i }}>
            <Link to={`/book/${book.editionId}`} className="tap block h-full rounded-[18px] bg-surface p-3">
              <p className="eyebrow">{label}</p>
              <div className="mt-2.5 w-[60px]">
                <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
              </div>
              <p className="font-display mt-2 line-clamp-2 text-[15px] leading-tight">{book.title}</p>
              {label === 'Favourite' && book.rating ? (
                <p className="text-[12px] text-accent" aria-label={`${book.rating} stars`}>
                  {'★'.repeat(book.rating)}
                </p>
              ) : (
                <p className="text-[12px] text-ink-muted">{detail}</p>
              )}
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
    <section className="mx-5 mt-7 rounded-[20px] bg-surface p-4">
      <h2 className="eyebrow">How you rated them</h2>
      <ul className="mt-3 space-y-2">
        {Array.from({ length: MAX_RATING }, (_, i) => MAX_RATING - i).map((stars, row) => {
          const count = stats.ratings[stars - 1]
          return (
            <li key={stars} className="flex items-center gap-3" aria-label={`${stars} stars: ${plural(count, 'book')}`}>
              <span className="flex w-[72px] shrink-0 text-brass" aria-hidden="true">
                {Array.from({ length: stars }, (_, j) => (
                  <StarIcon key={j} filled className="size-3.5 text-accent" />
                ))}
              </span>
              <span className="flex flex-1 items-center gap-2" aria-hidden="true">
                <span
                  className="anim-grow-x h-3.5 rounded-r-[4px] bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]"
                  style={{ width: `${(count / max) * 85}%`, animationDelay: `${120 + row * 35}ms` }}
                />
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
          <h2 className="mb-2 eyebrow">Authors you read most</h2>
          <ol className="stagger divide-y divide-line rounded-[20px] bg-surface px-4">
            {stats.topAuthors
              .filter((a) => a.count > 1)
              .map((a, i) => (
                <li key={a.name} className="flex min-h-12 items-center gap-3 py-2.5" style={{ ['--i' as string]: i }}>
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
          <h2 className="mb-2 eyebrow">What you read about</h2>
          <ul className="stagger flex flex-wrap gap-2">
            {stats.topSubjects.map((s, i) => (
              <li key={s.name} className="rounded-full bg-surface px-3.5 py-1.5 text-[14px] capitalize" style={{ ['--i' as string]: i }}>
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
      <h2 className="eyebrow px-5">Your library</h2>
      <div className="mx-5 mt-3 rounded-[20px] bg-surface p-5">
        <p className="font-display text-[48px] leading-none font-light tabular-nums">
          <CountUp value={library.books} />
        </p>
        <p className="mt-1.5 text-[15px] text-ink-muted">
          {library.books === 1 ? 'book' : 'books'} on the shelf
          {library.copies > library.books && ` · ${plural(library.copies, 'copy', 'copies')}`}
        </p>
        <div className="mt-4 space-y-3">
          {[you!, ...others].map((r, i) => (
            <ShareRead key={r.memberId} i={i} who={r.memberId === you!.memberId ? 'You’ve' : `${nameOf(r.memberId)} has`} read={r.read} total={library.books} />
          ))}
        </div>
      </div>
      <dl className="stagger mx-5 mt-2 grid grid-cols-2 gap-2">
        <Tile i={0} label="Unread by you" value={unread} note={you!.reading ? `and ${you!.reading} on the go` : undefined} />
        <Tile i={1} label="Special copies" value={library.special} note={library.special ? 'signed, firsts and keepsakes' : 'mark one on a book’s page'} />
        <Tile i={2} label="Average length" value={library.averagePages ?? '–'} note={library.averagePages === null ? 'no page counts yet' : 'pages'} />
        <Tile i={3} label={`Added in ${year}`} value={library.addedInYear} note={library.addedInYear === 1 ? 'book' : 'books'} />
      </dl>
    </section>
  )
}

function ShareRead({ who, read, total, i }: { who: string; read: number; total: number; i: number }) {
  const share = total ? read / total : 0
  const swept = useSwept()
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
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]"
          style={{ width: swept ? `${share * 100}%` : 0, transitionDelay: swept ? `${i * 35}ms` : undefined }}
        />
      </div>
    </div>
  )
}

// ─── How your tastes change ──────────────────────────────────────────────────────

function TastesOverTime({ tastes, current }: { tastes: TasteYear[]; current: number }) {
  const years = tastes.filter((t) => t.booksRead > 0).slice(-6).reverse()
  const maxBooks = Math.max(1, ...years.map((t) => t.booksRead))
  return (
    <section aria-labelledby="tastes-h" className="mx-5 mt-8">
      <h2 id="tastes-h" className="eyebrow">
        Your reading over the years
      </h2>
      <ol className="stagger mt-3 space-y-2">
        {years.map((t, i) => (
          <li key={t.year} className={`rounded-[18px] p-3.5 ${t.year === current ? 'bg-surface ring-1 ring-accent/40' : 'bg-surface'}`} style={{ ['--i' as string]: i }}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-display text-[20px]">{t.year}</p>
              <p className="text-[13px] text-ink-muted">
                {plural(t.booksRead, 'book')}
                {t.averagePages ? ` · ${t.averagePages.toLocaleString()} pages on average` : ''}
                {t.averageRating ? ` · ★ ${t.averageRating.toFixed(1)}` : ''}
              </p>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
              <div className="anim-grow-x h-full rounded-full bg-accent" style={{ width: `${(t.booksRead / maxBooks) * 100}%`, animationDelay: `${120 + i * 35}ms` }} />
            </div>
            {(t.topSubjects.length > 0 || t.topAuthor) && (
              <p className="mt-2 text-[13px] leading-[1.45] text-ink-soft">
                {t.topSubjects.length > 0 && <span className="capitalize">{t.topSubjects.join(', ')}</span>}
                {t.topSubjects.length > 0 && t.topAuthor && ' · '}
                {t.topAuthor && <>most read: {t.topAuthor}</>}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

// ─── How the shelf grew ──────────────────────────────────────────────────────────

function LibraryGrowth({ growth }: { growth: StatsResponse['growth'] }) {
  const years = growth.slice(-10)
  const max = Math.max(1, ...years.map((g) => g.total))
  const busiest = years.reduce((a, b) => (b.added > a.added ? b : a), years[0]!)
  const [active, setActive] = useState(years[years.length - 1]!.year)
  const chosen = years.find((g) => g.year === active)!
  return (
    <section aria-labelledby="growth-h" className="mx-5 mt-7">
      <h2 id="growth-h" className="eyebrow">
        How the shelf grew
      </h2>
      <div role="radiogroup" aria-label="Choose a year" className="mt-3.5 flex items-end gap-[5px]" style={{ height: CHART_H }}>
        {years.map((g, i) => {
          const on = g.year === active
          const before = g.total - g.added
          return (
            <button
              key={g.year}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${g.year}: ${plural(g.added, 'book')} added, ${plural(g.total, 'book')} by the end of the year`}
              onClick={() => setActive(g.year)}
              className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1.5 outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="anim-grow flex flex-col justify-end overflow-hidden rounded-[3px]" style={{ height: Math.max(4, (g.total / max) * (CHART_H - 26)), animationDelay: `${120 + i * 35}ms` }}>
                <span className={`block transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`} style={{ height: `${(g.added / Math.max(1, g.total)) * 100}%` }} />
                <span className="block bg-sunken" style={{ height: `${(before / Math.max(1, g.total)) * 100}%` }} />
              </span>
              <span className={`text-center text-[11px] ${on ? 'font-semibold text-accent' : 'text-ink-faint'}`}>{`’${String(g.year).slice(2)}`}</span>
            </button>
          )
        })}
      </div>
      <p className="font-display mt-3 text-[17px]" aria-live="polite">
        {chosen.year}: {plural(chosen.added, 'book')} added, {plural(chosen.total, 'book')} by the end of it
      </p>
      <p className="mt-1 text-[12px] text-ink-faint">
        {busiest.added > 0 && `Biggest year: ${busiest.year}. `}
        Books count from when they were added to Folio, so an import shows as one big year.
      </p>
    </section>
  )
}

// ─── Every book of the year (also the table behind the charts) ───────────────────

function CoverWall({ books, year }: { books: StatsBook[]; year: number }) {
  return (
    <section className="mt-7">
      <h2 className="eyebrow px-5">Your {year} in covers</h2>
      <ul className="stagger mt-3 grid grid-cols-6 gap-1 px-5 sm:grid-cols-9">
        {books.map((b, i) => (
          <li key={`${b.editionId}-${i}`} style={{ ['--i' as string]: i }}>
            <Link
              to={`/book/${b.editionId}`}
              className="tap relative block"
              aria-label={`${b.title}${b.authors ? ` by ${b.authors}` : ''}, ${b.reread ? 'read again' : 'finished'} ${formatDate(b.finishedAt!)}${b.rating ? `, ${b.rating} stars` : ''}${b.pageCount ? `, ${b.pageCount} pages` : ''}`}
            >
              <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              {b.reread && (
                <span aria-hidden className="absolute bottom-0.5 left-0.5 rounded-full bg-ink/75 px-1 text-[9px] leading-[14px] font-medium text-paper">
                  again
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ─── Motion helpers ──────────────────────────────────────────────────────────────

/** True a frame after mounting, so a bar or meter can transition from 0 to its value. */
function useSwept() {
  const [swept, setSwept] = useState(false)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setSwept(true))
    return () => cancelAnimationFrame(raf)
  }, [])
  return swept
}

/** A number that counts up from 0 when it first shows, and from where it was when it changes. */
function CountUp({ value, format = (n: number) => Math.round(n).toLocaleString() }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  // What's on screen now, so a change mid-count carries on from there.
  const shown = useRef(0)
  const fmt = useRef(format)
  useLayoutEffect(() => {
    fmt.current = format
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const f = fmt.current
    if (!reducedMotion()) el.textContent = f(shown.current)
    return countTo(el, shown.current, value, (n) => {
      shown.current = n
      return f(n)
    })
  }, [value])
  return <span ref={ref}>{format(value)}</span>
}

export default StatsScreen
