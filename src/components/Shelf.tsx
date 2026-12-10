import { memo } from 'react'
import { Link } from 'react-router-dom'
import type { LibraryBook } from '../../shared/api'
import { useMe } from '../auth/AuthProvider'
import { CLOTH, hash } from '../lib/cloth'
import { OwnerDot } from './BookGrid'

/** Every row is this tall: spines stand on a plank at the bottom of each. */
const ROW = 212
const PLANK = 16

/**
 * The library as a real bookshelf: spines side by side, thicker for longer books,
 * in bookcloth colours, standing on wooden planks. Rows wrap like a bookcase.
 */
export function Shelf({ books, showOwners }: { books: LibraryBook[]; showOwners: boolean }) {
  return (
    <div className="px-3">
      <ul
        className="flex flex-wrap items-end rounded-md px-2"
        style={{
          // One plank (with a darker front edge and a soft shadow beneath) per row.
          backgroundImage: `linear-gradient(to bottom, transparent ${ROW - PLANK}px, var(--color-plank) ${ROW - PLANK}px, var(--color-plank) ${ROW - 5}px, var(--color-plank-edge) ${ROW - 5}px, var(--color-plank-edge) ${ROW}px)`,
          backgroundSize: `100% ${ROW}px`,
        }}
      >
        {books.map((book) => (
          <Spine key={book.editionId} book={book} showOwners={showOwners} />
        ))}
      </ul>
    </div>
  )
}

const Spine = memo(function Spine({ book, showOwners }: { book: LibraryBook; showOwners: boolean }) {
  const { me } = useMe()
  const h = hash(book.title)
  const [cloth, foil] = CLOTH[h % CLOTH.length]
  // Thickness from the page count (unknown: middling), height varies a little per book.
  const pages = book.pageCount ?? 280
  const width = Math.round(Math.min(48, Math.max(24, 18 + pages / 28)))
  const height = 148 + (h % 5) * 8
  const myStatus = book.readers.find((r) => r.userId === me.id)?.status ?? 'unread'
  const lentTo = book.copies.find((c) => c.lentTo)?.lentTo ?? null
  const lentAll = book.copies.every((c) => c.lentTo)
  const label = [
    book.title,
    book.authors && `by ${book.authors}`,
    myStatus !== 'unread' && (myStatus === 'read' ? 'read' : 'reading'),
    lentTo && `lent to ${lentTo}`,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <li className="flex shrink-0 items-end px-px" style={{ height: ROW, paddingBottom: PLANK }}>
      <Link
        to={`/book/${book.editionId}`}
        aria-label={label}
        className={`tap relative flex flex-col items-center overflow-hidden rounded-[3px] shadow-cover transition-transform active:-translate-y-1 ${lentAll ? 'opacity-35' : ''}`}
        style={{ width, height, backgroundColor: cloth, color: foil }}
      >
        {/* Cloth bands at the head and tail, and a soft curve of light across the spine. */}
        <span className="absolute inset-x-0 top-[7%] h-px opacity-40" style={{ background: foil }} />
        <span className="absolute inset-x-0 bottom-[9%] h-px opacity-40" style={{ background: foil }} />
        <span className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/25 via-white/10 to-black/30" />
        <span
          className="font-display relative mt-[18%] overflow-hidden leading-none font-medium text-ellipsis whitespace-nowrap"
          // Room above the owner dots; long titles end in an ellipsis.
          style={{ writingMode: 'vertical-rl', fontSize: width < 30 ? 11 : 13, maxHeight: Math.round(height * (showOwners ? 0.6 : 0.7)) }}
        >
          {book.title}
        </span>
        {myStatus === 'reading' && <span className="absolute -top-px right-[22%] h-5 w-1.5 rounded-b-sm bg-accent" aria-hidden="true" />}
        {showOwners && width >= 22 && (
          <span className="absolute bottom-[12%] flex flex-col -space-y-1.5" aria-hidden="true">
            {book.copies.map((c) => (
              <OwnerDot key={c.id} userId={c.ownerUserId} />
            ))}
          </span>
        )}
      </Link>
    </li>
  )
})
