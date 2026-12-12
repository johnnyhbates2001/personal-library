import { memo } from 'react'
import { Link } from 'react-router-dom'
import type { LibraryBook } from '../../shared/api'
import { BookCover } from './BookCover'
import { CheckIcon, RosetteIcon } from './icons'
import { initials } from '../lib/format'
import { useMe } from '../auth/AuthProvider'

/** Responsive shelf: three covers across on any iPhone, more on wider screens. */
export function BookGrid({ children }: { children: React.ReactNode }) {
  return <ul className="grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] gap-x-3.5 gap-y-5 px-5 sm:grid-cols-[repeat(auto-fill,minmax(130px,1fr))]">{children}</ul>
}

export const BookTile = memo(function BookTile({
  book,
  showOwners,
  showSeriesNumber = false,
  note,
  delay = 0,
  rise = true,
  selected = false,
  onToggle,
}: {
  book: LibraryBook
  showOwners: boolean
  showSeriesNumber?: boolean
  /** An extra line under the author, e.g. the year when sorted by year. */
  note?: string | null
  /** Covers rise in turn on first load. */
  delay?: number
  /** Rise in at all (not when a filter brings it in: it glides instead). */
  rise?: boolean
  /** Selecting books for a bulk edit: a tap ticks the book instead of opening it. */
  selected?: boolean
  onToggle?: (editionId: string) => void
}) {
  const { me, household } = useMe()
  const myStatus = book.readers.find((r) => r.userId === me.id)?.status ?? 'unread'
  const owners = book.copies.map((c) => c.ownerUserId)
  const lentTo = book.copies.find((c) => c.lentTo)?.lentTo
  const special = book.copies.some((c) => c.special)
  const ownerLabel = owners
    .map((id) => (id === null ? 'both of you' : id === me.id ? 'you' : (household.members.find((m) => m.id === id)?.displayName ?? 'someone')))
    .join(' and ')

  return (
    <li data-flip={book.editionId} className={`${rise ? 'anim-spine' : ''} [content-visibility:auto] [contain-intrinsic-size:auto_220px]`} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
      <TileLink
        editionId={book.editionId}
        label={`${book.title}${book.authors ? ` by ${book.authors}` : ''}`}
        selected={selected}
        onToggle={onToggle}
      >
        <div className={`relative transition-transform duration-200 ${selected ? 'scale-[0.92]' : ''}`}>
          {onToggle && (
            <span
              aria-hidden="true"
              className={`absolute top-1.5 right-1.5 z-10 flex size-6 items-center justify-center rounded-full ring-2 ring-paper/80 ${selected ? 'bg-accent text-accent-ink' : 'bg-paper/70 text-transparent'}`}
            >
              <CheckIcon className="size-3.5" strokeWidth={3} />
            </span>
          )}
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
          {(myStatus === 'reading' || myStatus === 'paused') && (
            <span
              className={`absolute top-1.5 left-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${myStatus === 'reading' ? 'bg-accent text-accent-ink' : 'bg-paper/90 text-ink-soft'}`}
            >
              {myStatus === 'reading' ? 'Reading' : 'Paused'}
            </span>
          )}
          {special && (
            <span
              className={`absolute left-1.5 flex size-5 items-center justify-center rounded-full bg-brass text-paper ${myStatus === 'reading' || myStatus === 'paused' ? 'top-7' : 'top-1.5'}`}
              title="A special copy"
            >
              <RosetteIcon className="size-3.5" strokeWidth={2.2} />
            </span>
          )}
          {myStatus === 'read' && !onToggle && (
            <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent" title="Read">
              <CheckIcon className="size-3.5" strokeWidth={2.6} />
            </span>
          )}
          {lentTo && (
            <span className="absolute bottom-1.5 left-1.5 max-w-[70%] truncate rounded-full bg-paper/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink" title={`Lent to ${lentTo}`}>
              Lent
            </span>
          )}
          {showOwners && (
            <span className="absolute right-1.5 bottom-1.5 flex -space-x-1.5" title={`Owned by ${ownerLabel}`}>
              {owners.map((id) => (
                <OwnerDot key={id ?? 'ours'} userId={id} />
              ))}
            </span>
          )}
        </div>
        <p className="mt-2 truncate text-[13px] leading-snug">{book.title}</p>
        {showSeriesNumber && book.seriesNumber ? (
          <p className="truncate text-[12px] text-ink-muted">Book {book.seriesNumber}</p>
        ) : (
          book.authors && <p className="truncate text-[12px] text-ink-muted">{book.authors}</p>
        )}
        {note && <p className="truncate text-[12px] text-ink-faint tabular-nums">{note}</p>}
      </TileLink>
    </li>
  )
})

/** The book's page, or (while selecting) a toggle. */
function TileLink({ editionId, label, selected, onToggle, children }: { editionId: string; label: string; selected: boolean; onToggle?: (editionId: string) => void; children: React.ReactNode }) {
  if (onToggle) {
    return (
      <button type="button" aria-pressed={selected} aria-label={label} onClick={() => onToggle(editionId)} className="block w-full text-left">
        {children}
      </button>
    )
  }
  return (
    <Link to={`/book/${editionId}`} className="group block transition-transform duration-300 active:scale-[0.96]" aria-label={label}>
      {children}
    </Link>
  )
}

/** Small round badge showing who owns a copy: an initial, or "&" for both of you. */
export function OwnerDot({ userId, size = 'sm' }: { userId: string | null; size?: 'sm' | 'md' }) {
  const { me, household } = useMe()
  const member = household.members.find((m) => m.id === userId)
  const isMe = userId === me.id
  const cls = size === 'md' ? 'size-7 text-[13px]' : 'size-[18px] text-[10px]'
  return (
    <span
      className={`flex ${cls} items-center justify-center rounded-full font-semibold ring-2 ring-paper ${
        userId === null ? 'bg-brass text-paper' : isMe ? 'bg-accent text-accent-ink' : 'bg-mate text-mate-ink'
      }`}
    >
      {userId === null ? '&' : initials(member?.displayName ?? '?')}
    </span>
  )
}

export function GridSkeleton({ count = 9 }: { count?: number }) {
  return (
    <BookGrid>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} aria-hidden="true">
          <div className="skeleton aspect-[2/3] rounded-[4px_8px_8px_4px]" />
          <div className="skeleton mt-2 h-3.5 w-4/5 rounded" />
          <div className="skeleton mt-1.5 h-3 w-1/2 rounded" />
        </li>
      ))}
    </BookGrid>
  )
}
