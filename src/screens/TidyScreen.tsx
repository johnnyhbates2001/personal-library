import { useQuery } from '@tanstack/react-query'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { TidyBook, TidyResponse } from '../../shared/api'
import { api, errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { EmptyState, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { CheckIcon, ChevronRightIcon } from '../components/icons'
import { countTo, DUR, EASE, flipSnapshot, reducedMotion } from '../lib/motion'

/** Every row's key, so a fixed book can leave and the rest glide up. */
function keysOf(data: TidyResponse) {
  const rows = (group: string, books: TidyBook[]) => books.map((b) => `${group}:${b.editionId}`)
  const groups: [string, TidyBook[]][] = [
    ['linked', data.notLinked.books],
    ['cover', data.noCover.books],
    ['pages', data.noPages.books],
    ['country', data.noCountry.books],
    ['twice', data.twoEditions.flatMap((g) => g.books)],
  ]
  return groups.flatMap(([g, books]) => (books.length ? [`head:${g}`, ...rows(g, books)] : []))
}

/** Gaps on the shelf, each with a way to fix it. */
export default function TidyScreen() {
  const tidy = useQuery({ queryKey: ['tidy'], queryFn: () => api.get<TidyResponse>('/tidy') })
  const { ref, shown } = useGlide(tidy.data)
  if (!shown && tidy.isPending) {
    return (
      <main className="pb-16">
        <NavBar title="Tidy up" />
        <PageSpinner />
      </main>
    )
  }
  if (!shown) {
    return (
      <main className="pb-16">
        <NavBar title="Tidy up" />
        <ErrorNotice message={errorMessage(tidy.error)} onRetry={() => void tidy.refetch()} />
      </main>
    )
  }
  const { notLinked, noCover, noPages, noCountry, twoEditions } = shown
  const all = notLinked.total + noCover.total + noPages.total + noCountry.total + twoEditions.length
  return (
    <main className="pb-16">
      <NavBar title="Tidy up" subtitle={all ? 'Small gaps on your shelf. Fixing them makes stats, the map and Discover better.' : undefined} />
      {all === 0 ? (
        <EmptyState icon={<CheckIcon />} title="All tidy" message="Every book on your shelf has a cover, a page count and an author with a country, and nothing is here twice." />
      ) : (
        <div ref={ref} className="anim-content">
          <Group id="linked" title="Not linked to Open Library" total={notLinked.total} hint="Typed in by hand. Find each on Open Library to get its series, subjects and author pages.">
            {notLinked.books.map((b, i) => (
              <Row key={b.editionId} flip={`linked:${b.editionId}`} index={i} book={b} to={`/book/${b.editionId}?link=1`} />
            ))}
          </Group>
          <Group id="cover" title="No cover" total={noCover.total} hint="Open the book, then Edit details to paste a cover link.">
            {noCover.books.map((b, i) => (
              <Row key={b.editionId} flip={`cover:${b.editionId}`} index={i} book={b} to={`/book/${b.editionId}?edit=1`} />
            ))}
          </Group>
          <Group id="pages" title="No page count" total={noPages.total} hint="Page counts drive reading pace, lengths and Year in Books. Add one in Edit details.">
            {noPages.books.map((b, i) => (
              <Row key={b.editionId} flip={`pages:${b.editionId}`} index={i} book={b} to={`/book/${b.editionId}?edit=1`} />
            ))}
          </Group>
          <Group
            id="country"
            title="Author with no country"
            total={noCountry.total}
            hint="Folio finds where authors are from on Wikidata. These authors aren’t there yet, or aren’t linked to Open Library."
          >
            {noCountry.books.map((b, i) => (
              <Row key={b.editionId} flip={`country:${b.editionId}`} index={i} book={b} to={`/author/${b.authorsWithoutCountry[0]?.id ?? ''}`} note={b.authorsWithoutCountry.map((a) => a.name).join(', ')} />
            ))}
          </Group>
          <Group id="twice" title="Here in two editions" total={twoEditions.length} hint="You own the same book in more than one edition. Keep both, or remove a copy from its page.">
            {twoEditions.map((g, n) => (
              <Fragment key={g.workTitle}>
                {g.books.map((b, i) => (
                  <Row key={b.editionId} flip={`twice:${b.editionId}`} index={n + i} book={b} to={`/book/${b.editionId}`} note={i === 0 ? `${g.books.length} editions of ${g.workTitle}` : null} />
                ))}
              </Fragment>
            ))}
          </Group>
        </div>
      )}
    </main>
  )
}

/**
 * Shows the latest gaps as they change (coming back after fixing one): rows that went
 * fade out first, then the rest glide up into their places.
 */
function useGlide(data: TidyResponse | undefined) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(data)
  const play = useRef<(() => void) | null>(null)
  // The first list (after loading) simply arrives.
  if (!shown && data) setShown(data)
  useEffect(() => {
    if (data === shown) return
    if (!shown || !data) return
    const swap = () => {
      play.current = flipSnapshot(ref.current)
      setShown(data)
    }
    const next = new Set(keysOf(data))
    const gone = new Set(keysOf(shown).filter((k) => !next.has(k)))
    const leaving = gone.size && ref.current && !reducedMotion() ? [...ref.current.querySelectorAll<HTMLElement>('[data-flip]')].filter((el) => gone.has(el.dataset.flip!)) : []
    if (!leaving.length) return swap()
    const anims = leaving.map((el) => {
      el.style.pointerEvents = 'none'
      return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: DUR.short, easing: EASE.exit, fill: 'forwards' })
    })
    const t = setTimeout(swap, DUR.short)
    return () => {
      clearTimeout(t)
      anims.forEach((a) => a.cancel())
      leaving.forEach((el) => (el.style.pointerEvents = ''))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])
  useLayoutEffect(() => {
    play.current?.()
    play.current = null
  }, [shown])
  return { ref, shown: shown ?? data }
}

/** A count that counts up on first show, then down (or up) to each new value. */
function Count({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const was = useRef(0)
  useLayoutEffect(() => {
    if (!ref.current) return
    ref.current.textContent = was.current.toLocaleString()
    const stop = countTo(ref.current, was.current, value)
    was.current = value
    return stop
  }, [value])
  return <span ref={ref}>{value.toLocaleString()}</span>
}

function Group({ id, title, total, hint, children }: { id: string; title: string; total: number; hint: string; children: ReactNode }) {
  if (!total) return null
  return (
    <section className="mt-6">
      <div data-flip={`head:${id}`}>
        <h2 className="eyebrow mx-5">
          {title} · <Count value={total} />
        </h2>
        <p className="mx-5 mt-1 mb-2.5 text-[13px] text-ink-muted">{hint}</p>
      </div>
      <ul className="stagger mx-3 rounded-[20px] bg-surface [&>li+li]:border-t [&>li+li]:border-line">{children}</ul>
    </section>
  )
}

function Row({ book, to, note, flip, index }: { book: TidyBook; to: string; note?: string | null; flip: string; index: number }) {
  return (
    <li data-flip={flip} style={{ ['--i' as string]: index }}>
      <Link to={to} className="tap flex items-center gap-3 px-3 py-2.5">
        <span className="w-9 shrink-0">
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
          <span className="block truncate text-[13px] text-ink-muted">{note ?? book.authors ?? 'Unknown author'}</span>
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
      </Link>
    </li>
  )
}
