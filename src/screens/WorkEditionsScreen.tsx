import { useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import type { EditionCandidate, LookupResponse } from '../../shared/api'
import { importOpenLibraryEdition, useWorkEditions } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookResult } from '../components/BookResult'
import { EmptyState, ErrorNotice, NavBar, PageSpinner, Sheet, Spinner } from '../components/ui'
import { BookOpenIcon, ChevronRightIcon } from '../components/icons'
import { editionLine, languageName } from '../lib/format'
import { useToast } from '../components/Toast'
import { useResultHandler } from '../lib/useResultHandler'

/** Every edition of a work, so you pick the one on your shelf (format, publisher, year). */
export default function WorkEditionsScreen() {
  const { workId = '' } = useParams()
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const state = useLocation().state as { title?: string; authors?: string | null } | null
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
      <NavBar title="Choose your edition" />
      {state?.title && (
        <header className="px-5 pt-2 pb-4">
          <h1 className="font-display text-[26px] leading-tight font-medium">{state.title}</h1>
          {state.authors && <p className="mt-1 text-[15px] text-ink-muted">{state.authors}</p>}
          <p className="mt-2 text-[14px] text-ink-faint">Pick the one that matches your copy: check the cover, publisher and year.</p>
        </header>
      )}
      {editions.isPending ? (
        <PageSpinner />
      ) : editions.isError ? (
        <ErrorNotice message={errorMessage(editions.error)} onRetry={() => void editions.refetch()} />
      ) : editions.data.length === 0 ? (
        <EmptyState icon={<BookOpenIcon />} title="No editions listed" message="You can still add your copy by hand." />
      ) : (
        <ul className="divide-y divide-line px-5">
          {editions.data.map((e) => {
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
