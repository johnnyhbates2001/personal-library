import type { ShelfChoice } from '../../shared/api'
import { useShelves } from '../api/queries'
import { CheckIcon } from './icons'
import { Sheet } from './ui'

/**
 * Choose a shelf: rooms, then each bookcase's shelves numbered from the top, with
 * how many books are on each. The current one is ticked.
 */
export function ShelfPicker({
  open,
  title = 'Which shelf?',
  current,
  exclude,
  onPick,
  onClose,
}: {
  open: boolean
  title?: string
  current?: string | null
  /** A shelf not to offer (the one a book is moving from). */
  exclude?: string
  onPick: (shelf: ShelfChoice) => void
  onClose: () => void
}) {
  const shelves = useShelves()
  const rooms = shelves.data?.rooms ?? []
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {shelves.isPending ? (
        // Shimmering placeholders shaped like a bookcase's list of shelves.
        <div className="space-y-5 pt-1 pb-3" aria-busy="true" aria-label="Loading shelves">
          {[0, 1].map((i) => (
            <div key={i}>
              <div className="skeleton mb-2 h-3 w-2/5 rounded" />
              <div className="skeleton h-[144px] rounded-2xl" />
            </div>
          ))}
        </div>
      ) : rooms.every((r) => r.bookcases.every((b) => b.shelves.length === 0)) ? (
        <p className="pt-1 pb-4 text-[15px] text-ink-muted">You haven’t built any shelves yet. Add rooms and bookcases from You › Bookshelves.</p>
      ) : (
        <div className="stagger space-y-5 pt-1 pb-3">
          {rooms
            .flatMap((room) => room.bookcases.filter((b) => b.shelves.length > 0).map((bookcase) => ({ room, bookcase })))
            .map(({ room, bookcase }, n) => (
              <section key={bookcase.id} style={{ ['--i' as string]: n }}>
                <h3 className="eyebrow mb-1.5">
                  {room.name} · {bookcase.name}
                </h3>
                <ul className="overflow-hidden rounded-2xl bg-raised">
                  {bookcase.shelves
                    .filter((s) => s.id !== exclude)
                    .map((shelf, i) => (
                      <li key={shelf.id} className={i ? 'border-t border-line' : ''}>
                        <button
                          type="button"
                          onClick={() => onPick({ id: shelf.id, label: shelf.label, count: shelf.books.length })}
                          className="tap flex min-h-12 w-full items-center gap-3 px-4 text-left text-[16px]"
                        >
                          <span className="flex-1">Shelf {shelf.number}</span>
                          <span className="text-[13px] text-ink-muted">
                            {shelf.books.length} {shelf.books.length === 1 ? 'book' : 'books'}
                          </span>
                          {current === shelf.id && <CheckIcon className="size-4.5 text-accent" />}
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </Sheet>
  )
}
