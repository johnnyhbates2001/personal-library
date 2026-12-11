import { memo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LibraryBook } from '../../shared/api'
import { useMe } from '../auth/AuthProvider'
import { CLOTH, hash } from '../lib/cloth'
import { layoutSpine, spineHeight, spineWidth, surname } from '../lib/spine'
import { useSpineColour } from '../lib/useSpineColour'
import { OwnerDot } from './BookGrid'

/** Every row is this tall: spines stand on a plank near the bottom of each. */
const ROW = 216
/** The plank, then the soft shadow it casts beneath. */
const PLANK = 10
const SHADOW = 12
/** Where the title starts, below the head band. */
const HEAD = 14
/** Owner dots sit this far above the plank, on one line across the shelf. */
const FOOT = 8
/** Only the first spines rise in turn; later pages arrive at once. */
const STAGGER = 40

/** A ribbon bookmark: the book you're reading. */
const RIBBON = 'polygon(0 0,100% 0,100% 100%,50% 72%,0 100%)'

export interface ShelfGroup {
  label: string | null
  /** Shown at the right of the label, e.g. a link to arrange the shelf. */
  aside?: ReactNode
  /** One spine per book; a shelved copy (with copyId) may share its edition with another. */
  books: (LibraryBook & { copyId?: string })[]
}

/**
 * The library as a bookshelf in a lamplit room: spines side by side, as thick as
 * their page count, in their cover's colour (or bookcloth), with the title from the
 * top and the author's surname at the foot, standing on dark wooden planks. Rows wrap
 * like a bookcase, under a small label for each group when there are groups.
 */
export function Shelf({ groups, showOwners, showKey = true }: { groups: ShelfGroup[]; showOwners: boolean; showKey?: boolean }) {
  // Where each group starts in the shelf as a whole, so the rise is staggered across groups.
  const starts = groups.map((_, g) => groups.slice(0, g).reduce((n, x) => n + x.books.length, 0))
  return (
    <div className="px-4">
      {groups.map((group, g) => (
        <section key={`${group.label ?? ''}-${g}`} className={g ? 'pt-6' : 'pt-2'} aria-label={group.label ?? undefined}>
          {(group.label || group.aside) && (
            <div className="mb-1 flex min-h-6 items-center justify-between gap-3 px-1">
              <p className="eyebrow min-w-0 truncate">{group.label}</p>
              {group.aside}
            </div>
          )}
          <ul
            className="flex flex-wrap items-end px-1"
            style={{
              // One plank per row, with a lit top edge and a shadow beneath.
              backgroundImage: `linear-gradient(to bottom, transparent ${ROW - PLANK - SHADOW}px, color-mix(in srgb, var(--plank) 70%, white) ${ROW - PLANK - SHADOW}px, var(--plank) ${ROW - PLANK - SHADOW + 1}px, var(--plank) ${ROW - SHADOW}px, rgb(0 0 0 / 0.4) ${ROW - SHADOW}px, transparent ${ROW}px)`,
              backgroundSize: `100% ${ROW}px`,
              // An empty shelf is still a plank.
              minHeight: ROW,
            }}
          >
            {group.books.map((book, i) => (
              <Spine key={book.copyId ?? book.editionId} book={book} showOwners={showOwners} delay={starts[g]! + i < STAGGER ? (starts[g]! + i) * 28 : 0} />
            ))}
          </ul>
        </section>
      ))}
      {showKey && <ShelfKey />}
    </div>
  )
}

/** What the marks on the spines mean. */
function ShelfKey() {
  return (
    <p className="mt-5 flex flex-wrap gap-x-4 gap-y-2 px-1 text-[12px] text-ink-muted">
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-[7px] bg-accent" style={{ clipPath: RIBBON }} aria-hidden="true" />
        You’re reading
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-[5px] w-3 border-y border-brass" aria-hidden="true" />
        Special copy
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-2 rounded-[1px] border border-dashed border-ink-faint" aria-hidden="true" />
        Lent out
      </span>
    </p>
  )
}

const Spine = memo(function Spine({ book, showOwners, delay }: { book: LibraryBook; showOwners: boolean; delay: number }) {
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
  const special = book.copies.some((c) => c.special)
  // A special copy's gilt bands sit at the head, so its title starts below them.
  const head = special ? HEAD + 14 : HEAD
  const { titleRoom, size, nameRoom } = layoutSpine(book.title, name, height - head - nameBottom - 6, width)

  const myStatus = book.readers.find((r) => r.userId === me.id)?.status ?? 'unread'
  const lentTo = book.copies.find((c) => c.lentTo)?.lentTo ?? null
  const lentAll = book.copies.every((c) => c.lentTo)
  const label = [
    book.title,
    book.authors && `by ${book.authors}`,
    myStatus !== 'unread' && ({ read: 'read', reading: 'you’re reading', paused: 'paused', did_not_finish: 'not finished' } as const)[myStatus],
    special && 'special copy',
    lentTo && `lent to ${lentTo}`,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <li className="flex shrink-0 items-end px-px" style={{ height: ROW, paddingBottom: PLANK + SHADOW }}>
      <Link
        to={`/book/${book.editionId}`}
        aria-label={label}
        className="anim-spine relative block overflow-hidden rounded-[2px_2px_1px_1px] transition-[transform,filter,background-color] duration-[350ms] ease-[var(--ease-out-soft)] hover:-translate-y-2.5 hover:brightness-110 active:-translate-y-2.5"
        style={{
          width,
          height,
          animationDelay: `${delay}ms`,
          ...(lentAll
            ? { border: '1px dashed var(--ink-faint)', opacity: 0.55, color: 'var(--ink-muted)' }
            : {
                backgroundColor: cloth,
                color: foil,
                boxShadow: 'inset 2px 0 0 rgb(255 255 255 / 0.10), inset -3px 0 0 rgb(0 0 0 / 0.22)',
              }),
        }}
      >
        {special && <span className="absolute inset-x-[3px] top-[18px] h-[5px] border-y border-brass" aria-hidden="true" />}
        <span
          className="font-display absolute left-1/2 -translate-x-1/2 overflow-hidden leading-none text-ellipsis whitespace-nowrap"
          style={{ top: head, writingMode: 'vertical-rl', fontSize: size, maxHeight: titleRoom }}
        >
          {book.title}
        </span>
        {nameRoom > 0 && (
          <span
            className="absolute left-1/2 -translate-x-1/2 overflow-hidden text-[8px] leading-none tracking-[0.14em] text-ellipsis whitespace-nowrap uppercase opacity-75"
            style={{ bottom: nameBottom, writingMode: 'vertical-rl', maxHeight: nameRoom }}
            aria-hidden="true"
          >
            {name}
          </span>
        )}
        {myStatus === 'reading' && (
          <span className="absolute -top-px left-1/2 -ml-1 h-[18px] w-2 bg-accent" style={{ clipPath: RIBBON }} aria-hidden="true" />
        )}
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
