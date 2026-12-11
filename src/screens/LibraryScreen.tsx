import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { MAX_RATING, NO_LOCATION, type LibraryBook, type LibrarySort, type OwnerFilter, type StatusFilter } from '../../shared/api'
import { useLibrary, useLoans, useLocations, useNewReleaseCount, useSuggestions, useTags, type LibraryFilters } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookGrid, BookTile, GridSkeleton } from '../components/BookGrid'
import { Shelf, type ShelfGroup } from '../components/Shelf'
import { BulkBar } from '../components/BulkEdit'
import { Button, Chip, EmptyState, ErrorNotice, IconButton, PageHeader, Sheet, Spinner } from '../components/ui'
import { CheckIcon, ChevronDownIcon, CloseIcon, GridIcon, PinIcon, PlusIcon, RosetteIcon, ScanIcon, SearchIcon, ShelfIcon, SparkleIcon, TagIcon } from '../components/icons'

const SORT_LABEL: Record<LibrarySort, string> = {
  added: 'Recently added',
  title: 'Title',
  author: 'Author',
  series: 'Series',
  rating: 'My rating',
  year: 'Year published',
}

/** What to show under each cover for the current sort, so the order makes sense. */
function sortNote(sort: LibrarySort, book: LibraryBook): string | null {
  if (sort === 'rating') return book.myRating ? `${'★'.repeat(book.myRating)}${'☆'.repeat(MAX_RATING - book.myRating)}` : 'Not rated'
  if (sort === 'year') return book.year === null ? 'Year unknown' : book.year < 0 ? `${-book.year} BC` : String(book.year)
  return null
}

type LibraryView = 'grid' | 'shelf'
const VIEW_KEY = 'folio-library-view'

/** Spines or covers: remembered on this phone. The shelf comes first. */
function useLibraryView(): [LibraryView, (view: LibraryView) => void] {
  const [view, setView] = useState<LibraryView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'shelf'
    } catch {
      return 'shelf'
    }
  })
  return [
    view,
    (next) => {
      setView(next)
      try {
        localStorage.setItem(VIEW_KEY, next)
      } catch {
        // Private browsing: just don't remember it.
      }
    },
  ]
}

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long' })
const MONTH_YEAR = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })

/** Recently added, shelved by when: this week, earlier this month, then month by month. */
function groupByAdded(books: LibraryBook[], now = new Date()): ShelfGroup[] {
  const weekAgo = now.getTime() - 7 * 86_400_000
  const labelFor = (at: number) => {
    const d = new Date(at)
    if (at >= weekAgo) return 'Added this week'
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return `Earlier in ${MONTH.format(d)}`
    return d.getFullYear() === now.getFullYear() ? MONTH.format(d) : MONTH_YEAR.format(d)
  }
  return groupBy(books, (b) => labelFor(b.addedAt))
}

/** Consecutive books with the same label share a shelf. */
function groupBy(books: LibraryBook[], labelOf: (book: LibraryBook) => string | null): ShelfGroup[] {
  const groups: ShelfGroup[] = []
  for (const book of books) {
    const label = labelOf(book)
    const last = groups[groups.length - 1]
    if (last && (last.label ?? '').toLowerCase() === (label ?? '').toLowerCase()) last.books.push(book)
    else groups.push({ label, books: [book] })
  }
  return groups
}

