import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { DnaComparison, DnaResponse, ReaderDna } from '../../shared/api'
import { useDna } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { EmptyState, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { SparkleIcon } from '../components/icons'
import { countTo, reducedMotion } from '../lib/motion'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const pct = (share: number) => `${Math.round(share * 100)}%`

/**
 * Literary DNA: a portrait of your reading tastes, built from everything you've
 * read, side by side with your housemate's.
 */
export function DnaScreen() {
  const dna = useDna()
  return (
    <main className="pb-16">
      <NavBar title="Literary DNA" subtitle="Your tastes, from everything you’ve read." />
      {dna.isPending ? (
        <PageSpinner variant="cards" rows={4} />
      ) : dna.isError && !dna.data ? (
        <ErrorNotice message={errorMessage(dna.error)} onRetry={() => void dna.refetch()} />
      ) : (
        <DnaView data={dna.data!} />
      )}
    </main>
  )
}

function DnaView({ data }: { data: DnaResponse }) {
  const { nameOf } = useMe()
  const [mine, ...others] = data.readers
  if (!mine || mine.booksRead === 0) {
    return (
      <EmptyState
        icon={<SparkleIcon />}
        title="Read a few books first"
        message="Mark books as read (or import your Goodreads or StoryGraph history) and your profile builds itself from them."
        action={
          <Link to="/import" className="min-h-11 content-center text-[15px] font-semibold text-accent">
            Import reading history
          </Link>
        }
      />
    )
  }
  return (
    <div className="anim-content">
      <Profile dna={mine} />
      {data.comparisons.map((c) => {
        const theirs = others.find((o) => o.memberId === c.memberId)
        return theirs && theirs.booksRead > 0 ? (
          <Comparison key={c.memberId} mine={mine} theirs={theirs} comparison={c} name={nameOf(c.memberId)} />
        ) : (
          <p key={c.memberId} className="mx-5 mt-8 text-[14px] text-ink-muted">
            When {nameOf(c.memberId)} has read something, you’ll see how your tastes compare here.
          </p>
        )
      })}
      <p className="mt-8 px-8 text-center text-[12px] leading-[1.5] text-ink-faint">
        Themes come from Open Library’s subjects, which are crowd-sourced, so a few may be off. Length counts short books as under 250 pages and long ones as over 450.
      </p>
    </div>
  )
}

function Profile({ dna }: { dna: ReaderDna }) {
  return (
    <>
      <section className="mx-5 mt-5 rounded-[22px] bg-surface p-5">
        <p className="eyebrow">From {plural(dna.booksRead, 'book')} you’ve read</p>
        {dna.traits.length > 0 ? (
          <ul className="stagger mt-3 flex flex-wrap gap-2">
            {dna.traits.map((t, i) => (
              <li key={t} className="font-display rounded-full bg-accent-tint px-3.5 py-1.5 text-[16px] text-accent" style={{ ['--i' as string]: i }}>
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="font-display mt-2 text-[18px]">A few more books and your traits will show.</p>
        )}
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Fact label="Authors" value={<CountUp value={dna.authors.distinct} />} />
          <Fact label="Countries" value={<CountUp value={dna.countries} />} />
          <Fact label="Rating" value={dna.ratings.average === null ? '–' : <CountUp value={dna.ratings.average} format={(n) => `★ ${n.toFixed(1)}`} />} />
        </dl>
        {dna.authors.favourite && <p className="mt-3 text-[13px] text-ink-soft">The author you return to most: {dna.authors.favourite}</p>}
      </section>

      {dna.themes.length > 0 && (
        <section aria-labelledby="themes-h" className="mx-5 mt-7">
          <h2 id="themes-h" className="eyebrow">
            What you read about
          </h2>
          <ul className="mt-3 space-y-2.5">
            {dna.themes.map((t, i) => (
              <li key={t.name}>
                <p className="flex items-baseline justify-between text-[14px]">
                  <span className="capitalize">{t.name}</span>
                  <span className="text-ink-muted tabular-nums">{pct(t.share)}</span>
                </p>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                  <div className="anim-grow-x h-full rounded-full bg-accent" style={{ width: pct(t.share), animationDelay: `${120 + Math.min(i, 10) * 35}ms` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Strip
        title="How long"
        note={dna.length.averagePages ? `${dna.length.averagePages.toLocaleString()} pages on average` : null}
        parts={[
          ['Short', dna.length.short],
          ['Medium', dna.length.medium],
          ['Long', dna.length.long],
        ]}
      />
      <Strip title="When they were written" note={dna.medianYear ? `Typically from around ${dna.medianYear}` : null} parts={dna.eras.map((e) => [e.label, e.count])} />
      {dna.fiction.fiction + dna.fiction.nonfiction > 0 && (
        <Strip
          title="Fiction or not"
          note={null}
          parts={[
            ['Fiction', dna.fiction.fiction],
            ['Non-fiction', dna.fiction.nonfiction],
          ]}
        />
      )}
    </>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-[14px] bg-paper px-2 py-2.5">
      <dt className="eyebrow truncate">{label}</dt>
      <dd className="font-display mt-1 text-[22px] leading-tight">{value}</dd>
    </div>
  )
}

/** A share-of-the-whole bar with a labelled key: lengths, eras, fiction. */
function Strip({ title, note, parts }: { title: string; note: string | null; parts: [string, number][] }) {
  const total = parts.reduce((n, [, c]) => n + c, 0)
  if (!total) return null
  const shades = ['var(--map-1)', 'var(--map-2)', 'var(--map-3)', 'var(--map-4)', 'var(--map-5)']
  const shade = (i: number) => shades[Math.round((i * (shades.length - 1)) / Math.max(1, parts.length - 1))]
  return (
    <section className="mx-5 mt-7">
      <h2 className="eyebrow">{title}</h2>
      <div
        className="anim-grow-x mt-3 flex h-4 overflow-hidden rounded-full [animation-delay:120ms]"
        role="img"
        aria-label={`${title}: ${parts
          .filter(([, c]) => c)
          .map(([l, c]) => `${l} ${pct(c / total)}`)
          .join(', ')}`}
      >
        {parts.map(([label, count], i) => (count ? <span key={label} style={{ width: pct(count / total), background: shade(i) }} /> : null))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-ink-muted" aria-hidden="true">
        {parts.map(([label, count], i) =>
          count ? (
            <li key={label} className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ background: shade(i) }} />
              {label} · {pct(count / total)}
            </li>
          ) : null,
        )}
      </ul>
      {note && <p className="mt-1.5 text-[13px] text-ink-soft">{note}</p>}
    </section>
  )
}

function Comparison({ mine, theirs, comparison, name }: { mine: ReaderDna; theirs: ReaderDna; comparison: DnaComparison; name: string }) {
  // Every theme either of you reads a lot of, with both shares.
  const rows = comparison.themes.map((t) => ({ name: t.name, me: t.mine, them: t.theirs }))
  const max = Math.max(0.01, ...rows.flatMap((r) => [r.me, r.them]))
  const words = comparison.similarity >= 70 ? 'Kindred readers' : comparison.similarity >= 40 ? 'Plenty in common' : comparison.similarity >= 15 ? 'Some common ground' : 'Different shelves'

  return (
    <section aria-labelledby={`cmp-${comparison.memberId}`} className="mt-10">
      <h2 id={`cmp-${comparison.memberId}`} className="font-display px-5 text-[24px]">
        You and {name}
      </h2>
      <div className="mx-5 mt-3 flex items-center gap-4 rounded-[22px] bg-surface p-5">
        <p className="font-display text-[52px] leading-none font-light tabular-nums">
          <CountUp value={comparison.similarity} />%
        </p>
        <div>
          <p className="font-display text-[18px]">{words}</p>
          <p className="text-[13px] text-ink-muted">How alike the subjects of your books are</p>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="mx-5 mt-5">
          <div className="flex gap-4 text-[12px] text-ink-muted" aria-hidden="true">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-accent" />
              You
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-ink-faint" />
              {name}
            </span>
          </div>
          <ul className="mt-2.5 space-y-2.5">
            {rows.map((r, i) => (
              <li key={r.name} aria-label={`${r.name}: you ${pct(r.me)}, ${name} ${pct(r.them)}`}>
                <p className="text-[14px] capitalize">{r.name}</p>
                {/* Each pair grows in turn, theirs just after yours. */}
                <div className="mt-1 space-y-[3px]" aria-hidden="true">
                  <div className="anim-grow-x h-1.5 rounded-full bg-accent" style={{ width: `${(r.me / max) * 100}%`, minWidth: r.me ? 4 : 0, animationDelay: `${120 + Math.min(i, 10) * 35}ms` }} />
                  <div
                    className="anim-grow-x h-1.5 rounded-full bg-ink-faint"
                    style={{ width: `${(r.them / max) * 100}%`, minWidth: r.them ? 4 : 0, animationDelay: `${180 + Math.min(i, 10) * 35}ms` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="mx-5 mt-5 grid grid-cols-2 gap-2 text-[14px]">
        <Side label="You" dna={mine} />
        <Side label={name} dna={theirs} />
      </dl>

      {(comparison.onlyMine.length > 0 || comparison.onlyTheirs.length > 0) && (
        <p className="mx-5 mt-4 text-[14px] leading-[1.5] text-ink-soft">
          {comparison.onlyMine.length > 0 && (
            <>
              Only you: <span className="capitalize">{comparison.onlyMine.join(', ')}</span>.{' '}
            </>
          )}
          {comparison.onlyTheirs.length > 0 && (
            <>
              Only {name}: <span className="capitalize">{comparison.onlyTheirs.join(', ')}</span>.
            </>
          )}
        </p>
      )}

      {comparison.bothLoved.length > 0 && (
        <div className="mt-6">
          <h3 className="eyebrow px-5">You both loved</h3>
          <ul className="stagger scroll-x mt-3 flex gap-3 px-5">
            {comparison.bothLoved.map((b, i) => (
              <li key={b.editionId} className="w-[76px] shrink-0" style={{ ['--i' as string]: i }}>
                <Link to={`/book/${b.editionId}`} className="tap block">
                  <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-tight">{b.title}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Side({ label, dna }: { label: string; dna: ReaderDna }) {
  return (
    <div className="rounded-[18px] bg-surface p-3.5">
      <dt className="eyebrow truncate">{label}</dt>
      <dd className="mt-1.5 space-y-0.5 text-[13px] text-ink-soft">
        <p>{plural(dna.booksRead, 'book')} read</p>
        {dna.length.averagePages && <p>{dna.length.averagePages.toLocaleString()} pages on average</p>}
        {dna.medianYear && <p>Typically from {dna.medianYear}</p>}
        {dna.ratings.average !== null && <p>★ {dna.ratings.average.toFixed(1)} on average</p>}
        {dna.traits[0] && <p className="text-accent">{dna.traits[0]}</p>}
      </dd>
    </div>
  )
}

/** A number that counts up from 0 when it first shows. */
function CountUp({ value, format = (n: number) => Math.round(n).toLocaleString() }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const fmt = useRef(format)
  useLayoutEffect(() => {
    fmt.current = format
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (!reducedMotion()) el.textContent = fmt.current(0)
    return countTo(el, 0, value, fmt.current)
  }, [value])
  return <span ref={ref}>{format(value)}</span>
}

export default DnaScreen
