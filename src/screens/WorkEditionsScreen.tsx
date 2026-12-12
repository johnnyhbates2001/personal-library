import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { EditionCandidate, LookupResponse } from '../../shared/api'
import { importOpenLibraryEdition, useWishlistWork, useWork, useWorkEditions, useWorkWithoutEdition } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookResult } from '../components/BookResult'
import { Button, EmptyState, ErrorNotice, NavBar, PageSpinner, Sheet, Spinner } from '../components/ui'
import { BookOpenIcon, CheckIcon } from '../components/icons'
import { editionLine, languageName } from '../lib/format'
import { useToast } from '../components/Toast'
import { useResultHandler } from '../lib/useResultHandler'
import { flyToTab, popElement, shakeElement } from '../lib/motion'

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
  // Cached: WorkOverview asks for the same work.
  const work = useWork(workId)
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
      <NavBar compactTitle={work.data?.title ?? state?.title ?? undefined} />
      <WorkOverview workId={workId} fallback={state} />
      <header className="px-5 pt-[30px] pb-3">
        <h2 className="font-display text-[21px]">Editions</h2>
        <p className="mt-1.5 text-[13px] leading-normal text-ink-muted">
          Got a copy? Pick the one that matches it: check the cover, publisher and year. Or{' '}
          <Link to="/scan" className="text-accent">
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
        <ul className="stagger mx-5 divide-y divide-line border-y border-line">
          {(showAll ? editions.data : editions.data.slice(0, EDITIONS_SHOWN)).map((e, i) => {
            const line = editionLine(e)
            // "Show all": the newly shown ones rise in turn after the first few, which stay put.
            return (
              <li key={e.openLibraryEditionId} style={{ ['--i' as string]: i < EDITIONS_SHOWN ? i : i - EDITIONS_SHOWN }}>
                <button type="button" disabled={!!opening} onClick={() => void open(e)} className="tap flex w-full items-center gap-3 py-3 text-left disabled:opacity-60">
                  <div className="w-10 shrink-0">
                    <BookCover title={e.title} coverUrl={e.coverUrl} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[15px] leading-snug">{line || `${e.title}${e.subtitle ? `: ${e.subtitle}` : ''}`}</p>
                    <p className="mt-0.5 text-[12px] text-ink-faint">
                      {[e.pageCount && `${e.pageCount} pages`, languageName(e.language), e.isbn13].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {opening === e.openLibraryEditionId && (
                    <span className="anim-fade inline-flex">
                      <Spinner className="size-5 text-ink-faint" />
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!showAll && (editions.data?.length ?? 0) > EDITIONS_SHOWN && (
        <div className="anim-fade px-5 pt-3">
          <Button variant="secondary" size="md" className="w-full" onClick={() => setShowAll(true)}>
            Show all {editions.data!.length} editions
          </Button>
        </div>
      )}
      <p className="px-5 pt-3.5 text-[13px] text-ink-muted">
        Can’t see yours?{' '}
        <Link to={`/add/manual${forWishlist ? '?for=wishlist' : ''}`} className="text-accent">
          Add it by hand.
        </Link>
      </p>
      <Sheet open={!!result} onClose={() => setResult(null)} label="Is this your book?">
        {result && <BookResult result={result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}

/** The book itself: cover, author, year and what it's about, with Add to wishlist. */
function WorkOverview({ workId, fallback }: { workId: string; fallback: WorkFallback | null }) {
  const work = useWork(workId)
  const wish = useWishlistWork()
  const quick = useWorkWithoutEdition()
  const toast = useToast()
  const navigate = useNavigate()
  const [more, setMore] = useState(false)
  const coverRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  // Just added: the "On your wishlist" button that replaces Add pops in, rather than on every visit.
  const [justWished, setJustWished] = useState(false)
  const coverEl = () => coverRef.current?.querySelector('[data-cover]')
  const failed = (e: unknown) => {
    toast.show(errorMessage(e), { tone: 'error' })
    shakeElement(cardRef.current)
  }
  const title = work.data?.title ?? fallback?.title
  const authors = work.data?.authors ?? fallback?.authors
  const year = work.data?.firstPublishYear ?? fallback?.firstPublishYear
  const cover = work.data?.coverUrl ?? fallback?.coverUrl ?? null
  const d = work.data

  return (
    <section>
      <div className="flex items-end gap-[18px] px-5 pt-1">
        <div ref={coverRef} className="w-[118px] shrink-0 drop-shadow-[0_30px_22px_rgb(0_0_0/0.45)]">
          {title ? <BookCover title={title} authors={authors ?? null} coverUrl={cover} /> : <div className="skeleton aspect-[2/3] rounded-[4px]" />}
        </div>
        <div className="min-w-0 flex-1">
          {d && <p className="anim-fade eyebrow">{d.owned ? 'In your household' : 'Not in your household'}</p>}
          {title ? <h1 className="font-display mt-1.5 text-[30px] leading-[1.05] font-[350]">{title}</h1> : <div className="skeleton mt-1.5 h-7 w-4/5 rounded" />}
          {authors && <p className="mt-1.5 text-[15px] text-ink-soft">{authors}</p>}
          {year && <p className="mt-0.5 text-[13px] text-ink-faint">First published {year}</p>}
        </div>
      </div>

      {work.isError && !d && <p className="mx-5 mt-4 text-[14px] text-ink-faint">Couldn’t load more about this book. You can still pick an edition below.</p>}

      {d && (
        <div ref={cardRef} className="anim-content mx-5 mt-[22px] rounded-[20px] bg-surface p-4">
          {d.owned ? (
            <div>
              <p className="font-display text-[18px] leading-snug">Your household already has this book.</p>
              <p className="mt-1 text-[13px] text-ink-muted">Pick an edition below if you have another copy.</p>
            </div>
          ) : d.onMyWishlist ? (
            <button
              type="button"
              aria-pressed="true"
              onClick={() => navigate('/wishlist')}
              className={`tap flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-accent text-[16px] font-semibold text-accent transition-all duration-300 ${justWished ? 'anim-pop' : ''}`}
            >
              <CheckIcon className="size-5" />
              On your wishlist
            </button>
          ) : (
            <Button
              size="lg"
              className="!min-h-[52px] w-full !rounded-2xl"
              busy={wish.isPending}
              onClick={() =>
                wish.mutate(workId, {
                  onSuccess: () => {
                    setJustWished(true)
                    flyToTab(coverEl(), 'wishlist')
                    toast.show(`${d.title} added to your wishlist`, { action: { label: 'View', onClick: () => navigate('/wishlist') } })
                  },
                  onError: failed,
                })
              }
            >
              Add to wishlist
            </Button>
          )}
          {!d.owned && !d.onMyWishlist && <p className="mx-0.5 mt-2 text-[12px] text-ink-faint">Any edition: choose one when you buy it.</p>}
          {!d.owned && (
            <div className="mt-3.5 flex gap-2">
              {(['own', 'read'] as const).map((action) => (
                <Button
                  key={action}
                  variant="secondary"
                  size="md"
                  className="!min-h-12 flex-1"
                  busy={quick.isPending && quick.variables?.action === action}
                  disabled={quick.isPending}
                  onClick={(ev) => {
                    const button = ev.currentTarget
                    quick.mutate(
                      { workId, action },
                      {
                        onSuccess: (editionId) => {
                          popElement(button)
                          if (action === 'own') flyToTab(coverEl(), 'library')
                          toast.show(action === 'own' ? `${d.title} added to your library` : `${d.title} marked as read`)
                          navigate(`/book/${editionId}`)
                        },
                        onError: failed,
                      },
                    )
                  }}
                >
                  {action === 'own' ? 'I have it' : 'I’ve read it'}
                </Button>
              ))}
            </div>
          )}
          {!d.owned && <p className="mx-0.5 mt-2 text-[12px] text-ink-faint">Adds a typical edition. Want the exact one? Pick it below.</p>}
        </div>
      )}

      {(d?.description || !!d?.subjects.length) && (
        <div className="anim-content mx-5 mt-6" aria-label="About this book" role="group">
          {d?.description && (
            <>
              <p className={`font-display text-[16px] leading-[1.55] whitespace-pre-line text-ink-soft ${more ? '' : 'line-clamp-3'}`}>{d.description}</p>
              {d.description.length > 160 && (
                <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="tap mt-1.5 min-h-11 text-[14px] text-accent">
                  {more ? 'Show less' : 'Read more'}
                </button>
              )}
            </>
          )}
          {!!d?.subjects.length && (
            <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Subjects">
              {d.subjects.slice(0, 6).map((s) => (
                <li key={s} className="flex h-[30px] items-center rounded-full bg-raised px-3 text-[12px] text-ink-soft">
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
