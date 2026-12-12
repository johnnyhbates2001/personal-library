import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SeriesBook } from '../../shared/api'
import { useSeries, useWishlistWork } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { Button, EmptyState, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { CheckIcon, LibraryIcon, PlusIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { STATUS_LABEL } from '../lib/format'
import { shakeElement } from '../lib/motion'

/** A whole series, in order: what you own, what you've read, and what's missing. */
export default function SeriesScreen() {
  const { editionId = '' } = useParams()
  const series = useSeries(editionId, true)

  if (series.isPending) {
    return (
      <main className="pb-16">
        <NavBar />
        <PageSpinner rows={6} />
      </main>
    )
  }
  if (series.isError) {
    return (
      <main className="pb-16">
        <NavBar />
        <ErrorNotice message={errorMessage(series.error)} onRetry={() => void series.refetch()} />
      </main>
    )
  }
  const { name, books } = series.data
  if (!books.length) {
    return (
      <main className="pb-16">
        <NavBar />
        <EmptyState icon={<LibraryIcon />} title="No series found" message="Folio doesn’t know the other books in this series yet." />
      </main>
    )
  }
  const read = books.filter((b) => b.myStatus === 'read').length
  const owned = books.filter((b) => b.owned).length
  const missing = books.filter((b) => !b.owned).length

  return (
    <main className="pb-16">
      <NavBar title={name} subtitle={`Series · ${books.length} books · you’ve read ${read} · ${owned} on your shelf${missing ? ` · ${missing} not` : ''}`} />
      <div className="anim-content">
        <div className="mx-5 mt-1 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <div className="anim-grow-x h-full rounded-full bg-accent [animation-delay:120ms]" style={{ width: `${(read / books.length) * 100}%` }} />
        </div>
        <ol className="stagger mx-3 mt-5 overflow-hidden rounded-[20px] bg-surface">
          {books.map((book, i) => (
            <SeriesRow key={book.editionId ?? book.workId ?? i} book={book} i={i} />
          ))}
        </ol>
        {missing > 0 && <p className="mx-5 mt-2.5 text-[12px] text-ink-faint">Wishlist puts a missing book on your wishlist in any edition.</p>}
      </div>
    </main>
  )
}

function SeriesRow({ book, i }: { book: SeriesBook; i: number }) {
  const toast = useToast()
  const wish = useWishlistWork()
  const row = useRef<HTMLLIElement>(null)
  // A book wished for just now says so with a pop; the list then shows it as on your wishlist.
  const [added, setAdded] = useState(false)
  const to = book.editionId ? `/book/${book.editionId}` : book.workId ? `/add/work/${book.workId}` : `/add?q=${encodeURIComponent(book.title)}`
  const mark =
    book.myStatus !== 'unread' ? STATUS_LABEL[book.myStatus] : book.owned ? 'On your shelf' : book.onMyWishlist ? 'On your wishlist' : book.editionId ? 'In your household' : 'Missing'
  return (
    <li ref={row} className={`flex items-center gap-3 py-2.5 pr-3 pl-3 ${i === 0 ? '' : 'border-t border-line'}`} style={{ ['--i' as string]: i }}>
      <span className="font-display w-7 shrink-0 text-center text-[18px] text-ink-faint">{book.position ?? '·'}</span>
      <Link to={to} className={`tap flex min-w-0 flex-1 items-center gap-3 ${book.owned || book.editionId ? '' : 'opacity-70'}`}>
        <span className="w-10 shrink-0">
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        </span>
        <span className="min-w-0">
          <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
          <span className={`flex items-center gap-1 text-[13px] ${book.myStatus === 'read' ? 'text-accent' : 'text-ink-muted'} ${added && book.onMyWishlist ? 'anim-pop origin-left' : ''}`}>
            {book.myStatus === 'read' && <CheckIcon className="size-3.5" strokeWidth={2.6} />}
            {mark}
          </span>
        </span>
      </Link>
      {!book.owned && !book.onMyWishlist && book.workId && (
        <Button
          size="sm"
          variant="secondary"
          icon={<PlusIcon />}
          busy={wish.isPending}
          onClick={() =>
            wish.mutate(book.workId!, {
              onSuccess: () => {
                setAdded(true)
                toast.show(`${book.title} is on your wishlist`)
              },
              onError: (e) => {
                shakeElement(row.current)
                toast.show(errorMessage(e), { tone: 'error' })
              },
            })
          }
        >
          Wishlist
        </Button>
      )}
    </li>
  )
}
