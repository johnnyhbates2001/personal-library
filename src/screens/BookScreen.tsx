import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { MAX_RATING, type BookDetail, type Copy, type EditableEditionFields, type OwnerChoice, type ReadingStatus } from '../../shared/api'
import { useAddToLibrary, useBook, useChangeOwner, useMoveToLibrary, useRemoveCopy, useSetRating, useSetStatus, useToggleUpNext, useUpdateBook, useWishlist } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { OwnerDot } from '../components/BookGrid'
import { Button, ConfirmSheet, ErrorNotice, IconButton, NavBar, PageSpinner, Segmented, Sheet, TextField } from '../components/ui'
import { BagIcon, CheckIcon, ChevronRightIcon, PencilIcon, PlusIcon, StarIcon, TrashIcon, UpNextIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { formatDate, languageName, STATUS_LABEL } from '../lib/format'
import { OwnerPicker } from '../components/OwnerPicker'

export function BookScreen() {
  const { editionId = '' } = useParams()
  const book = useBook(editionId)

  if (book.isPending) {
    return (
      <>
        <NavBar />
        <PageSpinner />
      </>
    )
  }
  if (book.isError) {
    const gone = book.error instanceof ApiError && book.error.status === 404
    return (
      <>
        <NavBar />
        <ErrorNotice message={gone ? 'This book isn’t in your library any more.' : errorMessage(book.error)} onRetry={gone ? undefined : () => void book.refetch()} />
      </>
    )
  }
  return <BookView book={book.data} />
}

function BookView({ book }: { book: BookDetail }) {
  const { me, others, nameOf } = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const { edition } = book
  const owned = book.copies.length > 0
  const mine = book.readers.find((r) => r.userId === me.id)
  const myStatus: ReadingStatus = mine?.status ?? 'unread'
  const myRating = mine?.rating ?? null
  const inMyUpNext = book.upNextUserIds.includes(me.id)

  const setStatus = useSetStatus(edition.id, me.id)
  const setRating = useSetRating(edition.id, me.id)
  const toggleUpNext = useToggleUpNext()
  const [editing, setEditing] = useState(false)
  const [managingCopies, setManagingCopies] = useState(false)
  const [removing, setRemoving] = useState<Copy | null>(null)
  // You can remove your own copies and shared ones, not your housemate's.
  const removable = book.copies.filter((c) => canManageCopy(c, me.id))

  const changeStatus = (status: ReadingStatus) =>
    setStatus.mutate(status, {
      onSuccess: () => {
        if (status === 'read' && inMyUpNext) toast.show('Marked as read and taken off Up Next')
      },
      onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    })

  const housemateReaders = book.readers.filter((r) => r.userId !== me.id && (r.status !== 'unread' || r.rating))

  return (
    <main className="pb-16">
      <NavBar
        right={
          owned && (
            <IconButton label="Edit details" onClick={() => setEditing(true)} className="text-accent">
              <PencilIcon />
            </IconButton>
          )
        }
      />

      {/* Hero */}
      <section className="relative overflow-hidden px-6 pt-2 pb-6 text-center">
        <div className="anim-rise mx-auto w-[46%] max-w-[210px] min-w-[150px]">
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} size="L" eager />
        </div>
        <h1 className="font-display anim-rise mt-6 text-[28px] leading-[1.12] font-medium tracking-tight text-balance">{edition.title}</h1>
        {edition.subtitle && <p className="font-display mt-1.5 text-[18px] text-ink-muted italic text-balance">{edition.subtitle}</p>}
        {edition.authors && <p className="mt-2.5 text-[16px] font-medium">{edition.authors}</p>}
      </section>

      {owned ? (
        <section className="space-y-3 px-5">
          <Segmented<ReadingStatus>
            label="Your reading status"
            value={myStatus}
            onChange={changeStatus}
            options={(['unread', 'reading', 'read'] as const).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />
          {(myStatus === 'read' || myRating !== null) && (
            <div className="anim-fade flex flex-col items-center pt-1">
              <StarRating
                value={myRating}
                // Tapping your current rating again clears it.
                onChange={(rating) =>
                  setRating.mutate(rating === myRating ? null : rating, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
                }
              />
              <p className="text-[13px] text-ink-faint">{myRating ? RATING_WORDS[myRating] : 'How did you like it?'}</p>
            </div>
          )}
          <Button
            variant={inMyUpNext ? 'secondary' : 'primary'}
            size="lg"
            className="w-full"
            busy={toggleUpNext.isPending}
            icon={inMyUpNext ? <CheckIcon /> : <UpNextIcon />}
            onClick={() =>
              toggleUpNext.mutate(
                { editionId: edition.id, add: !inMyUpNext },
                {
                  onSuccess: () => toast.show(inMyUpNext ? 'Removed from Up Next' : 'Added to Up Next'),
                  onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
                },
              )
            }
          >
            {inMyUpNext ? 'In your Up Next' : 'Add to Up Next'}
          </Button>
          {housemateReaders.length > 0 && (
            <p className="pt-1 text-center text-[14px] text-ink-muted">
              {housemateReaders.map((r, i) => (
                <span key={r.userId}>
                  {i > 0 && ' · '}
                  {nameOf(r.userId)} {r.status === 'read' ? 'has read this' : r.status === 'reading' ? 'is reading this' : ''}
                  {r.rating ? (
                    <>
                      {r.status !== 'unread' && ' and '}rated it <Stars value={r.rating} />
                    </>
                  ) : null}
                </span>
              ))}
            </p>
          )}
        </section>
      ) : (
        <WishlistOnlyPanel book={book} />
      )}

      {owned && (
        <section className="mx-5 mt-6">
          <button type="button" onClick={() => setManagingCopies(true)} className="tap flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left shadow-card">
            <span className="flex -space-x-1.5">
              {book.copies.map((c) => (
                <OwnerDot key={c.id} userId={c.ownerUserId} size="md" />
              ))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold tracking-wide text-ink-faint uppercase">{others.length ? 'Belongs to' : 'Your copy'}</span>
              <span className="block truncate text-[16px] font-medium">{ownershipSummary(book.copies, nameOf)}</span>
            </span>
            <ChevronRightIcon className="size-5 text-ink-faint" />
          </button>
        </section>
      )}

      <Details book={book} />

      {removable.length > 0 && (
        <section className="mx-5 mt-8">
          <Button
            variant="secondary"
            size="lg"
            className="w-full !text-danger"
            icon={<TrashIcon />}
            // One copy you can remove: straight to the confirmation. Several: choose which.
            onClick={() => (removable.length === 1 ? setRemoving(removable[0]) : setManagingCopies(true))}
          >
            Remove from library
          </Button>
        </section>
      )}

      <CopiesSheet book={book} open={managingCopies && !removing} onClose={() => setManagingCopies(false)} onRemove={setRemoving} />
      <RemoveCopyConfirm
        book={book}
        copy={removing}
        onCancel={() => setRemoving(null)}
        onRemoved={(last) => {
          setRemoving(null)
          setManagingCopies(false)
          if (last) navigate('/', { replace: true })
        }}
      />
      {editing && <EditSheet book={book} onClose={() => setEditing(false)} />}
    </main>
  )
}

const RATING_WORDS: Record<number, string> = { 1: 'Didn’t like it', 2: 'It was OK', 3: 'Liked it', 4: 'Really liked it', 5: 'Loved it' }

function StarRating({ value, onChange }: { value: number | null; onChange: (rating: number) => void }) {
  return (
    <div role="group" aria-label="Your rating" className="flex">
      {Array.from({ length: MAX_RATING }, (_, i) => i + 1).map((n) => {
        const filled = value !== null && n <= value
        return (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n === 1 ? '' : 's'}${n === value ? ' (tap to clear)' : ''}`}
            aria-pressed={n === value}
            onClick={() => onChange(n)}
            className={`tap flex size-11 items-center justify-center ${filled ? 'text-brass' : 'text-ink-faint'}`}
          >
            <StarIcon filled={filled} className="size-7" />
          </button>
        )
      })}
    </div>
  )
}

/** A small read-only row of stars, e.g. for a housemate's rating. */
function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex translate-y-[2px] text-brass" role="img" aria-label={`${value} out of ${MAX_RATING} stars`}>
      {Array.from({ length: MAX_RATING }, (_, i) => (
        <StarIcon key={i} filled={i < value} className={`size-3.5 ${i < value ? '' : 'text-ink-faint'}`} />
      ))}
    </span>
  )
}

function ownershipSummary(copies: Copy[], nameOf: (id: string | null) => string): string {
  if (copies.length === 1) {
    const owner = copies[0].ownerUserId
    return owner === null ? 'Both of you (Ours)' : nameOf(owner)
  }
  return `${copies.length} copies: ${copies.map((c) => (c.ownerUserId === null ? 'Ours' : nameOf(c.ownerUserId))).join(', ')}`
}

/** For a book someone in the household wishes for, but nobody owns yet. */
function WishlistOnlyPanel({ book }: { book: BookDetail }) {
  const { me, nameOf } = useMe()
  const wishlist = useWishlist()
  const move = useMoveToLibrary()
  const toast = useToast()
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const myItem = wishlist.data?.mine.find((e) => e.edition.id === book.edition.id)
  const wishers = book.wishlistUserIds.filter((id) => id !== me.id)

  return (
    <section className="mx-5 space-y-3 rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-center text-[15px] text-ink-muted">
        {myItem ? 'On your wishlist' : ''}
        {myItem && wishers.length ? ' · ' : ''}
        {wishers.length ? `On ${wishers.map(nameOf).join(' and ')}’s wishlist` : ''}
      </p>
      {myItem && (
        <>
          <OwnerPicker value={owner} onChange={setOwner} />
          <Button
            size="lg"
            className="w-full"
            icon={<BagIcon />}
            busy={move.isPending}
            onClick={() =>
              move.mutate(
                { itemId: myItem.id, owner },
                {
                  onSuccess: () => toast.show('Moved to your library'),
                  onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
                },
              )
            }
          >
            Bought it — add to library
          </Button>
        </>
      )}
    </section>
  )
}

function Details({ book }: { book: BookDetail }) {
  const { edition, correctedFields } = book
  const [expanded, setExpanded] = useState(false)
  const rows: [label: string, value: string | null, field?: string][] = [
    ['Publisher', edition.publisher, 'publisher'],
    ['Published', edition.publishedDate, 'publishedDate'],
    ['Pages', edition.pageCount ? edition.pageCount.toLocaleString() : null, 'pageCount'],
    ['Edition', edition.editionName, 'editionName'],
    ['Format', edition.physicalFormat],
    ['Language', languageName(edition.language), 'language'],
    ['ISBN-13', edition.isbn13],
    ['ISBN-10', edition.isbn10],
  ]
  const visible = rows.filter(([, value]) => value)
  const long = (edition.description?.length ?? 0) > 360

  return (
    <>
      {edition.description && (
        <section className="mx-5 mt-8">
          <h2 className="mb-2 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">About this book</h2>
          <p className={`font-display text-[17px] leading-relaxed whitespace-pre-line ${long && !expanded ? 'line-clamp-6' : ''}`}>{edition.description}</p>
          {long && (
            <button type="button" className="mt-1 min-h-11 text-[15px] font-semibold text-accent" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </section>
      )}

      {visible.length > 0 && (
        <section className="mx-5 mt-7">
          <h2 className="mb-2 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">This edition</h2>
          <dl className="divide-y divide-line rounded-2xl bg-surface px-4 shadow-card">
            {visible.map(([label, value, field]) => (
              <div key={label} className="flex min-h-12 items-center justify-between gap-4 py-3">
                <dt className="text-[15px] text-ink-muted">{label}</dt>
                <dd className={`text-right text-[15px] font-medium ${label.startsWith('ISBN') ? 'font-mono text-[14px] tracking-tight' : ''}`}>
                  {value}
                  {field && correctedFields.includes(field as never) && <span className="ml-1.5 text-[12px] font-normal text-ink-faint">edited</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {book.copies.length > 0 && <p className="mt-6 text-center text-[13px] text-ink-faint">Added {formatDate(Math.min(...book.copies.map((c) => c.addedAt)))}</p>}
    </>
  )
}

// ─── Copies & ownership ──────────────────────────────────────────────────────────

function canManageCopy(copy: Copy, myId: string) {
  return copy.ownerUserId === null || copy.ownerUserId === myId
}

function CopiesSheet({ book, open, onClose, onRemove }: { book: BookDetail; open: boolean; onClose: () => void; onRemove: (copy: Copy) => void }) {
  const { me, others, nameOf } = useMe()
  const toast = useToast()
  const changeOwner = useChangeOwner(book.edition.id)
  const canEdit = (c: Copy) => canManageCopy(c, me.id)

  return (
    <Sheet open={open} onClose={onClose} title={book.copies.length > 1 ? 'Your copies' : 'Who owns this book?'}>
      <div className="space-y-4 pt-1 pb-4">
        {book.copies.map((copy) => (
          <div key={copy.id} className="rounded-2xl bg-surface p-4 shadow-card">
            {canEdit(copy) && others.length > 0 ? (
              <OwnerPicker
                value={copy.ownerUserId === null ? 'ours' : copy.ownerUserId === me.id ? 'me' : `member:${copy.ownerUserId}`}
                onChange={(owner) =>
                  changeOwner.mutate({ copyId: copy.id, owner }, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
                }
              />
            ) : (
              <p className="text-[16px] font-medium">{copy.ownerUserId === null ? 'Both of you' : `${nameOf(copy.ownerUserId)}’s copy`}</p>
            )}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[13px] text-ink-faint">Added {formatDate(copy.addedAt)}</span>
              {canEdit(copy) ? (
                <Button variant="quiet-danger" className="-mr-3" onClick={() => onRemove(copy)}>
                  Remove
                </Button>
              ) : (
                <span className="text-[13px] text-ink-faint">Only {nameOf(copy.ownerUserId)} can change this</span>
              )}
            </div>
          </div>
        ))}
        {others.length > 0 && <AddAnotherCopy book={book} />}
      </div>
    </Sheet>
  )
}

function RemoveCopyConfirm({ book, copy, onCancel, onRemoved }: { book: BookDetail; copy: Copy | null; onCancel: () => void; onRemoved: (last: boolean) => void }) {
  const { me, nameOf } = useMe()
  const toast = useToast()
  const removeCopy = useRemoveCopy(book.edition.id)
  const last = book.copies.length === 1
  const remaining = book.copies.find((c) => c.id !== copy?.id)
  const remainingOwner = !remaining ? '' : remaining.ownerUserId === null ? 'The shared copy' : remaining.ownerUserId === me.id ? 'Your other copy' : `${nameOf(remaining.ownerUserId)}’s copy`

  return (
    <ConfirmSheet
      open={!!copy}
      title={last ? `Remove ${book.edition.title}?` : 'Remove this copy?'}
      message={
        last
          ? 'It will be taken out of your library, along with reading statuses and Up Next for it. You can add it again later.'
          : `${remainingOwner} stays on the shelf.`
      }
      confirmLabel="Remove"
      busy={removeCopy.isPending}
      onCancel={onCancel}
      onConfirm={() =>
        copy &&
        removeCopy.mutate(copy.id, {
          onSuccess: () => {
            toast.show(last ? `Removed ${book.edition.title}` : 'Copy removed')
            onRemoved(last)
          },
          onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
        })
      }
    />
  )
}

function AddAnotherCopy({ book }: { book: BookDetail }) {
  const { me } = useMe()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const { mutate, isPending } = useAddToLibrary()
  if (book.copies.some((c) => c.ownerUserId === me.id) && book.copies.some((c) => c.ownerUserId === null)) return null
  if (!adding) {
    return (
      <Button variant="ghost" icon={<PlusIcon />} className="w-full" onClick={() => setAdding(true)}>
        We have another copy
      </Button>
    )
  }
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card">
      <p className="mb-3 text-[15px] font-medium">Whose is the other copy?</p>
      <OwnerPicker value={owner} onChange={setOwner} />
      <Button
        className="mt-3 w-full"
        busy={isPending}
        onClick={() =>
          mutate(
            { editionId: book.edition.id, owner, allowAnotherCopy: true },
            {
              onSuccess: () => {
                setAdding(false)
                toast.show('Copy added')
              },
              onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
            },
          )
        }
      >
        Add copy
      </Button>
    </div>
  )
}

// ─── Editing ─────────────────────────────────────────────────────────────────────

const EDIT_FIELDS: { key: keyof EditableEditionFields; label: string; multiline?: boolean; inputMode?: 'numeric' | 'url' }[] = [
  { key: 'title', label: 'Title' },
  { key: 'subtitle', label: 'Subtitle' },
  { key: 'authors', label: 'Authors' },
  { key: 'publisher', label: 'Publisher' },
  { key: 'publishedDate', label: 'Published' },
  { key: 'pageCount', label: 'Pages', inputMode: 'numeric' },
  { key: 'editionName', label: 'Edition' },
  { key: 'language', label: 'Language code (e.g. en)' },
  { key: 'coverUrl', label: 'Cover image URL', inputMode: 'url' },
  { key: 'description', label: 'Description', multiline: true },
]

function EditSheet({ book, onClose }: { book: BookDetail; onClose: () => void }) {
  const { others } = useMe()
  const toast = useToast()
  const update = useUpdateBook(book.edition.id)
  const initial = Object.fromEntries(EDIT_FIELDS.map(({ key }) => [key, book.edition[key] === null ? '' : String(book.edition[key])])) as Record<string, string>
  const [values, setValues] = useState(initial)
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    const changes: Record<string, string | number | null> = {}
    for (const { key } of EDIT_FIELDS) {
      if (values[key] === initial[key]) continue
      const trimmed = values[key].trim()
      changes[key] = trimmed === '' ? null : key === 'pageCount' ? Number(trimmed) : trimmed
    }
    if (!values.title.trim()) return setError('A title is required.')
    if (Object.keys(changes).length === 0) return onClose()
    update.mutate(changes as Partial<EditableEditionFields>, {
      onSuccess: () => {
        toast.show('Details saved')
        onClose()
      },
      onError: (e) => setError(errorMessage(e)),
    })
  }

  const restore = () =>
    update.mutate(Object.fromEntries(book.correctedFields.map((f) => [f, book.original[f]])) as Partial<EditableEditionFields>, {
      onSuccess: () => {
        toast.show('Original details restored')
        onClose()
      },
      onError: (e) => setError(errorMessage(e)),
    })

  return (
    <Sheet open onClose={onClose} title="Edit details">
      <form
        className="space-y-4 pt-2 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <p className="text-[14px] text-ink-muted">{others.length ? 'Changes are shared with your household, and nobody else.' : 'Changes only affect your library.'}</p>
        {EDIT_FIELDS.map(({ key, label, multiline, inputMode }) =>
          multiline ? (
            <label key={key} className="block">
              <span className="mb-1.5 block text-[13px] font-semibold tracking-wide text-ink-muted uppercase">{label}</span>
              <textarea
                rows={6}
                value={values[key]}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                className="w-full rounded-xl bg-surface px-4 py-3 text-[16px] leading-relaxed ring-1 ring-line outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
          ) : (
            <TextField key={key} label={label} inputMode={inputMode} value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
          ),
        )}
        {error && (
          <p className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" busy={update.isPending}>
          Save
        </Button>
        {book.correctedFields.length > 0 && (
          <Button variant="ghost" className="w-full" onClick={restore} disabled={update.isPending}>
            Restore original details
          </Button>
        )}
      </form>
    </Sheet>
  )
}
