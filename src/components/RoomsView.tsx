import { Link } from 'react-router-dom'
import type { LibraryBook } from '../../shared/api'
import { useShelves } from '../api/queries'
import { errorMessage } from '../api/client'
import { Shelf, ShelfKey, type ShelfGroup } from './Shelf'
import { ErrorNotice } from './ui'
import { ChevronRightIcon, HouseIcon, PencilIcon } from './icons'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/**
 * The library as it stands at home: each room, its bookcases, and their shelves top to
 * bottom with the books in the order they stand. Books on no shelf follow, by the place
 * typed for them. A search or filter leaves only the matching books on the shelves.
 *
 * `books` is the library as filtered and sorted; the screen loads every page of it in
 * this view, so it is the whole match set once the last page has arrived.
 */
export function RoomsView({ books, filtered }: { books: LibraryBook[]; filtered: boolean }) {
  const shelves = useShelves()

  if (shelves.isPending) return <RoomsSkeleton />
  if (shelves.isError) return <ErrorNotice message={errorMessage(shelves.error)} onRetry={() => void shelves.refetch()} />

  const matching = new Set(books.map((b) => b.editionId))
  const shows = (b: LibraryBook) => !filtered || matching.has(b.editionId)
  const { rooms } = shelves.data

  const shelvedCopies = new Set(rooms.flatMap((r) => r.bookcases.flatMap((c) => c.shelves.flatMap((s) => s.books.map((b) => b.copyId)))))

  // Books with a copy on no shelf, gathered by the place typed for that copy.
  const byPlace = new Map<string, LibraryBook[]>()
  for (const book of books) {
    const loose = book.copies.find((c) => !shelvedCopies.has(c.id))
    if (!loose) continue
    const place = loose.location ?? ''
    byPlace.set(place, [...(byPlace.get(place) ?? []), book])
  }
  const looseGroups: ShelfGroup[] = [...byPlace.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([place, list]) => ({ label: `${place || 'No place set'} · ${plural(list.length, 'book')}`, books: list }))
  const looseCount = looseGroups.reduce((n, g) => n + g.books.length, 0)

  const roomsShown = rooms
    .map((room) => ({
      room,
      bookcases: room.bookcases
        .map((bookcase) => ({
          bookcase,
          shelves: bookcase.shelves.map((shelf) => ({ shelf, books: shelf.books.filter(shows) })).filter((s) => !filtered || s.books.length > 0),
        }))
        .filter((c) => !filtered || c.shelves.length > 0),
    }))
    .filter((r) => !filtered || r.bookcases.length > 0)

  return (
    <div className="anim-content">
      {rooms.length > 0 && !filtered && (
        <div className="flex justify-end px-5">
          <Link to="/shelves" className="tap -mb-3 flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-accent">
            <PencilIcon className="size-4" />
            Arrange rooms
          </Link>
        </div>
      )}
      {rooms.length === 0 && (
        <Link to="/shelves" className="tap mx-5 mt-2 flex items-center gap-3 rounded-[20px] bg-surface p-4">
          <HouseIcon className="size-6 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Set up your rooms</span>
            <span className="block text-[13px] text-ink-muted">Add rooms, bookcases and shelves, and see your books where they really stand.</span>
          </span>
          <ChevronRightIcon className="size-5 shrink-0 text-ink-faint" />
        </Link>
      )}

      {roomsShown.map(({ room, bookcases }, r) => (
        <section key={room.id} className="anim-rise pt-5" style={{ animationDelay: `${r * 50}ms` }} aria-label={room.name}>
          <h2 className="font-display truncate px-5 text-[24px] leading-tight">{room.name}</h2>
          {bookcases.length === 0 && <p className="px-5 pt-1 text-[14px] text-ink-muted">No bookcases yet.</p>}
          {bookcases.map(({ bookcase, shelves: rows }) => (
            <div key={bookcase.id} className="pt-3">
              <Link to={`/shelves/bookcase/${bookcase.id}`} className="flex min-h-11 items-center gap-1 px-5 text-[15px] font-semibold">
                <span className="truncate">{bookcase.name}</span>
                <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
              </Link>
              {rows.length === 0 ? (
                <p className="px-5 text-[14px] text-ink-muted">No shelves yet.</p>
              ) : (
                <Shelf
                  showKey={false}
                  groups={rows.map(({ shelf, books: list }) => ({
                    label: `Shelf ${shelf.number}${list.length ? '' : ' · empty'}`,
                    books: list,
                  }))}
                />
              )}
            </div>
          ))}
        </section>
      ))}

      {looseCount > 0 && (
        <section className="pt-8" aria-label="Not on a shelf yet">
          <div className="flex items-center justify-between gap-3 px-5">
            <h2 className="font-display truncate text-[24px] leading-tight">Not on a shelf yet</h2>
            {rooms.length > 0 && !filtered && (
              <Link to="/shelves" className="flex min-h-11 shrink-0 items-center gap-0.5 text-[14px] font-semibold text-accent">
                Shelve them
                <ChevronRightIcon className="size-4" />
              </Link>
            )}
          </div>
          <Shelf showKey={false} groups={looseGroups} />
        </section>
      )}

      <div className="px-4">
        <ShelfKey />
      </div>
    </div>
  )
}

/** While the rooms load: a room's name and two shelves of shimmering spines. */
function RoomsSkeleton() {
  return (
    <div className="anim-fade px-5 pt-5 [animation-delay:120ms]" role="status" aria-label="Loading your rooms">
      <div className="skeleton h-6 w-2/5 rounded" />
      <div className="skeleton mt-4 h-4 w-1/3 rounded" />
      {[0, 1].map((row) => (
        <div key={row} className="mt-3">
          <div className="flex h-[150px] items-end gap-[3px] px-1">
            {Array.from({ length: 11 }, (_, i) => (
              <div key={i} className="skeleton rounded-[2px]" style={{ width: 18 + ((i * 7 + row * 3) % 4) * 6, height: 110 + ((i * 13 + row * 5) % 5) * 8 }} />
            ))}
          </div>
          <div className="h-2.5 rounded-[2px] bg-plank opacity-60" />
        </div>
      ))}
    </div>
  )
}
