import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { lookupIsbn, useSearch, type SearchBy } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookResult } from '../components/BookResult'
import { Button, EmptyState, ErrorNotice, NavBar, Segmented, Sheet, Spinner } from '../components/ui'
import { ChevronRightIcon, KeyboardIcon, ScanIcon, SearchIcon } from '../components/icons'
import { useResultHandler } from '../lib/useResultHandler'

export default function AddBookScreen() {
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const navigate = useNavigate()
  const handleResult = useResultHandler()
  const [input, setInput] = useState(params.get('q') ?? '')
  const [submitted, setSubmitted] = useState(params.get('q') ?? '')
  const [by, setBy] = useState<SearchBy>('any')
  const [lookup, setLookup] = useState<{ busy: boolean; error: string | null; result: LookupResponse | null }>({ busy: false, error: null, result: null })

  const isbn = parseIsbn(input)
  const looksLikeIsbn = /^[\d\s-]{10,17}[xX]?$/.test(input.trim())
  const search = useSearch(looksLikeIsbn ? '' : submitted, by)

  async function submit(e: FormEvent) {
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (looksLikeIsbn) {
      if (!isbn.ok) return setLookup({ busy: false, error: isbn.reason === 'not_a_book' ? 'That number isn’t a book ISBN.' : 'That doesn’t look like a valid ISBN. Check the digits.', result: null })
      setLookup({ busy: true, error: null, result: null })
      try {
        setLookup({ busy: false, error: null, result: await lookupIsbn(isbn.isbn13) })
      } catch (err) {
        setLookup({ busy: false, error: errorMessage(err), result: null })
      }
      return
    }
    setSubmitted(input)
  }

  const suffix = forWishlist ? '?for=wishlist' : ''

  return (
    <main className="pb-16">
      <NavBar title={forWishlist ? 'Add to wishlist' : 'Add a book'} />
      <form onSubmit={submit} className="space-y-3 px-5 pt-2" role="search">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            enterKeyHint="search"
            autoFocus
            autoCorrect="off"
            placeholder="Title, author or ISBN"
            aria-label="Title, author or ISBN"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setLookup({ busy: false, error: null, result: null })
            }}
            className="min-h-12 w-full rounded-xl bg-surface py-3 pr-4 pl-11 text-[17px] shadow-card ring-1 ring-line outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent"
          />
        </div>
        {!looksLikeIsbn && (
          <Segmented<SearchBy>
            label="Search by"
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
        )}
        <Button type="submit" className="w-full" size="lg" busy={lookup.busy} disabled={input.trim().length < 2}>
          {looksLikeIsbn ? 'Look up ISBN' : 'Search'}
        </Button>
      </form>

      {lookup.error && <ErrorNotice message={lookup.error} />}
      {lookup.error && (
        <div className="-mt-2 text-center">
          <Link to={`/add/manual${suffix}${suffix ? '&' : '?'}isbn=${encodeURIComponent(input.trim())}`} className="inline-flex min-h-11 items-center text-[15px] font-semibold text-accent">
            Enter the details by hand
          </Link>
        </div>
      )}

      <section className="mt-6">
        {!looksLikeIsbn && submitted.trim().length >= 2 && (
          <>
            {search.isFetching && !search.data ? (
              <div className="flex justify-center py-10 text-ink-faint">
                <Spinner />
              </div>
            ) : search.isError ? (
              <ErrorNotice message={errorMessage(search.error)} onRetry={() => void search.refetch()} />
            ) : search.data && search.data.length === 0 ? (
              <EmptyState icon={<SearchIcon />} title="No books found" message="Try another spelling, or add the book by hand." />
            ) : (
              <ul className={`divide-y divide-line px-5 transition-opacity ${search.isFetching ? 'opacity-60' : ''}`}>
                {search.data?.map((work) => (
                  <li key={work.openLibraryWorkId}>
                    <button
                      type="button"
                      className="tap flex w-full items-center gap-3.5 py-3 text-left"
                      onClick={() =>
                        navigate(`/add/work/${work.openLibraryWorkId}${suffix}`, { state: { title: work.title, authors: work.authors, firstPublishYear: work.firstPublishYear, coverUrl: work.coverUrl } })
                      }
                    >
                      <div className="w-[52px] shrink-0">
                        <BookCover title={work.title} authors={work.authors} coverUrl={work.coverUrl} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display line-clamp-2 text-[17px] leading-tight font-medium">{work.title}</p>
                        {work.authors && <p className="truncate text-[14px] text-ink-muted">{work.authors}</p>}
                        <p className="mt-0.5 text-[12.5px] text-ink-faint">
                          {[work.firstPublishYear && `First published ${work.firstPublishYear}`, work.editionCount > 1 && `${work.editionCount} editions`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <ChevronRightIcon className="size-5 shrink-0 text-ink-faint" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <div className="mt-8 space-y-2 px-5">
        {!forWishlist && (
          <Link to="/scan" className="tap flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-4 shadow-card">
            <ScanIcon className="text-accent" />
            <span className="flex-1 text-[16px] font-medium">Scan a barcode instead</span>
            <ChevronRightIcon className="size-5 text-ink-faint" />
          </Link>
        )}
        <Link to={`/add/manual${suffix}`} className="tap flex min-h-14 items-center gap-3 rounded-2xl bg-surface px-4 shadow-card">
          <KeyboardIcon className="text-accent" />
          <span className="flex-1 text-[16px] font-medium">Enter details by hand</span>
          <ChevronRightIcon className="size-5 text-ink-faint" />
        </Link>
      </div>

      <Sheet open={!!lookup.result} onClose={() => setLookup({ busy: false, error: null, result: null })} title="Is this your book?">
        {lookup.result && <BookResult result={lookup.result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}
