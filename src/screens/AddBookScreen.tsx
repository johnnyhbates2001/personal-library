import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { lookupIsbn, useSearch, type SearchBy } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookResult } from '../components/BookResult'
import { Button, EmptyState, ErrorNotice, NavBar, Segmented, Sheet } from '../components/ui'
import { CloseIcon, PencilIcon, ScanIcon, SearchIcon } from '../components/icons'
import { useResultHandler } from '../lib/useResultHandler'
import { shakeElement } from '../lib/motion'

export default function AddBookScreen() {
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const navigate = useNavigate()
  const handleResult = useResultHandler()
  const [input, setInput] = useState(params.get('q') ?? '')
  const [submitted, setSubmitted] = useState(params.get('q') ?? '')
  const [by, setBy] = useState<SearchBy>('any')
  const [lookup, setLookup] = useState<{ busy: boolean; error: string | null; result: LookupResponse | null }>({ busy: false, error: null, result: null })
  const fieldRef = useRef<HTMLLabelElement>(null)

  // Words search as you type, after a pause.
  useEffect(() => {
    const t = setTimeout(() => {
      if (input.trim().length >= 3 && !/^[\d\s-]{10,17}[xX]?$/.test(input.trim())) setSubmitted(input)
    }, 600)
    return () => clearTimeout(t)
  }, [input])

  const isbn = parseIsbn(input)
  const looksLikeIsbn = /^[\d\s-]{10,17}[xX]?$/.test(input.trim())
  const search = useSearch(looksLikeIsbn ? '' : submitted, by)

  async function submit(e: FormEvent) {
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (looksLikeIsbn) {
      if (!isbn.ok) {
        shakeElement(fieldRef.current)
        return setLookup({ busy: false, error: isbn.reason === 'not_a_book' ? 'That number isn’t a book ISBN.' : 'That doesn’t look like a valid ISBN. Check the digits.', result: null })
      }
      setLookup({ busy: true, error: null, result: null })
      try {
        setLookup({ busy: false, error: null, result: await lookupIsbn(isbn.isbn13) })
      } catch (err) {
        setLookup({ busy: false, error: errorMessage(err), result: null })
        shakeElement(fieldRef.current)
      }
      return
    }
    setSubmitted(input)
  }

  const suffix = forWishlist ? '?for=wishlist' : ''
  // A new set of results rises in afresh; the same set refetched stays put.
  const resultsKey = search.data ? `${search.data.length}:${search.data.slice(0, 3).map((w) => w.openLibraryWorkId).join(',')}` : ''

  return (
    <main className="pb-16">
      <NavBar title={forWishlist ? 'Add to wishlist' : 'Add a book'} />
      <form onSubmit={submit} className="px-5 pt-2" role="search">
        <label ref={fieldRef} className="flex h-[52px] items-center gap-2.5 rounded-2xl border border-line bg-surface pr-1.5 pl-4 transition-colors focus-within:border-accent">
          <SearchIcon className="size-[18px] shrink-0 text-accent" strokeWidth={1.8} />
          <input
            type="search"
            enterKeyHint="search"
            autoFocus
            autoCorrect="off"
            autoCapitalize="off"
            placeholder="Title, author or ISBN"
            aria-label="Title, author or ISBN"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setLookup({ busy: false, error: null, result: null })
            }}
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-faint [&::-webkit-search-cancel-button]:hidden"
          />
          {input && (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => {
                setInput('')
                setSubmitted('')
              }}
              className="tap flex size-10 shrink-0 items-center justify-center"
            >
              <span className="flex size-[18px] items-center justify-center rounded-full bg-line-strong text-paper">
                <CloseIcon className="size-3" strokeWidth={2.6} />
              </span>
            </button>
          )}
        </label>
        {looksLikeIsbn ? (
          <div className="anim-rise mt-3.5 rounded-[20px] bg-surface p-[18px]">
            <p className="text-[14px] text-ink-soft">That looks like an ISBN.</p>
            <Button type="submit" size="lg" className="mt-3 w-full" busy={lookup.busy}>
              Look up ISBN
            </Button>
          </div>
        ) : (
          input.trim().length >= 2 && (
            <Segmented<SearchBy>
              className="anim-fade mt-3"
              label="Search in"
              value={by}
              onChange={(v) => {
                setBy(v)
                if (input.trim()) setSubmitted(input)
              }}
              options={[
                { value: 'any', label: 'Anything' },
                { value: 'title', label: 'Title' },
                { value: 'author', label: 'Author' },
              ]}
            />
          )
        )}
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {lookup.error && (
        <div className="anim-fade">
          <ErrorNotice message={lookup.error} />
        </div>
      )}
      {lookup.error && (
        <div className="anim-fade -mt-2 text-center">
          <Link to={`/add/manual${suffix}${suffix ? '&' : '?'}isbn=${encodeURIComponent(input.trim())}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-accent">
            Enter the details by hand
          </Link>
        </div>
      )}

      <section className="mt-4">
        {!looksLikeIsbn && submitted.trim().length >= 2 && (
          <>
            <p className="eyebrow mx-5 mb-1.5">From Open Library</p>
            {search.isFetching && !search.data ? (
              <ResultsSkeleton />
            ) : search.isError ? (
              <ErrorNotice message={errorMessage(search.error)} onRetry={() => void search.refetch()} />
            ) : search.data && search.data.length === 0 ? (
              <EmptyState icon={<SearchIcon />} title="No books found" message="Try another spelling, or add the book by hand." />
            ) : (
              <ul key={resultsKey} className={`stagger mx-5 transition-opacity duration-[var(--dur-short)] ${search.isFetching ? 'opacity-60' : ''}`}>
                {search.data?.map((work, i) => (
                  <li key={work.openLibraryWorkId} className="border-t border-line" style={{ ['--i' as string]: i }}>
                    <button
                      type="button"
                      className="tap flex w-full items-center gap-3.5 py-3 text-left"
                      onClick={() =>
                        navigate(`/add/work/${work.openLibraryWorkId}${suffix}`, { state: { title: work.title, authors: work.authors, firstPublishYear: work.firstPublishYear, coverUrl: work.coverUrl } })
                      }
                    >
                      <div className="w-[46px] shrink-0">
                        <BookCover title={work.title} authors={work.authors} coverUrl={work.coverUrl} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display line-clamp-2 text-[17px] leading-[1.2]">{work.title}</p>
                        {work.authors && <p className="mt-0.5 truncate text-[13px] text-ink-soft">{work.authors}</p>}
                        <p className="mt-1 text-[12px] text-ink-faint">
                          {[work.firstPublishYear && `First published ${work.firstPublishYear}`, work.editionCount > 1 && `${work.editionCount} editions`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <div className="mt-[22px] flex flex-col gap-2 px-5">
        {!forWishlist && (
          <Link to="/scan" className="tap flex h-[52px] items-center gap-3 rounded-2xl bg-surface px-4 text-[15px]">
            <ScanIcon className="size-5 text-accent" strokeWidth={1.8} />
            Scan a barcode instead
          </Link>
        )}
        <Link to={`/add/manual${suffix}`} className="tap flex h-[52px] items-center gap-3 rounded-2xl bg-surface px-4 text-[15px]">
          <PencilIcon className="size-5 text-accent" strokeWidth={1.8} />
          Enter details by hand
        </Link>
      </div>

      <Sheet open={!!lookup.result} onClose={() => setLookup({ busy: false, error: null, result: null })} title="Is this your book?">
        {lookup.result && <BookResult result={lookup.result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}

/** Search results on their way: rows shaped like the ones coming. */
function ResultsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="anim-fade mx-5" role="status" aria-label="Searching" style={{ animationDelay: '120ms' }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3.5 border-t border-line py-3">
          <div className="skeleton h-[69px] w-[46px] shrink-0 rounded-[4px_8px_8px_4px]" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="skeleton h-4 rounded" style={{ width: `${70 - ((i * 13) % 30)}%` }} />
            <div className="skeleton h-3 w-2/5 rounded" />
            <div className="skeleton h-2.5 w-1/3 rounded" />
          </div>
        </div>
      ))}
    </div>
  )
}
