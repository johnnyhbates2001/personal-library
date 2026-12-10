import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { MAX_RATING, NO_LOCATION, type LibraryBook, type LibrarySort, type OwnerFilter, type StatusFilter } from '../../shared/api'
import { useLibrary, useLoans, useLocations, useNewReleaseCount, useTags, type LibraryFilters } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookGrid, BookTile, GridSkeleton } from '../components/BookGrid'
import { Shelf } from '../components/Shelf'
import { Button, Chip, EmptyState, ErrorNotice, IconButton, PageHeader, Sheet, Spinner } from '../components/ui'
import { CheckIcon, CloseIcon, GridIcon, LibraryIcon, PinIcon, PlusIcon, RosetteIcon, ScanIcon, SearchIcon, ShelfIcon, SortIcon, SparkleIcon, TagIcon } from '../components/icons'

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

/** Covers or spines: remembered on this phone. */
function useLibraryView(): [LibraryView, (view: LibraryView) => void] {
  const [view, setView] = useState<LibraryView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'shelf' ? 'shelf' : 'grid'
    } catch {
      return 'grid'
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

export function LibraryScreen() {
  const { others } = useMe()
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
  const [view, setView] = useLibraryView()
  const loans = useLoans()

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

  const subtitle = query.isPending ? ' ' : total === 1 ? '1 book' : `${total.toLocaleString()} books`

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Library"
        subtitle={subtitle}
        actions={
          <>
            <IconButton
              label={view === 'shelf' ? 'Show covers' : 'Show as a bookshelf'}
              onClick={() => setView(view === 'shelf' ? 'grid' : 'shelf')}
              className="text-accent"
            >
              {view === 'shelf' ? <GridIcon /> : <ShelfIcon />}
            </IconButton>
            <IconButton
              label={newReleases ? `Discover books: ${newReleases === 1 ? 'a new release' : `${newReleases} new releases`} by authors you like` : 'Discover books'}
              onClick={() => navigate('/discover')}
              className="relative text-accent"
            >
              <SparkleIcon />
              {newReleases > 0 && <span className="absolute top-2 right-2 size-2.5 rounded-full bg-brass ring-2 ring-paper" aria-hidden="true" />}
            </IconButton>
            <IconButton label="Add a book" onClick={() => navigate('/add')} className="text-accent">
              <PlusIcon />
            </IconButton>
          </>
        }
      />

      <div className="glass sticky top-[var(--safe-top)] z-20 space-y-3 px-5 pt-2 pb-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search titles, authors, ISBNs"
            aria-label="Search your library"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="min-h-11 w-full rounded-xl bg-sunken py-2.5 pr-10 pl-10 text-[16px] outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent [&::-webkit-search-cancel-button]:hidden"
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
              <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
            </>
          )}
          {(['unread', 'reading', 'read'] as const).map((status) => (
            <Chip key={status} active={filters.status === status} onClick={() => setParam('status', filters.status === status ? 'all' : status, 'all')}>
              {status === 'unread' ? 'Unread' : status === 'reading' ? 'Reading' : 'Read'}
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
          <button type="button" onClick={() => setSortOpen(true)} className="tap ml-auto flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-accent">
            <SortIcon className="size-4.5" />
            {SORT_LABEL[filters.sort]}
          </button>
        </div>
      </div>

      <div className="pt-3">
        {query.isPending ? (
          <GridSkeleton />
        ) : query.isError && books.length === 0 ? (
          <ErrorNotice message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : books.length === 0 ? (
          filtered ? (
            <EmptyState icon={<SearchIcon />} title="No matching books" message="Try a different search, or clear the filters." />
          ) : (
            <EmptyState
              icon={<LibraryIcon />}
              title="Your library starts here"
              message="Scan your first book to begin."
              action={
                <div className="flex flex-col items-center gap-3">
                  <Button size="lg" icon={<ScanIcon />} onClick={() => navigate('/scan')}>
                    Scan a book
                  </Button>
                  <Link to="/add" className="min-h-11 content-center text-[15px] font-semibold text-accent">
                    Search or add by hand
                  </Link>
                </div>
              }
            />
          )
        ) : filters.sort === 'series' && view === 'grid' ? (
          <SeriesGroups books={books} showOwners={others.length > 0 && filters.owner === 'all'} />
        ) : view === 'shelf' ? (
          <Shelf books={books} showOwners={others.length > 0 && filters.owner === 'all'} />
        ) : (
          <BookGrid>
            {books.map((book) => (
              <BookTile key={book.editionId} book={book} showOwners={others.length > 0 && filters.owner === 'all'} note={sortNote(filters.sort, book)} />
            ))}
          </BookGrid>
        )}
        <div ref={sentinel} className="flex h-16 items-center justify-center text-ink-faint">
          {query.isFetchingNextPage && <Spinner />}
        </div>
      </div>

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
                className="tap flex min-h-13 w-full items-center gap-3 border-b border-line py-3 text-left text-[17px]"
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
                className="tap flex min-h-13 w-full items-center gap-3 border-b border-line py-3 text-left text-[17px]"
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
                className="tap flex min-h-13 w-full items-center justify-between border-b border-line py-3 text-left text-[17px] last:border-0"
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
            <span className={`font-display text-[20px] font-medium ${g.name ? '' : 'text-ink-muted'}`}>{g.name ?? 'Not in a series'}</span>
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
