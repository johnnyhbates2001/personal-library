import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SHELF_NAME_MAX, type Bookcase, type Room, type ShelfRow, type ShelvedBook } from '../../shared/api'
import { useEditShelves, useLibrary, useSetShelfBooks, useShelveCopy, useShelves, type ShelfChange } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Shelf } from '../components/Shelf'
import { ShelfPicker } from '../components/ShelfPicker'
import { Button, ConfirmSheet, EmptyState, ErrorNotice, IconButton, NavBar, PageSpinner, Sheet, TextField } from '../components/ui'
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, MinusIcon, MoreIcon, PencilIcon, PlusIcon, ScanIcon, SearchIcon, ShelfIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { CLOTH, hash } from '../lib/cloth'
import { spineWidth } from '../lib/spine'
import { DUR, EASE, flipSnapshot, popElement, reducedMotion } from '../lib/motion'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const countBooks = (shelves: ShelfRow[]) => shelves.reduce((n, s) => n + s.books.length, 0)

/** Shared handling for the room and bookcase edits: a toast if one fails. */
function useShelfEdit() {
  const edit = useEditShelves()
  const toast = useToast()
  const run = (change: ShelfChange, onSuccess?: (id: string | null) => void) =>
    edit.mutate(change, { onSuccess, onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
  return { run, busy: edit.isPending }
}

/**
 * Shows the shelves as they change: things that went fade out first, then the rest glide
 * to their new places and new ones grow in (see flipSnapshot). The moving parts carry
 * data-flip, or are found with `selector` and named with `key`. Undefined is still loading:
 * the first data arrives with the page's own entrance.
 */
function useGlide<T, E extends HTMLElement = HTMLDivElement>(
  data: T | undefined,
  keysOf: (d: T) => string[],
  selector = '[data-flip]',
  key: (el: HTMLElement) => string | null = (el) => el.dataset.flip ?? null,
) {
  const ref = useRef<E>(null)
  const [shown, setShown] = useState(data)
  const play = useRef<(() => void) | null>(null)
  if (!shown && data) setShown(data)
  useEffect(() => {
    if (data === shown || !shown || !data) return
    const swap = () => {
      play.current = flipSnapshot(ref.current, selector, key)
      setShown(data)
    }
    const next = new Set(keysOf(data))
    const gone = new Set(keysOf(shown).filter((k) => !next.has(k)))
    const leaving = gone.size && ref.current && !reducedMotion() ? [...ref.current.querySelectorAll<HTMLElement>(selector)].filter((el) => gone.has(key(el) ?? '')) : []
    if (!leaving.length) return swap()
    const anims = leaving.map((el) => {
      el.style.pointerEvents = 'none'
      return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: DUR.short, easing: EASE.exit, fill: 'forwards' })
    })
    const t = setTimeout(swap, DUR.short)
    return () => {
      clearTimeout(t)
      anims.forEach((a) => a.cancel())
      leaving.forEach((el) => (el.style.pointerEvents = ''))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])
  useLayoutEffect(() => {
    play.current?.()
    play.current = null
  }, [shown])
  return { ref, shown: shown ?? data }
}

// ─── All rooms ───────────────────────────────────────────────────────────────────

/** The house: each room with its bookcases drawn small, and typed places waiting to become shelves. */
export default function ShelvesScreen() {
  const shelves = useShelves()
  const { ref, shown } = useGlide<ShelvesData, HTMLElement>(shelves.data, houseKeys)
  const [adding, setAdding] = useState<'room' | { roomId: string } | null>(null)
  const [editingRoom, setEditingRoom] = useState<Room | null>(null)

  if (!shown) {
    return (
      <main className="pb-16">
        <NavBar title="Bookshelves" />
        {shelves.isError ? <ErrorNotice message={errorMessage(shelves.error)} onRetry={() => void shelves.refetch()} /> : <PageSpinner variant="cards" rows={4} />}
      </main>
    )
  }
  const { rooms, places } = shown
  const onShelves = rooms.reduce((n, r) => n + r.bookcases.reduce((m, b) => m + countBooks(b.shelves), 0), 0)

  return (
    <main ref={ref} className="pb-16">
      <NavBar
        title="Bookshelves"
        subtitle={rooms.length ? `${plural(rooms.length, 'room')} · ${plural(onShelves, 'book')} on shelves` : 'Your rooms, bookcases and shelves'}
        right={
          rooms.length > 0 && (
            <IconButton label="Add a room" onClick={() => setAdding('room')} className="text-accent">
              <PlusIcon />
            </IconButton>
          )
        }
      />

      {rooms.length === 0 ? (
        <EmptyState
          icon={<ShelfIcon />}
          title="Build your bookshelves"
          message="Add the rooms in your home, then their bookcases and shelves. Put books on them from the library, or scan a shelf from left to right."
          action={
            <Button size="lg" icon={<PlusIcon />} onClick={() => setAdding('room')}>
              Add a room
            </Button>
          }
        />
      ) : (
        <div className="stagger">
          {rooms.map((room, r) => (
          <section key={room.id} className="px-5 pt-6" style={{ ['--i' as string]: r }} aria-label={room.name}>
            <div data-flip={`r:${room.id}`} className="mb-2.5 flex items-center justify-between gap-3">
              <h2 className="font-display truncate text-[24px] leading-tight">{room.name}</h2>
              <IconButton label={`Rename or remove ${room.name}`} onClick={() => setEditingRoom(room)} className="-mr-2 text-ink-muted">
                <MoreIcon />
              </IconButton>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {room.bookcases.map((bookcase) => (
                <BookcaseCard key={bookcase.id} bookcase={bookcase} />
              ))}
              <li data-flip={`add:${room.id}`}>
                <button
                  type="button"
                  onClick={() => setAdding({ roomId: room.id })}
                  className="tap flex h-full min-h-[150px] w-full flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-line-strong text-[15px] text-ink-muted"
                >
                  <PlusIcon className="size-5 text-accent" />
                  Add a bookcase
                </button>
              </li>
            </ul>
          </section>
          ))}
        </div>
      )}

      {places.length > 0 && <TypedPlaces places={places} hasShelves={rooms.some((r) => r.bookcases.some((b) => b.shelves.length))} />}

      <NameSheet
        open={adding === 'room'}
        title="Add a room"
        label="Room"
        placeholder="e.g. Living room"
        onClose={() => setAdding(null)}
        change={(name) => ({ kind: 'create-room', name })}
      />
      {adding && adding !== 'room' && <NewBookcaseSheet roomId={adding.roomId} onClose={() => setAdding(null)} />}
      {editingRoom && <EditRoomSheet room={editingRoom} onClose={() => setEditingRoom(null)} />}
    </main>
  )
}

type ShelvesData = NonNullable<ReturnType<typeof useShelves>['data']>

/** Every room, bookcase and typed place on the page, so ones that go can fade and the rest glide. */
const houseKeys = (d: ShelvesData) => [
  ...d.rooms.flatMap((r) => [`r:${r.id}`, `add:${r.id}`, ...r.bookcases.map((b) => `b:${b.id}`)]),
  ...(d.places.length ? ['places'] : []),
  ...d.places.map((p) => `p:${p.name}`),
]

/** A bookcase drawn small: a wooden frame, its shelves, a few spines on each. */
function BookcaseCard({ bookcase }: { bookcase: Bookcase }) {
  const shown = bookcase.shelves.slice(0, 6)
  // Where each shelf's spines start in the case, so they rise in turn from the top shelf down.
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((n, s) => n + Math.min(18, s.books.length), 0))
  return (
    <li data-flip={`b:${bookcase.id}`}>
      <Link
        to={`/shelves/bookcase/${bookcase.id}`}
        className="tap block rounded-[20px] bg-surface p-3 transition-transform duration-300 ease-[var(--ease-land)] hover:-translate-y-1"
      >
        <span aria-hidden="true" className="block rounded-[6px] bg-plank p-[5px]">
          {shown.map((shelf, s) => (
            <span key={shelf.id} className="mb-[5px] flex h-[22px] items-end gap-px overflow-hidden rounded-[2px] bg-[rgb(0_0_0/0.35)] px-1 last:mb-0">
              {shelf.books.slice(0, 18).map((book, i) => (
                <MiniSpine key={book.copyId} book={book} delay={120 + Math.min(starts[s]! + i, 40) * 12} />
              ))}
            </span>
          ))}
          {shown.length === 0 && <span className="block h-[22px]" />}
        </span>
        <span className="font-display mt-2.5 block truncate text-[17px] leading-[1.15]">{bookcase.name}</span>
        <span className="mt-0.5 block text-[12px] text-ink-muted">
          {plural(bookcase.shelves.length, 'shelf', 'shelves')} · {plural(countBooks(bookcase.shelves), 'book')}
        </span>
      </Link>
    </li>
  )
}