export function LibraryScreen() {
  const { others, household } = useMe()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('q') ?? '')
  const deferredSearch = useDeferredValue(search)
  const [sortOpen, setSortOpen] = useState(false)
  const [whereOpen, setWhereOpen] = useState(false)
  const [tagOpen, setTagOpen] = useState(false)
  const places = useLocations()
  const tags = useTags()
  const newReleases = useNewReleaseCount().data?.count ?? 0
  // Books a housemate suggested: they wait at the top of Discover.
  const suggested = useSuggestions().data?.received.length ?? 0
  const [view, setView] = useLibraryView()
  const loans = useLoans()
  // Selecting books for a bulk edit (null when not selecting).
  const [selected, setSelected] = useState<string[] | null>(null)
  const toggle = (editionId: string) => setSelected((s) => (s === null ? s : s.includes(editionId) ? s.filter((id) => id !== editionId) : [...s, editionId]))

  const filters: LibraryFilters = {
    q: deferredSearch,
    owner: (params.get('owner') as OwnerFilter) || 'all',
    status: (params.get('status') as StatusFilter) || 'all',
    sort: (params.get('sort') as LibrarySort) || 'added',
    location: params.get('where') || null,
    special: params.get('special') === '1',
    tag: params.get('tag') || null,
  }
  const setParam = (key: string, value: string, fallback: string) => {
    const next = new URLSearchParams(params)
    if (value === fallback) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  // Keep the search in the URL (debounced) so Back returns to the same view.
  useEffect(() => {
    const t = setTimeout(() => setParam('q', search.trim(), ''), 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const query = useLibrary(filters)
  const books = query.data?.pages.flatMap((p) => p.books) ?? []
  const total = query.data?.pages[0]?.total ?? 0
  const filtered = filters.q.trim() !== '' || filters.owner !== 'all' || filters.status !== 'all' || filters.location !== null || filters.special || filters.tag !== null

  // Load the next page as the end of the shelf scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
      },
      { rootMargin: '600px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [query])

  const count = query.isPending ? '' : total === 1 ? '1 book' : `${total.toLocaleString()} books`
  const showOwners = others.length > 0 && filters.owner === 'all'
  const groups: ShelfGroup[] =
    filters.sort === 'added' ? groupByAdded(books) : filters.sort === 'series' ? groupBy(books, (b) => b.series ?? 'Not in a series') : [{ label: null, books }]
  const eyebrow = others.length ? `${household.name} · ${household.members.map((m) => m.displayName).join(' & ')}` : household.name

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Library"
        eyebrow={eyebrow}
        actions={
          <>
            <IconButton
              raised
              label={
                suggested
                  ? `Discover books: ${suggested === 1 ? 'a book' : `${suggested} books`} suggested for you`
                  : newReleases
                    ? `Discover books: ${newReleases === 1 ? 'a new release' : `${newReleases} new releases`} by authors you like`
                    : 'Discover books'
              }
              onClick={() => navigate('/discover')}
              className="relative"
            >
              <SparkleIcon strokeWidth={1.6} />
              {(newReleases > 0 || suggested > 0) && <span className="anim-pulse absolute top-[9px] right-[9px] size-2 rounded-full bg-accent" aria-hidden="true" />}
            </IconButton>
            <IconButton raised label="Add a book" onClick={() => navigate('/add')}>
              <PlusIcon strokeWidth={1.6} />
            </IconButton>
          </>
        }
      />

      <div className="glass sticky top-[var(--safe-top)] z-20 space-y-3 px-5 pt-3 pb-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-muted" strokeWidth={1.8} />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Title, author, ISBN, place or tag"
            aria-label="Search the library"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="min-h-11 w-full rounded-[14px] border border-line bg-surface py-2.5 pr-10 pl-10 text-[15px] outline-none placeholder:text-ink-faint focus:border-accent [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute top-0 right-0 flex size-11 items-center justify-center text-ink-faint">
              <CloseIcon className="size-4.5" />
            </button>
          )}
        </div>
        <div className="scroll-x -mx-5 flex items-center gap-2 px-5">
          {others.length > 0 && (
            <>
              <Chip active={filters.owner === 'all'} onClick={() => setParam('owner', 'all', 'all')}>
                Everyone
              </Chip>
              <Chip active={filters.owner === 'mine'} onClick={() => setParam('owner', 'mine', 'all')}>
                Mine
              </Chip>
              {others.map((m) => (
                <Chip key={m.id} active={filters.owner === `member:${m.id}`} onClick={() => setParam('owner', `member:${m.id}`, 'all')}>
                  {m.displayName}’s
                </Chip>
              ))}
              <Chip active={filters.owner === 'ours'} onClick={() => setParam('owner', 'ours', 'all')}>
                Ours
              </Chip>
              <span className="mx-1 h-5 w-px shrink-0 bg-line-strong" aria-hidden="true" />
            </>
          )}
          {statusChips(others.length > 0).map(([status, label]) => (
            <Chip key={status} active={filters.status === status} onClick={() => setParam('status', filters.status === status ? 'all' : status, 'all')}>
              {label}
            </Chip>
          ))}
          {(filters.owner === 'lent' || !!loans.data?.active.length) && (
            <Chip active={filters.owner === 'lent'} onClick={() => setParam('owner', filters.owner === 'lent' ? 'all' : 'lent', 'all')}>
              Lent out{loans.data?.active.length ? ` · ${loans.data.active.length}` : ''}
            </Chip>
          )}
          <Chip active={filters.special} onClick={() => setParam('special', filters.special ? '' : '1', '')}>
            <span className="flex items-center gap-1">
              <RosetteIcon className="-ml-1 size-4" />
              Special
            </span>
          </Chip>
          {(filters.location !== null || !!places.data?.locations.length) && (
            <Chip active={filters.location !== null} onClick={() => setWhereOpen(true)}>
              <span className="flex items-center gap-1">
                <PinIcon className="-ml-1 size-4" />
                {filters.location === null ? 'Where' : filters.location === NO_LOCATION ? 'No place set' : filters.location}
              </span>
            </Chip>
          )}
          {(filters.tag !== null || !!tags.data?.tags.length) && (
            <Chip active={filters.tag !== null} onClick={() => setTagOpen(true)}>
              <span className="flex items-center gap-1">
                <TagIcon className="-ml-1 size-4" />
                {filters.tag ?? 'Tags'}
              </span>
            </Chip>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-1">
        <button type="button" onClick={() => setSortOpen(true)} className="tap flex min-h-11 min-w-0 items-center gap-1 text-[13px] text-ink-muted" aria-label={`Sorted by ${SORT_LABEL[filters.sort]}. Change sort`}>
          {count && <span className="font-semibold text-ink">{count}</span>}
          {count && <span aria-hidden="true">·</span>}
          <span className="truncate">{SORT_LABEL[filters.sort]}</span>
          <ChevronDownIcon className="size-4 shrink-0" />
        </button>
        {books.length > 0 && (
          <button
            type="button"
            onClick={() => setSelected(selected === null ? [] : null)}
            className={`tap ml-auto min-h-11 shrink-0 px-1 text-[14px] ${selected === null ? 'text-accent' : 'font-semibold text-ink'}`}
          >
            {selected === null ? 'Select' : 'Done'}
          </button>
        )}
        <div role="group" aria-label="Show books as" className={`flex shrink-0 rounded-xl bg-surface p-[3px] ${selected !== null ? 'hidden' : ''}`}>
          {(
            [
              ['grid', 'Covers', <GridIcon key="g" />],
              ['shelf', 'Shelf', <ShelfIcon key="s" />],
            ] as const
          ).map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              aria-label={label}
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={`flex h-[34px] w-10 items-center justify-center rounded-[9px] transition-colors [&_svg]:size-[18px] ${view === value ? 'bg-thumb text-ink' : 'text-ink-faint'}`}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2">
        {query.isPending ? (
          <GridSkeleton />
        ) : query.isError && books.length === 0 ? (
          <ErrorNotice message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : books.length === 0 ? (
          filtered ? (
            <EmptyState icon={<SearchIcon />} title="No matching books" message="Try a different search, or clear the filters." />
          ) : (
            <EmptyShelf />
          )
        ) : selected !== null ? (
          // Selecting: covers you tap to tick, in the library's order.
          <BookGrid>
            {books.map((book) => (
              <BookTile key={book.editionId} book={book} showOwners={showOwners} note={sortNote(filters.sort, book)} selected={selected.includes(book.editionId)} onToggle={toggle} />
            ))}
          </BookGrid>
        ) : filters.sort === 'series' && view === 'grid' ? (
          <SeriesGroups books={books} showOwners={showOwners} />
        ) : view === 'shelf' ? (
          <Shelf groups={groups} showOwners={showOwners} />
        ) : (
          <BookGrid>
            {books.map((book, i) => (
              <BookTile key={book.editionId} book={book} showOwners={showOwners} note={sortNote(filters.sort, book)} delay={i < 30 ? i * 35 : 0} />
            ))}
          </BookGrid>
        )}
        <div ref={sentinel} className="flex h-16 items-center justify-center text-ink-faint">
          {query.isFetchingNextPage && <Spinner />}
        </div>
      </div>

      {selected !== null && (
        <BulkBar
          editionIds={selected}
          loaded={books.length}
          onSelectAll={() => setSelected(books.map((b) => b.editionId))}
          onDone={() => setSelected(null)}
        />
      )}

      <Sheet open={whereOpen} onClose={() => setWhereOpen(false)} title="Where is it?">
        <ul className="pb-3">
          {[
            { value: '', label: 'Anywhere', count: null as number | null },
            ...(places.data?.locations ?? []).map((p) => ({ value: p.name, label: p.name, count: p.count as number | null })),
            ...(places.data?.unplaced ? [{ value: NO_LOCATION, label: 'No place set', count: places.data.unplaced as number | null }] : []),
          ].map((option) => (
            <li key={option.value}>
              <button
                type="button"
                className="tap flex min-h-13 w-full items-center gap-3 border-b border-line py-3 text-left text-[16px]"
                onClick={() => {
                  setParam('where', option.value, '')
                  setWhereOpen(false)
                }}
              >
                <span className={`min-w-0 flex-1 truncate ${option.value === NO_LOCATION ? 'text-ink-muted' : ''}`}>{option.label}</span>
                {option.count !== null && <span className="text-[15px] text-ink-faint tabular-nums">{option.count}</span>}
                {(filters.location ?? '').toLowerCase() === option.value.toLowerCase() && <CheckIcon className="text-accent" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      <Sheet open={tagOpen} onClose={() => setTagOpen(false)} title="Tagged">
        <ul>
          {[{ name: '', label: 'Any tag', count: null as number | null }, ...(tags.data?.tags ?? []).map((t) => ({ name: t.name, label: t.name, count: t.count as number | null }))].map((option) => (
            <li key={option.name}>
              <button
                type="button"
                className="tap flex min-h-13 w-full items-center gap-3 border-b border-line py-3 text-left text-[16px]"
                onClick={() => {
                  setParam('tag', option.name, '')
                  setTagOpen(false)
                }}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.count !== null && <span className="text-[15px] text-ink-faint tabular-nums">{option.count}</span>}
                {(filters.tag ?? '').toLowerCase() === option.name.toLowerCase() && <CheckIcon className="text-accent" />}
              </button>
            </li>
          ))}
        </ul>
        <Link to="/tags" className="flex min-h-13 items-center justify-center pb-3 text-[15px] font-semibold text-accent">
          Browse collections
        </Link>
      </Sheet>

      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        <ul className="pb-3">
          {(Object.keys(SORT_LABEL) as LibrarySort[]).map((sort) => (
            <li key={sort}>
              <button
                type="button"
                className="tap flex min-h-13 w-full items-center justify-between border-b border-line py-3 text-left text-[16px] last:border-0"
                onClick={() => {
                  setParam('sort', sort, 'added')
                  setSortOpen(false)
                }}
              >
                {SORT_LABEL[sort]}
                {filters.sort === sort && <CheckIcon className="text-accent" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </main>
  )
}

/** Sorted by series: one section per series (in order), then everything else. */
function SeriesGroups({ books, showOwners }: { books: LibraryBook[]; showOwners: boolean }) {
  const groups: { name: string | null; books: LibraryBook[] }[] = []
  for (const book of books) {
    const last = groups[groups.length - 1]
    const name = book.series
    if (last && (last.name ?? '').toLowerCase() === (name ?? '').toLowerCase()) last.books.push(book)
    else groups.push({ name, books: [book] })
  }
  return (
    <div className="space-y-7">
      {groups.map((g, i) => (
        <section key={`${g.name ?? ''}-${i}`}>
          <h2 className="mb-3 flex items-baseline gap-2 px-5">
            <span className={`font-display text-[20px] ${g.name ? '' : 'text-ink-muted'}`}>{g.name ?? 'Not in a series'}</span>
            <span className="text-[13px] text-ink-faint">{g.books.length === 1 ? '1 book' : `${g.books.length} books`}</span>
          </h2>
          <BookGrid>
            {g.books.map((book) => (
              <BookTile key={book.editionId} book={book} showOwners={showOwners} showSeriesNumber={!!g.name} />
            ))}
          </BookGrid>
        </section>
      ))}
    </div>
  )
}

/** First run: one bookend on an empty shelf, and the ways in. */
function EmptyShelf() {
  const navigate = useNavigate()
  return (
    <div className="relative isolate px-5 pb-8">
      <div className="pointer-events-none absolute top-[-60px] left-1/2 -z-10 size-[520px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,var(--glow),transparent_62%)]" aria-hidden="true" />
      <div aria-hidden="true" className="mx-5 mt-6">
        <div className="relative h-[110px]">
          <span className="anim-spine absolute bottom-0 left-6 h-24 w-[22px] rounded-[2px] bg-[#6B2E2A] shadow-[inset_2px_0_0_rgb(255_255_255/0.1),inset_-3px_0_0_rgb(0_0_0/0.25)]" />
          <span className="absolute bottom-0 left-0 h-[58px] w-[18px] rounded-t-[2px] bg-plank" />
        </div>
        <div className="h-2.5 rounded-[2px] bg-plank shadow-[0_14px_22px_-8px_rgb(0_0_0/0.6)]" />
        <div className="h-[60px]" />
        <div className="h-2.5 rounded-[2px] bg-plank opacity-60" />
      </div>
      <div className="mx-2 mt-8 text-center">
        <h2 className="font-display text-[30px] leading-[1.1] font-[350]">Your shelf is waiting</h2>
        <p className="mt-3 text-[15px] leading-[1.55] text-ink-soft">Scan the barcode on the back of a book and it lands here. One scan, one tap, next book.</p>
      </div>
      <div className="mt-8 flex flex-col gap-2">
        <Button size="lg" icon={<ScanIcon />} onClick={() => navigate('/scan')}>
          Scan a book
        </Button>
        <Button variant="secondary" size="lg" className="!font-normal" onClick={() => navigate('/add')}>
          Search or add by hand
        </Button>
        <Link to="/import" className="flex min-h-11 items-center justify-center text-[14px] text-accent">
          Bring in your Goodreads or StoryGraph history
        </Link>
      </div>
    </div>
  )
}

/** The status chips: yours, then (with a housemate) the household ones. */
function statusChips(household: boolean): [StatusFilter, string][] {
  return [
    ['unread', 'Unread'],
    ['reading', 'Reading'],
    ['read', 'Read'],
    ['paused', 'Paused'],
    ['did_not_finish', 'Didn’t finish'],
    ...(household
      ? ([
          ['unread_by_all', 'Unread by both'],
          ['read_by_others', 'Read by them, not me'],
        ] as [StatusFilter, string][])
      : []),
  ]
}
