import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { EditionCandidate, LookupResponse } from '../../shared/api'
import { importOpenLibraryEdition, useWishlistWork, useWork, useWorkEditions, useWorkWithoutEdition } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookResult } from '../components/BookResult'
import { Button, EmptyState, ErrorNotice, NavBar, PageSpinner, Sheet, Spinner } from '../components/ui'
import { BookOpenIcon, CheckIcon, ChevronRightIcon, LibraryIcon, WishlistIcon } from '../components/icons'
import { editionLine, languageName } from '../lib/format'
import { useToast } from '../components/Toast'
import { useResultHandler } from '../lib/useResultHandler'

/** What the search result already told us, shown while the book's details load. */
interface WorkFallback {
  title?: string
  authors?: string | null
  firstPublishYear?: number | null
  coverUrl?: string | null
}

/** The best-matching editions first (English, with an ISBN and cover); the rest on request. */
const EDITIONS_SHOWN = 8

/**
 * A book before choosing an edition: what it is, a way to wishlist it in any
 * edition, and every edition below so you can pick the one on your shelf.
 */
export default function WorkEditionsScreen() {
  const { workId = '' } = useParams()
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const state = useLocation().state as WorkFallback | null
  const [showAll, setShowAll] = useState(false)
  const editions = useWorkEditions(workId)
  const toast = useToast()
  const handleResult = useResultHandler()
  const [opening, setOpening] = useState<string | null>(null)
  const [result, setResult] = useState<LookupResponse | null>(null)

  const open = async (candidate: EditionCandidate) => {
    setOpening(candidate.openLibraryEditionId)
    try {
      setResult(await importOpenLibraryEdition(candidate.openLibraryEditionId))
    } catch (e) {
      toast.show(errorMessage(e), { tone: 'error' })
    } finally {
      setOpening(null)
    }
  }

  return (
    <main className="pb-16">
      <NavBar />
      <WorkOverview workId={workId} fallback={state} forWishlist={forWishlist} />
      <header className="px-5 pt-8 pb-2">
        <h2 className="font-display text-[22px] font-medium">Editions</h2>
        <p className="mt-1 text-[14px] text-ink-muted">
          Got a copy? Pick the one that matches it: check the cover, publisher and year. Or{' '}
          <Link to="/scan" className="font-semibold text-accent">
            scan its barcode
          </Link>
          .
        </p>
      </header>
      {editions.isPending ? (
        <PageSpinner />
      ) : editions.isError ? (
        <ErrorNotice message={errorMessage(editions.error)} onRetry={() => void editions.refetch()} />
      ) : editions.data.length === 0 ? (
        <EmptyState icon={<BookOpenIcon />} title="No editions listed" message="You can still add your copy by hand." />
      ) : (
        <ul className="divide-y divide-line px-5">
          {(showAll ? editions.data : editions.data.slice(0, EDITIONS_SHOWN)).map((e) => {
            const line = editionLine(e)
            return (
              <li key={e.openLibraryEditionId}>
                <button type="button" disabled={!!opening} onClick={() => void open(e)} className="tap flex w-full items-center gap-3.5 py-3 text-left disabled:opacity-60">
                  <div className="w-[52px] shrink-0">
                    <BookCover title={e.title} coverUrl={e.coverUrl} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-display line-clamp-2 text-[16px] leading-tight font-medium">
                      {e.title}
                      {e.subtitle ? `: ${e.subtitle}` : ''}
                    </p>
                    {line && <p className="mt-0.5 text-[13.5px] text-ink-muted">{line}</p>}
                    <p className="mt-0.5 text-[12.5px] text-ink-faint">
                      {[e.pageCount && `${e.pageCount} pages`, languageName(e.language), e.isbn13 && `ISBN ${e.isbn13}`].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {opening === e.openLibraryEditionId ? <Spinner className="size-5 text-ink-faint" /> : <ChevronRightIcon className="size-5 shrink-0 text-ink-faint" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!showAll && (editions.data?.length ?? 0) > EDITIONS_SHOWN && (
        <div className="px-5 pt-2">
          <Button variant="secondary" className="w-full" onClick={() => setShowAll(true)}>
            Show all {editions.data!.length} editions
          </Button>
        </div>
      )}
      <p className="px-5 pt-6 text-center text-[15px] text-ink-muted">
        Can’t see yours?{' '}
        <Link to={`/add/manual${forWishlist ? '?for=wishlist' : ''}`} className="font-semibold text-accent">
          Add it by hand
        </Link>
      </p>
      <Sheet open={!!result} onClose={() => setResult(null)} title="Is this your book?">
        {result && <BookResult result={result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}

/** The book itself: cover, author, year and what it's about, with Add to wishlist. */
function WorkOverview({ workId, fallback, forWishlist }: { workId: string; fallback: WorkFallback | null; forWishlist: boolean }) {
  const work = useWork(workId)
  const wish = useWishlistWork()
  const quick = useWorkWithoutEdition()
  const toast = useToast()
  const navigate = useNavigate()
  const [more, setMore] = useState(false)
  const title = work.data?.title ?? fallback?.title
  const authors = work.data?.authors ?? fallback?.authors
  const year = work.data?.firstPublishYear ?? fallback?.firstPublishYear
  const cover = work.data?.coverUrl ?? fallback?.coverUrl ?? null
  const d = work.data

  return (
    <section className="px-5 pt-2">
      <div className="flex gap-4">
        <div className="w-[104px] shrink-0">{title ? <BookCover title={title} authors={authors ?? null} coverUrl={cover} /> : <div className="skeleton aspect-[2/3] rounded-[4px]" />}</div>
        <div className="min-w-0 flex-1 pt-1">
          {title ? <h1 className="font-display text-[26px] leading-tight font-medium">{title}</h1> : <div className="skeleton h-7 w-4/5 rounded" />}
          {authors && <p className="mt-1 text-[16px] text-ink-muted">{authors}</p>}
          {year && <p className="mt-1 text-[14px] text-ink-faint">First published {year}</p>}
        </div>
      </div>

      {work.isError && !d && <p className="mt-4 text-[14px] text-ink-faint">Couldn’t load more about this book. You can still pick an edition below.</p>}

      {d && (
        <div className="mt-5">
          {d.owned ? (
            <p className="flex items-center gap-2 rounded-xl bg-accent-tint px-4 py-3 text-[15px] font-medium">
              <LibraryIcon className="size-5 shrink-0 text-accent" />
              Your household already has this book.
            </p>
          ) : d.onMyWishlist ? (
            <Button variant="secondary" size="lg" className="w-full" icon={<CheckIcon />} onClick={() => navigate('/wishlist')}>
              On your wishlist
            </Button>
          ) : (
            <Button
              size="lg"
              variant={forWishlist ? 'primary' : 'secondary'}
              className="w-full"
              icon={<WishlistIcon />}
              busy={wish.isPending}
              onClick={() =>
                wish.mutate(workId, {
                  onSuccess: () => toast.show(`${d.title} added to your wishlist`, { action: { label: 'View', onClick: () => navigate('/wishlist') } }),
                  onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
                })
              }
            >
              Add to wishlist
            </Button>
          )}
          {!d.owned && !d.onMyWishlist && <p className="mt-2 text-center text-[13px] text-ink-faint">Any edition: choose one when you buy it.</p>}
          {!d.owned && (
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {(['own', 'read'] as const).map((action) => (
                <Button
                  key={action}
                  variant="secondary"
                  icon={action === 'own' ? <LibraryIcon /> : <CheckIcon />}
                  busy={quick.isPending && quick.variables?.action === action}
                  disabled={quick.isPending}
                  onClick={() =>
                    quick.mutate(
                      { workId, action },
                      {
                        onSuccess: (editionId) => {
                          toast.show(action === 'own' ? `${d.title} added to your library` : `${d.title} marked as read`)
                          navigate(`/book/${editionId}`)
                        },
                        onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
                      },
                    )
                  }
                >
                  {action === 'own' ? 'I have it' : 'I’ve read it'}
                </Button>
              ))}
            </div>
          )}
          {!d.owned && <p className="mt-2 text-center text-[13px] text-ink-faint">Adds a typical edition. Want the exact one? Pick it below.</p>}
        </div>
      )}

      {d?.description && (
        <div className="mt-6">
          <p className={`text-[16px] leading-relaxed whitespace-pre-line ${more ? '' : 'line-clamp-5'}`}>{d.description}</p>
          {d.description.length > 280 && (
            <button type="button" onClick={() => setMore(!more)} className="mt-1 min-h-11 text-[15px] font-semibold text-accent">
              {more ? 'Less' : 'More'}
            </button>
          )}
        </div>
      )}
      {!!d?.subjects.length && (
        <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Subjects">
          {d.subjects.slice(0, 6).map((s) => (
            <li key={s} className="rounded-full bg-sunken px-2.5 py-1 text-[13px] text-ink-muted">
              {s}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
