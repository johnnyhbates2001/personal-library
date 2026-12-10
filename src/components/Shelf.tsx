import { memo } from 'react'
import { Link } from 'react-router-dom'
import type { LibraryBook } from '../../shared/api'
import { useMe } from '../auth/AuthProvider'
import { CLOTH, hash } from '../lib/cloth'
import { layoutSpine, spineHeight, spineWidth, surname } from '../lib/spine'
import { useSpineColour } from '../lib/useSpineColour'
import { OwnerDot } from './BookGrid'

/** Every row is this tall: spines stand on a plank at the bottom of each. */
const ROW = 236
const PLANK = 16
/** Where the title starts, below the head band. */
const HEAD = 14
/** Owner dots sit this far above the plank, on one line across the shelf. */
const FOOT = 8

/**
 * The library as a real bookshelf: spines side by side, as thick as their page
 * count, in their cover's colour (or bookcloth), with the title from the top and the
 * author's surname at the foot, standing on wooden planks. Rows wrap like a bookcase.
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
  const [clothFallback, foilFallback] = CLOTH[h % CLOTH.length]!
  const fromCover = useSpineColour(book.coverUrl)
  const cloth = fromCover?.cloth ?? clothFallback
  const foil = fromCover?.foil ?? foilFallback

  const width = spineWidth(book.pageCount)
  const height = spineHeight(h)
  const dots = showOwners && width >= 22 ? book.copies.length : 0
  // Room at the foot: the owner dots (18px, overlapping by 6), then the surname.
  const dotsHeight = dots ? 18 + (dots - 1) * 12 : 0
  const nameBottom = FOOT + dotsHeight + (dots ? 6 : 0)
  const name = width >= 26 ? surname(book.authors) : null
  const { titleRoom, size, nameRoom } = layoutSpine(book.title, name, height - HEAD - nameBottom - 6, width)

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
        className={`tap relative block overflow-hidden rounded-[3px] shadow-cover transition-[transform,background-color] duration-500 active:-translate-y-1 ${lentAll ? 'opacity-35' : ''}`}
        style={{ width, height, backgroundColor: cloth, color: foil }}
      >
        {/* Bands at the head and tail, and a soft curve of light across the spine. */}
        <span className="absolute inset-x-0 top-[6px] h-px opacity-40" style={{ background: foil }} />
        <span className="absolute inset-x-0 bottom-[4px] h-px opacity-40" style={{ background: foil }} />
        <span className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/25 via-white/10 to-black/30" />
        <span
          className="font-display absolute left-1/2 -translate-x-1/2 overflow-hidden leading-none font-medium text-ellipsis whitespace-nowrap"
          style={{ top: HEAD, writingMode: 'vertical-rl', fontSize: size, maxHeight: titleRoom }}
        >
          {book.title}
        </span>
        {nameRoom > 0 && (
          <span
            className="absolute left-1/2 -translate-x-1/2 overflow-hidden text-[9px] leading-none font-semibold tracking-[0.08em] text-ellipsis whitespace-nowrap uppercase opacity-85"
            style={{ bottom: nameBottom, writingMode: 'vertical-rl', maxHeight: nameRoom }}
            aria-hidden="true"
          >
            {name}
          </span>
        )}
        {myStatus === 'reading' && <span className="absolute -top-px right-[22%] h-5 w-1.5 rounded-b-sm bg-accent" aria-hidden="true" />}
        {dots > 0 && (
          <span className="absolute left-1/2 flex -translate-x-1/2 flex-col -space-y-1.5" style={{ bottom: FOOT }} aria-hidden="true">
            {book.copies.map((c) => (
              <OwnerDot key={c.id} userId={c.ownerUserId} />
            ))}
          </span>
        )}
      </Link>
    </li>
  )
})