function MiniSpine({ book, delay }: { book: ShelvedBook; delay: number }) {
  const h = hash(book.title)
  return (
    <span
      className="anim-spine block shrink-0 rounded-[1px]"
      style={{ width: Math.max(3, Math.round(spineWidth(book.pageCount) / 6)), height: 13 + (h % 6), background: CLOTH[h % CLOTH.length]![0], animationDelay: `${delay}ms` }}
    />
  )
}

/** Places typed as text: one tap makes each a shelf of its own, or they can join a shelf. */
function TypedPlaces({ places, hasShelves }: { places: { name: string; count: number }[]; hasShelves: boolean }) {
  const { run, busy } = useShelfEdit()
  const toast = useToast()
  const [placing, setPlacing] = useState<string | null>(null)
  const [converting, setConverting] = useState<string | null>(null)
  const convert = (place: string, shelfId: string | null, label?: string) => {
    setConverting(place)
    run({ kind: 'convert-place', place, shelfId }, () => {
      setConverting(null)
      toast.show(label ? `Moved to ${label}` : `${place} is now a room with a bookcase`)
    })
  }
  return (
    <section className="anim-rise px-5 pt-8" aria-labelledby="typed-places">
      <div data-flip="places">
        <h2 id="typed-places" className="eyebrow">
          Places you’ve typed
        </h2>
        <p className="mt-1 mb-2.5 text-[14px] text-ink-muted">Make each one a shelf to see it here and arrange its books.</p>
      </div>
      <ul className="rounded-[20px] bg-surface">
        {places.map((place, i) => (
          <li key={place.name} data-flip={`p:${place.name}`} className={`flex items-center gap-3 px-4 py-3 ${i ? 'border-t border-line' : ''}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px]">{place.name}</span>
              <span className="block text-[13px] text-ink-muted">{plural(place.count, 'book')}</span>
            </span>
            {hasShelves && (
              <button type="button" className="tap min-h-11 px-1 text-[14px] text-ink-muted" onClick={() => setPlacing(place.name)}>
                Onto a shelf…
              </button>
            )}
            <Button size="sm" busy={busy && converting === place.name} disabled={busy} onClick={() => convert(place.name, null)}>
              Make it a shelf
            </Button>
          </li>
        ))}
      </ul>
      <ShelfPicker
        open={placing !== null}
        title={placing ? `Move ${placing} onto…` : undefined}
        onClose={() => setPlacing(null)}
        onPick={(shelf) => {
          const place = placing!
          setPlacing(null)
          convert(place, shelf.id, shelf.label)
        }}
      />
    </section>
  )
}

/** A single name: a new room, or a rename. */
function NameSheet({
  open,
  title,
  label,
  placeholder,
  initial = '',
  onClose,
  change,
}: {
  open: boolean
  title: string
  label: string
  placeholder?: string
  initial?: string
  onClose: () => void
  change: (name: string) => ShelfChange
}) {
  const { run, busy } = useShelfEdit()
  const [value, setValue] = useState(initial)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setValue(initial)
  }
  const name = value.replace(/\s+/g, ' ').trim()
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <form
        className="space-y-4 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name || name === initial) return onClose()
          run(change(name), () => onClose())
        }}
      >
        <TextField label={label} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={SHELF_NAME_MAX} autoFocus />
        <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!name}>
          Save
        </Button>
      </form>
    </Sheet>
  )
}

function EditRoomSheet({ room, onClose }: { room: Room; onClose: () => void }) {
  const { run, busy } = useShelfEdit()
  const [name, setName] = useState(room.name)
  const [confirming, setConfirming] = useState(false)
  const clean = name.replace(/\s+/g, ' ').trim()
  const books = room.bookcases.reduce((n, b) => n + countBooks(b.shelves), 0)
  return (
    <>
      <Sheet open={!confirming} onClose={onClose} title="Edit room">
        <form
          className="space-y-4 pt-1 pb-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!clean || clean === room.name) return onClose()
            run({ kind: 'rename-room', roomId: room.id, name: clean }, () => onClose())
          }}
        >
          <TextField label="Room" value={name} onChange={(e) => setName(e.target.value)} maxLength={SHELF_NAME_MAX} hint="Renaming updates the place on every book in the room." />
          <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!clean}>
            Save
          </Button>
          <Button variant="ghost" size="lg" className="w-full !text-danger" onClick={() => setConfirming(true)}>
            Remove room
          </Button>
        </form>
      </Sheet>
      <ConfirmSheet
        open={confirming}
        title={`Remove ${room.name}?`}
        message={
          books
            ? `Its bookcases and shelves go too. The ${plural(books, 'book')} on them stay in your library, with no place.`
            : 'Its bookcases and shelves go too.'
        }
        confirmLabel="Remove room"
        busy={busy}
        onConfirm={() => run({ kind: 'delete-room', roomId: room.id }, () => onClose())}
        onCancel={() => setConfirming(false)}
      />
    </>
  )
}

function NewBookcaseSheet({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { run, busy } = useShelfEdit()
  const [name, setName] = useState('')
  const [count, setCount] = useState(5)
  const clean = name.replace(/\s+/g, ' ').trim()
  return (
    <Sheet open onClose={onClose} title="Add a bookcase">
      <form
        className="space-y-5 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!clean) return
          run({ kind: 'create-bookcase', roomId, name: clean, shelves: count }, (id) => {
            onClose()
            if (id) navigate(`/shelves/bookcase/${id}`)
          })
        }}
      >
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tall oak, By the window" maxLength={SHELF_NAME_MAX} autoFocus />
        <div>
          <p className="eyebrow mb-1.5">Shelves</p>
          <div className="flex items-center gap-4">
            <IconButton label="Fewer shelves" raised onClick={() => setCount((n) => Math.max(1, n - 1))} disabled={count <= 1}>
              <MinusIcon />
            </IconButton>
            <span className="font-display w-8 text-center text-[28px]" aria-live="polite">
              {count}
            </span>
            <IconButton label="More shelves" raised onClick={() => setCount((n) => Math.min(20, n + 1))} disabled={count >= 20}>
              <PlusIcon />
            </IconButton>
            <span className="text-[13px] text-ink-muted">You can add or remove shelves later.</span>
          </div>
        </div>
        <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!clean}>
          Add bookcase
        </Button>
      </form>
    </Sheet>
  )
}

// ─── One bookcase ────────────────────────────────────────────────────────────────

function useBookcase(bookcaseId: string) {
  const shelves = useShelves()
  const found = (() => {
    for (const room of shelves.data?.rooms ?? []) {
      const bookcase = room.bookcases.find((b) => b.id === bookcaseId)
      if (bookcase) return { room, bookcase }
    }
    return null
  })()
  return { shelves, found }
}

/** A bookcase as it stands: every shelf, top to bottom, spines left to right. */
export function BookcaseScreen() {
  const { bookcaseId = '' } = useParams()
  const { shelves, found } = useBookcase(bookcaseId)
  // Shelf draws each shelf as a section; it's named by its Arrange link.
  const { ref, shown } = useGlide(found?.bookcase, (b) => b.shelves.map((s) => `s:${s.id}`), 'section, [data-flip]', shelfKey)
  const { run, busy } = useShelfEdit()
  const [editing, setEditing] = useState(false)

  if (shelves.isPending) {
    return (
      <main className="pb-16">
        <NavBar title="Bookcase" />
        <PageSpinner variant="cards" rows={4} />
      </main>
    )
  }
  if (shelves.isError || !found) {
    return (
      <main className="pb-16">
        <NavBar />
        {shelves.isError ? (
          <ErrorNotice message={errorMessage(shelves.error)} onRetry={() => void shelves.refetch()} />
        ) : (
          <EmptyState icon={<ShelfIcon />} title="No such bookcase" message="It may have been taken away." action={<Link to="/shelves" className="min-h-11 content-center text-[15px] font-semibold text-accent">All bookshelves</Link>} />
        )}
      </main>
    )
  }
  const { room, bookcase } = found
  const books = countBooks(bookcase.shelves)
  const view = shown ?? bookcase

  return (
    <main ref={ref} className="pb-16">
      <NavBar
        title={bookcase.name}
        subtitle={`${room.name} · ${plural(bookcase.shelves.length, 'shelf', 'shelves')} · ${plural(books, 'book')}`}
        right={
          <IconButton label="Rename, move or remove this bookcase" onClick={() => setEditing(true)} className="text-accent">
            <PencilIcon />
          </IconButton>
        }
      />
      {view.shelves.length > 0 && (
        <div className="pt-1">
          <Shelf
            groups={view.shelves.map((shelf) => ({
              label: `Shelf ${shelf.number}${shelf.books.length ? ` · ${plural(shelf.books.length, 'book')}` : ' · empty'}`,
              aside: (
                <Link to={`/shelves/shelf/${shelf.id}`} className="flex min-h-11 shrink-0 items-center gap-0.5 text-[14px] font-semibold text-accent">
                  Arrange
                  <ChevronRightIcon className="size-4" />
                </Link>
              ),
              books: shelf.books,
            }))}
          />
        </div>
      )}
      <div data-flip="add" className="px-5 pt-6">
        <Button variant="secondary" icon={<PlusIcon />} busy={busy} onClick={() => run({ kind: 'add-shelf', bookcaseId: bookcase.id })}>
          Add a shelf at the bottom
        </Button>
      </div>
      {editing && <EditBookcaseSheet room={room} bookcase={bookcase} rooms={shelves.data.rooms} onClose={() => setEditing(false)} />}
    </main>
  )
}

/** A shelf's section in the drawn bookcase, known by its Arrange link; other moving parts by data-flip. */
function shelfKey(el: HTMLElement) {
  if (el.dataset.flip) return el.dataset.flip
  const id = el.querySelector('a[href^="/shelves/shelf/"]')?.getAttribute('href')?.split('/').pop()
  return id ? `s:${id}` : null
}

function EditBookcaseSheet({ room, bookcase, rooms, onClose }: { room: Room; bookcase: Bookcase; rooms: Room[]; onClose: () => void }) {
  const navigate = useNavigate()
  const { run, busy } = useShelfEdit()
  const [name, setName] = useState(bookcase.name)
  const [roomId, setRoomId] = useState(room.id)
  const [confirming, setConfirming] = useState(false)
  const clean = name.replace(/\s+/g, ' ').trim()
  const books = countBooks(bookcase.shelves)
  return (
    <>
      <Sheet open={!confirming} onClose={onClose} title="Edit bookcase">
        <form
          className="space-y-5 pt-1 pb-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!clean) return
            if (clean === bookcase.name && roomId === room.id) return onClose()
            run({ kind: 'update-bookcase', bookcaseId: bookcase.id, name: clean, roomId: roomId === room.id ? undefined : roomId }, onClose)
          }}
        >
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={SHELF_NAME_MAX} />
          {rooms.length > 1 && (
            <div>
              <p className="eyebrow mb-1.5">Room</p>
              <div className="flex flex-wrap gap-2">
                {rooms.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={roomId === r.id}
                    onClick={() => setRoomId(r.id)}
                    className={`tap min-h-10 rounded-full px-4 text-[15px] transition-colors duration-[var(--dur-short)] ${roomId === r.id ? 'bg-accent text-accent-ink' : 'bg-raised text-ink'}`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!clean}>
            Save
          </Button>
          <Button variant="ghost" size="lg" className="w-full !text-danger" onClick={() => setConfirming(true)}>
            Remove bookcase
          </Button>
        </form>
      </Sheet>
      <ConfirmSheet
        open={confirming}
        title={`Remove ${bookcase.name}?`}
        message={books ? `The ${plural(books, 'book')} on it stay in your library, with no place.` : 'It’s empty, so nothing else changes.'}
        confirmLabel="Remove bookcase"
        busy={busy}
        onConfirm={() =>
          run({ kind: 'delete-bookcase', bookcaseId: bookcase.id }, () => {
            onClose()
            navigate('/shelves', { replace: true })
          })
        }
        onCancel={() => setConfirming(false)}
      />
    </>
  )
}

// ─── Arranging one shelf ─────────────────────────────────────────────────────────

function useShelf(shelfId: string) {
  const shelves = useShelves()
  const found = (() => {
    for (const room of shelves.data?.rooms ?? []) {
      for (const bookcase of room.bookcases) {
        const shelf = bookcase.shelves.find((s) => s.id === shelfId)
        if (shelf) return { room, bookcase, shelf }
      }
    }
    return null
  })()
  return { shelves, found }
}

/**
 * One shelf as a list, left end first: move books along, onto another shelf or
 * off it, add from the library, or scan the shelf in order.
 */
export function ArrangeShelfScreen() {
  const { shelfId = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { shelves, found } = useShelf(shelfId)
  const setBooks = useSetShelfBooks(shelfId)
  const { run, busy } = useShelfEdit()
  const [adding, setAdding] = useState(false)
  const [moving, setMoving] = useState<ShelvedBook | null>(null)
  const [removing, setRemoving] = useState(false)
  // Moving a book along glides it (and its neighbours) to its new place; one taken off fades first.
  const { ref, shown: listed } = useGlide<ShelvedBook[], HTMLDivElement>(found?.shelf.books, (books) => books.map((b) => b.copyId))

  if (shelves.isPending) {
    return (
      <main className="pb-16">
        <NavBar title="Shelf" />
        <PageSpinner />
      </main>
    )
  }
  if (shelves.isError || !found) {
    return (
      <main className="pb-16">
        <NavBar />
        {shelves.isError ? (
          <ErrorNotice message={errorMessage(shelves.error)} onRetry={() => void shelves.refetch()} />
        ) : (
          <EmptyState icon={<ShelfIcon />} title="No such shelf" message="It may have been taken out." action={<Link to="/shelves" className="min-h-11 content-center text-[15px] font-semibold text-accent">All bookshelves</Link>} />
        )}
      </main>
    )
  }
  const { room, bookcase, shelf } = found
  const ids = shelf.books.map((b) => b.copyId)
  const save = (next: string[], message?: string) =>
    setBooks.mutate(next, {
      onSuccess: () => message && toast.show(message),
      onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    })
  // By copy, not position: while a book that went is fading out, the list on show still has it.
  const move = (copyId: string, by: number) => {
    const from = ids.indexOf(copyId)
    const to = from + by
    if (from < 0 || to < 0 || to >= ids.length) return
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, copyId)
    save(next)
  }
  const books = listed ?? shelf.books

  return (
    <main className="pb-16">
      <NavBar
        title={`Shelf ${shelf.number}`}
        subtitle={`${room.name} · ${bookcase.name} · ${shelf.books.length ? `${plural(shelf.books.length, 'book')}, left to right` : 'nothing on it yet'}`}
      />
      <div className="flex gap-2 px-5 pt-1">
        <Button className="flex-1" icon={<PlusIcon />} onClick={() => setAdding(true)}>
          Add books
        </Button>
        <Button variant="secondary" className="flex-1" icon={<ScanIcon />} onClick={() => navigate(`/scan?shelf=${shelf.id}`)}>
          Scan shelf
        </Button>
      </div>
      {books.length > 0 ? (
        // Not staggered: the rows reorder in place, and glide instead.
        <div ref={ref} className="anim-content">
          <p className="px-5 pt-4 pb-2 text-[13px] text-ink-muted">The top of the list is the left end of the shelf.</p>
          <ol className="mx-3 rounded-[20px] bg-surface">
            {books.map((book, i) => (
              <li key={book.copyId} data-flip={book.copyId} className={`flex items-center gap-2 bg-surface py-2 pl-3 ${i ? 'border-t border-line' : ''} first:rounded-t-[20px] last:rounded-b-[20px]`}>
                <Link to={`/book/${book.editionId}`} className="tap flex min-w-0 flex-1 items-center gap-3">
                  <span className="w-9 shrink-0">
                    <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
                  </span>
                  <span className="min-w-0">
                    <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
                    {book.authors && <span className="block truncate text-[13px] text-ink-muted">{book.authors}</span>}
                  </span>
                </Link>
                <IconButton label={`Move ${book.title} left`} disabled={i === 0 || setBooks.isPending} onClick={() => move(book.copyId, -1)} className="!w-9 text-ink-muted disabled:opacity-30">
                  <ChevronUpIcon />
                </IconButton>
                <IconButton label={`Move ${book.title} right`} disabled={i === books.length - 1 || setBooks.isPending} onClick={() => move(book.copyId, 1)} className="!w-9 text-ink-muted disabled:opacity-30">
                  <ChevronDownIcon />
                </IconButton>
                <IconButton label={`More for ${book.title}`} onClick={() => setMoving(book)} className="!w-9 text-ink-muted">
                  <MoreIcon />
                </IconButton>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="anim-rise px-5 pt-6 text-[15px] leading-relaxed text-ink-soft">
          Add books from your library, or stand at the shelf and scan each book from left to right: they’ll go on in that order.
        </p>
      )}
      <div className="px-5 pt-8">
        <Button variant="ghost" className="!px-0 !text-danger" onClick={() => setRemoving(true)}>
          Take out this shelf
        </Button>
      </div>

      {adding && <AddFromLibrarySheet shelf={shelf} onAdd={(copyId, title) => save([...ids, copyId], `Added ${title}`)} onClose={() => setAdding(false)} />}
      <BookActionsSheet
        book={moving}
        shelf={shelf}
        onClose={() => setMoving(null)}
        onFirst={(b) => save([b.copyId, ...ids.filter((id) => id !== b.copyId)])}
        onLast={(b) => save([...ids.filter((id) => id !== b.copyId), b.copyId])}
        onRemove={(b) => save(ids.filter((id) => id !== b.copyId), `Took ${b.title} off the shelf`)}
      />
      <ConfirmSheet
        open={removing}
        title={`Take out shelf ${shelf.number}?`}
        message={
          shelf.books.length
            ? `The ${plural(shelf.books.length, 'book')} on it stay in your library, with no place. The shelves below move up.`
            : 'The shelves below it move up a number.'
        }
        confirmLabel="Take out shelf"
        busy={busy}
        onConfirm={() =>
          run({ kind: 'delete-shelf', shelfId: shelf.id }, () => {
            setRemoving(false)
            navigate(`/shelves/bookcase/${bookcase.id}`, { replace: true })
          })
        }
        onCancel={() => setRemoving(false)}
      />
    </main>
  )
}

/** One book on the shelf: to either end, onto another shelf, or off. */
function BookActionsSheet({
  book,
  shelf,
  onClose,
  onFirst,
  onLast,
  onRemove,
}: {
  book: ShelvedBook | null
  shelf: ShelfRow
  onClose: () => void
  onFirst: (book: ShelvedBook) => void
  onLast: (book: ShelvedBook) => void
  onRemove: (book: ShelvedBook) => void
}) {
  const toast = useToast()
  const [picking, setPicking] = useState<ShelvedBook | null>(null)
  const row = 'tap flex min-h-12 w-full items-center px-4 text-left text-[16px]'
  return (
    <>
      <Sheet open={book !== null && !picking} onClose={onClose} title={book?.title}>
        {book && (
          <ul className="mt-1 mb-3 overflow-hidden rounded-2xl bg-raised">
            <li>
              <button type="button" className={row} onClick={() => (onFirst(book), onClose())}>
                Move to the left end
              </button>
            </li>
            <li className="border-t border-line">
              <button type="button" className={row} onClick={() => (onLast(book), onClose())}>
                Move to the right end
              </button>
            </li>
            <li className="border-t border-line">
              <button type="button" className={row} onClick={() => setPicking(book)}>
                Move to another shelf…
              </button>
            </li>
            <li className="border-t border-line">
              <button type="button" className={`${row} text-danger`} onClick={() => (onRemove(book), onClose())}>
                Take it off the shelf
              </button>
            </li>
          </ul>
        )}
      </Sheet>
      {picking && (
        <MoveToShelf
          book={picking}
          from={shelf.id}
          onDone={(label) => {
            setPicking(null)
            onClose()
            if (label) toast.show(`Moved to ${label}`)
          }}
        />
      )}
    </>
  )
}

/** Picks a shelf and puts the book on its right-hand end. */
function MoveToShelf({ book, from, onDone }: { book: ShelvedBook; from: string; onDone: (label?: string) => void }) {
  const toast = useToast()
  const shelve = useShelveCopy()
  return (
    <ShelfPicker
      open
      title={`Move ${book.title} to…`}
      exclude={from}
      onClose={() => onDone()}
      onPick={(target) =>
        shelve.mutate(
          { copyId: book.copyId, shelfId: target.id },
          {
            onSuccess: () => onDone(target.label),
            onError: (e) => {
              toast.show(errorMessage(e), { tone: 'error' })
              onDone()
            },
          },
        )
      }
    />
  )
}

/** Search the library and put copies on this shelf, one tap each, at the right-hand end. */
function AddFromLibrarySheet({ shelf, onAdd, onClose }: { shelf: ShelfRow; onAdd: (copyId: string, title: string) => void; onClose: () => void }) {
  const { nameOf, others } = useMe()
  const [q, setQ] = useState('')
  const library = useLibrary({ q, owner: 'all', status: 'all', sort: 'title', location: null, special: false, tag: null })
  const here = new Set(shelf.books.map((b) => b.copyId))
  const books = library.data?.pages.flatMap((p) => p.books) ?? []
  const several = others.length > 0
  return (
    <Sheet open onClose={onClose} title="Add from your library">
      <label className="relative mt-1 mb-3 block">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-ink-faint" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Title, author or place"
          aria-label="Search your library"
          autoComplete="off"
          enterKeyHint="search"
          className="min-h-12 w-full rounded-2xl bg-raised pr-4 pl-10 text-[16px] outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent"
        />
      </label>
      {library.isPending ? (
        <ul className="anim-fade pb-3" role="status" aria-label="Loading your library">
          {[64, 48, 72, 56].map((w) => (
            <li key={w} className="flex items-center gap-3 py-2">
              <span className="skeleton block h-[54px] w-9 shrink-0 rounded-[3px]" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="skeleton block h-3.5 rounded" style={{ width: `${w}%` }} />
                <span className="skeleton block h-3 w-2/5 rounded" />
              </span>
            </li>
          ))}
        </ul>
      ) : books.length === 0 ? (
        <p className="py-4 text-[15px] text-ink-muted">{q ? 'Nothing in the library matches that.' : 'Your library is empty.'}</p>
      ) : (
        <ul className="pb-3">
          {books.flatMap((book) =>
            book.copies.map((copy) => {
              const on = here.has(copy.id)
              return (
                <li key={copy.id}>
                  <button
                    type="button"
                    disabled={on}
                    onClick={(e) => {
                      popElement(e.currentTarget)
                      onAdd(copy.id, book.title)
                    }}
                    className="tap flex w-full items-center gap-3 rounded-2xl py-2 text-left disabled:opacity-60"
                  >
                    <span className="w-9 shrink-0">
                      <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
                      <span className="block truncate text-[13px] text-ink-muted">
                        {several && book.copies.length > 1 ? `${nameOf(copy.ownerUserId)} · ` : ''}
                        {on ? 'On this shelf' : (copy.location ?? 'No place yet')}
                      </span>
                    </span>
                    {on ? <CheckIcon className="size-5 shrink-0 text-accent" /> : <PlusIcon className="size-5 shrink-0 text-accent" />}
                  </button>
                </li>
              )
            }),
          )}
        </ul>
      )}
    </Sheet>
  )
}
