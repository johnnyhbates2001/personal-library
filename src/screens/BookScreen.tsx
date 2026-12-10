import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MAX_RATING, SPECIAL_TAG_LABEL, SPECIAL_TAGS, type BookDetail, type Copy, type ReadingPace, type SpecialCopy, type SpecialTag, type EditableEditionFields, type OwnerChoice, type ReadingStatus } from '../../shared/api'
import {
  useAddToLibrary,
  useBook,
  useChangeOwner,
  useLendCopy,
  useLoans,
  useMoveToLibrary,
  useRemoveCopy,
  useReturnLoan,
  useSeries,
  useSetProgress,
  useSetReadingDates,
  useSetRating,
  useSetStatus,
  useSetLocation,
  useSetSpecial,
  useToggleUpNext,
  useUpdateBook,
  useWishlist,
} from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { BookTags } from '../components/BookTags'
import { RelatedBooks } from '../components/RelatedBooks'
import { OwnerDot } from '../components/BookGrid'
import { Button, Chip, ConfirmSheet, ErrorNotice, IconButton, NavBar, PageSpinner, Segmented, Sheet, TextField } from '../components/ui'
import { BagIcon, CheckIcon, ChevronRightIcon, PencilIcon, PinIcon, RosetteIcon, PlusIcon, StarIcon, TrashIcon, UpNextIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { formatDate, languageName, STATUS_LABEL, timeSince } from '../lib/format'
import { OwnerPicker } from '../components/OwnerPicker'
import { LocationField } from '../components/LocationField'
import { BuyLinks } from '../components/BuyLinks'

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
        <ErrorNotice message={gone ? 'This book isn’t in your library or reading history any more.' : errorMessage(book.error)} onRetry={gone ? undefined : () => void book.refetch()} />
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

  // A book off the shelf that's only in your history: "Unread" takes it out of it.
  const leavesHistory = (status: ReadingStatus) => !owned && status === 'unread' && myRating === null && book.wishlistUserIds.length === 0
  const changeStatus = (status: ReadingStatus) =>
    setStatus.mutate(status, {
      onSuccess: () => {
        if (status === 'read' && inMyUpNext) toast.show('Marked as read and taken off Up Next')
        if (leavesHistory(status)) {
          toast.show('Taken out of your reading history')
          navigate(-1)
        }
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
        {edition.series && (
          <p className="mt-1.5 text-[15px] text-ink-muted">
            {edition.seriesNumber ? `Book ${edition.seriesNumber} of ` : 'Part of '}
            <span className="font-display italic">{edition.series}</span>
          </p>
        )}
      </section>

      <section className="space-y-3 px-5">
          {!owned && (
            <p className="text-center text-[14px] text-ink-muted">
              {myStatus === 'unread' && myRating === null ? 'Not on your shelf. Read it somewhere else?' : 'Not on your shelf · in your reading history'}
            </p>
          )}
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
              <p className="text-[13px] text-ink-faint">
                {myRating ? RATING_WORDS[myRating] : 'How did you like it?'}
              </p>
            </div>
          )}
          {mine && myStatus !== 'unread' && <ReadingDates book={book} startedAt={mine.startedAt} finishedAt={mine.finishedAt} read={myStatus === 'read'} />}
          {myStatus === 'reading' && <ProgressPanel book={book} page={mine?.progressPage ?? null} startedAt={mine?.startedAt ?? null} />}
          {owned && (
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
          )}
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
      {!owned && <NotOwnedPanel book={book} />}
      {!owned && <BuyLinks book={{ title: edition.title, authors: edition.authors, isbn13: edition.isbn13 }} />}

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
              {book.copies
                .filter((c) => c.loan)
                .map((c) => (
                  <span key={c.id} className="block truncate text-[14px] font-medium text-accent">
                    Lent to {c.loan!.borrower} · {timeSince(c.loan!.lentAt) === 'today' ? 'today' : `${timeSince(c.loan!.lentAt)} ago`}
                  </span>
                ))}
              <CopyPlaces copies={book.copies} nameOf={nameOf} />
              <CopySpecials copies={book.copies} nameOf={nameOf} />
            </span>
            <ChevronRightIcon className="size-5 text-ink-faint" />
          </button>
        </section>
      )}

      <BookTags book={book} />

      {edition.series && <SeriesStrip editionId={edition.id} />}
      <RelatedBooks key={edition.id} editionId={edition.id} />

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

// ─── Reading progress ────────────────────────────────────────────────────────────

/** The day a timestamp falls on, for a date input (in your time zone). */
const toDateInput = (ts: number | null) => {
  if (ts === null) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Midday on the chosen day, so the date doesn't shift between time zones. */
const fromDateInput = (value: string) => {
  const [y, m, d] = value.split('-').map(Number)
  return value ? new Date(y!, m! - 1, d!, 12).getTime() : null
}

/** "Started 3 Dec · Finished 9 Dec", with a way to fix them (e.g. for a book read years ago). */
function ReadingDates({ book, startedAt, finishedAt, read }: { book: BookDetail; startedAt: number | null; finishedAt: number | null; read: boolean }) {
  const [editing, setEditing] = useState(false)
  const parts = [startedAt && `Started ${formatDate(startedAt)}`, read && finishedAt && `Finished ${formatDate(finishedAt)}`].filter(Boolean)
  return (
    <>
      <button type="button" onClick={() => setEditing(true)} className="tap -mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 text-[14px] text-ink-muted">
        {parts.length ? parts.join(' · ') : 'When did you start?'}
        <PencilIcon className="size-4 text-accent" aria-label="Change dates" />
      </button>
      {editing && <DatesSheet book={book} startedAt={startedAt} finishedAt={finishedAt} read={read} onClose={() => setEditing(false)} />}
    </>
  )
}

function DatesSheet({ book, startedAt, finishedAt, read, onClose }: { book: BookDetail; startedAt: number | null; finishedAt: number | null; read: boolean; onClose: () => void }) {
  const toast = useToast()
  const save = useSetReadingDates(book.edition.id)
  const [start, setStart] = useState(toDateInput(startedAt))
  const [finish, setFinish] = useState(toDateInput(finishedAt))
  // Today, as of opening the sheet: the latest date the pickers offer.
  const [today] = useState(() => toDateInput(Date.now()))
  const problem = read && !finish ? 'Choose when you finished it.' : start && finish && start > finish ? 'The start can’t be after the finish.' : null
  return (
    <Sheet open onClose={onClose} title="Reading dates">
      <form
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (problem) return
          save.mutate(
            { startedAt: fromDateInput(start), ...(read ? { finishedAt: fromDateInput(finish) } : {}) },
            { onSuccess: onClose, onError: (err) => toast.show(errorMessage(err), { tone: 'error' }) },
          )
        }}
      >
        <TextField label="Started" type="date" value={start} max={finish || today} min="1900-01-01" onChange={(e) => setStart(e.target.value)} hint="Leave empty if you don’t remember." />
        {read && <TextField label="Finished" type="date" value={finish} max={today} min={start || '1900-01-01'} onChange={(e) => setFinish(e.target.value)} required />}
        {problem && (
          <p className="text-[15px] text-danger" role="alert">
            {problem}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!!problem} busy={save.isPending}>
          Save
        </Button>
      </form>
    </Sheet>
  )
}

/** When you'll likely finish, at your usual pace: from your page if you track it,
 *  else from when you started. */
function finishEstimate(pace: ReadingPace | null, total: number | null, page: number | null, startedAt: number | null): string | null {
  if (!pace || !total || pace.pagesPerDay <= 0) return null
  const day = 86_400_000
  const finish = page !== null ? Date.now() + (Math.max(0, total - page) / pace.pagesPerDay) * day : (startedAt ?? Date.now()) + (total / pace.pagesPerDay) * day
  const days = Math.round((finish - Date.now()) / day)
  const when = days <= 0 ? 'any day now' : days === 1 ? 'tomorrow' : days < 7 ? `in ${days} days` : `around ${formatDate(finish)}`
  return `At your usual ${Math.round(pace.pagesPerDay)} pages a day, you’ll finish ${when}.`
}

/** Optional: the page you're on. A quiet link until you use it. */
function ProgressPanel({ book, page, startedAt }: { book: BookDetail; page: number | null; startedAt: number | null }) {
  const { me } = useMe()
  const toast = useToast()
  const setProgress = useSetProgress(book.edition.id, me.id)
  const [editing, setEditing] = useState(false)
  const total = book.edition.pageCount
  const share = page !== null && total ? Math.min(1, page / total) : null
  const estimate = finishEstimate(book.myPace, total, page, startedAt)

  return (
    <>
      {estimate && <p className="text-center text-[14px] text-ink-muted">{estimate}</p>}
      {page === null ? (
        <button type="button" className="min-h-11 w-full text-center text-[15px] font-semibold text-accent" onClick={() => setEditing(true)}>
          Track your page (optional)
        </button>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="tap block w-full rounded-2xl bg-surface px-4 py-3 text-left shadow-card" aria-label={`On page ${page}${total ? ` of ${total}` : ''}. Change`}>
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-[15px] font-medium">
              Page {page.toLocaleString()}
              {total ? <span className="text-ink-muted"> of {total.toLocaleString()}</span> : null}
            </span>
            {share !== null && <span className="text-[14px] text-ink-muted">{Math.round(share * 100)}%</span>}
          </span>
          {share !== null && (
            <span className="mt-2 block h-2 overflow-hidden rounded-full bg-accent-tint" aria-hidden="true">
              <span className="block h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
            </span>
          )}
        </button>
      )}
      {editing && (
        <PageSheet
          initial={page}
          total={total}
          busy={setProgress.isPending}
          onClose={() => setEditing(false)}
          onSave={(next) =>
            setProgress.mutate(next, {
              onSuccess: () => setEditing(false),
              onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
            })
          }
        />
      )}
    </>
  )
}

function PageSheet({ initial, total, busy, onClose, onSave }: { initial: number | null; total: number | null; busy: boolean; onClose: () => void; onSave: (page: number | null) => void }) {
  const [value, setValue] = useState(initial === null ? '' : String(initial))
  const page = Number(value)
  const valid = value !== '' && Number.isInteger(page) && page >= 0 && page <= 50_000
  return (
    <Sheet open onClose={onClose} title="What page are you on?">
      <form
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) onSave(page)
        }}
      >
        <TextField label={total ? `Page (of ${total.toLocaleString()})` : 'Page'} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} autoFocus />
        {initial !== null && (
          <div className="flex flex-wrap gap-2">
            {[10, 25, 50].map((n) => (
              <button key={n} type="button" className="tap min-h-9 rounded-full bg-sunken px-3.5 text-[14px] font-medium" onClick={() => setValue(String((Number(value) || 0) + n))}>
                +{n}
              </button>
            ))}
          </div>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!valid} busy={busy}>
          Save
        </Button>
        {initial !== null && (
          <Button variant="ghost" className="w-full" onClick={() => onSave(null)} disabled={busy}>
            Stop tracking pages
          </Button>
        )}
      </form>
    </Sheet>
  )
}

// ─── Series ──────────────────────────────────────────────────────────────────────

/** The rest of the series: covers in order, with what you have and have read. */
function SeriesStrip({ editionId }: { editionId: string }) {
  const series = useSeries(editionId, true)
  const books = series.data?.books ?? []
  if (books.length < 2) return null
  return (
    <section className="mt-7">
      <h2 className="px-5 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">In this series</h2>
      <ul className="scroll-x mt-2 flex gap-3.5 px-5 pt-1 pb-2">
        {books.map((b, i) => {
          const here = b.editionId === editionId
          const to = b.editionId ? `/book/${b.editionId}` : b.workId ? `/add/work/${b.workId}` : `/add?q=${encodeURIComponent(b.title)}`
          const label = [
            b.position && `Book ${b.position}`,
            b.title,
            here ? 'this book' : b.myStatus === 'read' ? 'read' : b.myStatus === 'reading' ? 'reading' : b.owned ? 'on your shelf' : b.editionId ? 'in your household' : 'not in Folio',
          ]
            .filter(Boolean)
            .join(', ')
          const inner = (
            <>
              <div className={`relative ${here ? 'rounded-[6px] ring-2 ring-accent ring-offset-2 ring-offset-paper' : ''} ${!b.owned && !b.editionId ? 'opacity-60' : ''}`}>
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                {b.myStatus === 'read' && (
                  <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent shadow-card">
                    <CheckIcon className="size-3.5" strokeWidth={2.6} />
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[12px] font-semibold text-ink-faint">{b.position ? `Book ${b.position}` : '\u00a0'}</p>
              <p className="font-display line-clamp-2 text-[13px] leading-tight">{b.title}</p>
            </>
          )
          return (
            <li key={b.editionId ?? b.workId ?? i} className="w-[84px] shrink-0">
              {to && !here ? (
                <Link to={to} className="tap block" aria-label={label}>
                  {inner}
                </Link>
              ) : (
                <div aria-label={label} aria-current={here ? 'true' : undefined}>
                  {inner}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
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

/** For a book nobody in the household owns: on a wishlist, or in someone's reading history. */
function NotOwnedPanel({ book }: { book: BookDetail }) {
  const { me, nameOf } = useMe()
  const wishlist = useWishlist()
  const move = useMoveToLibrary()
  const toast = useToast()
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const myItem = wishlist.data?.mine.find((e) => e.edition.id === book.edition.id)
  const wishers = book.wishlistUserIds.filter((id) => id !== me.id)
  if (!myItem && !wishers.length) return <AddOwnedCopy book={book} />

  return (
    <section className="mx-5 mt-5 space-y-3 rounded-2xl bg-surface p-4 shadow-card">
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

/** A book from your reading history that's actually on the shelf after all. */
function AddOwnedCopy({ book }: { book: BookDetail }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const add = useAddToLibrary()
  if (!open) {
    return (
      <section className="mx-5 mt-4">
        <Button variant="ghost" icon={<PlusIcon />} className="w-full" onClick={() => setOpen(true)}>
          We own a copy
        </Button>
      </section>
    )
  }
  return (
    <section className="mx-5 mt-4 space-y-3 rounded-2xl bg-surface p-4 shadow-card">
      <p className="text-[15px] font-medium">Whose copy is it?</p>
      <OwnerPicker value={owner} onChange={setOwner} />
      <Button
        className="w-full"
        icon={<BagIcon />}
        busy={add.isPending}
        onClick={() =>
          add.mutate(
            { editionId: book.edition.id, owner },
            { onSuccess: () => toast.show('Added to your library'), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) },
          )
        }
      >
        Add to library
      </Button>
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
            {!copy.loan && <LocationControls book={book} copy={copy} />}
            <SpecialControls book={book} copy={copy} />
            <LoanControls book={book} copy={copy} />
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

/** Where the copies at home are, on the ownership row: one place, or each copy's. */
function CopyPlaces({ copies, nameOf }: { copies: Copy[]; nameOf: (id: string | null) => string }) {
  const home = copies.filter((c) => !c.loan)
  if (!home.length) return null
  const places = new Set(home.map((c) => c.location ?? ''))
  const line = (text: string, key: string, faint = false) => (
    <span key={key} className={`mt-0.5 flex items-center gap-1 text-[14px] ${faint ? 'text-ink-faint' : 'text-ink-muted'}`}>
      <PinIcon className="size-4 shrink-0" />
      <span className="truncate">{text}</span>
    </span>
  )
  if (places.size === 1) {
    const [only] = places
    return only ? line(only, 'one') : line('Add where it’s kept', 'none', true)
  }
  return <>{home.map((c) => line(`${c.ownerUserId === null ? 'Ours' : nameOf(c.ownerUserId)}: ${c.location ?? 'not set'}`, c.id, !c.location))}</>
}

/** Signed, first edition…: shown on the ownership row, with the note. */
function CopySpecials({ copies, nameOf }: { copies: Copy[]; nameOf: (id: string | null) => string }) {
  const special = copies.filter((c) => c.special)
  return (
    <>
      {special.map((c) => (
        <span key={c.id} className="mt-1 block">
          <span className="flex items-center gap-1 text-[14px] font-semibold text-brass">
            <RosetteIcon className="size-4 shrink-0" />
            <span className="truncate">
              {copies.length > 1 ? `${c.ownerUserId === null ? 'Ours' : nameOf(c.ownerUserId)}: ` : ''}
              {c.special!.tags.map((t) => SPECIAL_TAG_LABEL[t]).join(' · ') || 'Special copy'}
            </span>
          </span>
          {c.special!.note && <span className="mt-0.5 line-clamp-2 block text-[14px] text-ink-muted italic">{c.special!.note}</span>}
        </span>
      ))}
    </>
  )
}

/** Marking a copy as signed, a first edition… with an optional note. */
function SpecialControls({ book, copy }: { book: BookDetail; copy: Copy }) {
  const toast = useToast()
  const setSpecial = useSetSpecial(book.edition.id)
  const [editing, setEditing] = useState(false)
  const [tags, setTags] = useState<SpecialTag[]>([])
  const [note, setNote] = useState('')
  const save = (next: SpecialCopy) =>
    setSpecial.mutate({ copyId: copy.id, ...next }, { onSuccess: () => setEditing(false), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })

  if (!editing) {
    return (
      <div className="mt-1 flex min-h-11 items-center gap-2">
        <RosetteIcon className={`size-5 shrink-0 ${copy.special ? 'text-brass' : 'text-ink-faint'}`} />
        <span className={`min-w-0 flex-1 truncate text-[15px] ${copy.special ? 'font-medium' : 'text-ink-faint'}`}>
          {copy.special ? copy.special.tags.map((t) => SPECIAL_TAG_LABEL[t]).join(' · ') || copy.special.note : 'An ordinary copy'}
        </span>
        <Button
          variant="ghost"
          className="-mr-3 shrink-0"
          onClick={() => {
            setTags(copy.special?.tags ?? [])
            setNote(copy.special?.note ?? '')
            setEditing(true)
          }}
        >
          {copy.special ? 'Edit' : 'Mark special'}
        </Button>
      </div>
    )
  }
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        save({ tags, note: note.trim() || null })
      }}
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="What makes it special">
        {SPECIAL_TAGS.map((t) => (
          <Chip key={t} active={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>
            {SPECIAL_TAG_LABEL[t]}
          </Chip>
        ))}
      </div>
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Signed at Hay Festival, 2019" />
      <div className="flex gap-2">
        {copy.special ? (
          <Button variant="secondary" className="flex-1" disabled={setSpecial.isPending} onClick={() => save({ tags: [], note: null })}>
            Not special
          </Button>
        ) : (
          <Button variant="secondary" className="flex-1" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="flex-1" busy={setSpecial.isPending} disabled={!tags.length && !note.trim()}>
          Save
        </Button>
      </div>
    </form>
  )
}

/** Where a copy is kept. Anyone in the household can set it, whoever owns the copy. */
function LocationControls({ book, copy }: { book: BookDetail; copy: Copy }) {
  const toast = useToast()
  const setLocation = useSetLocation(book.edition.id)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(copy.location ?? '')
  const save = (location: string | null) =>
    setLocation.mutate(
      { copyId: copy.id, location },
      {
        onSuccess: () => setEditing(false),
        onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
      },
    )

  if (!editing) {
    return (
      <div className="mt-3 flex min-h-11 items-center gap-2">
        <PinIcon className={`size-5 shrink-0 ${copy.location ? 'text-ink-muted' : 'text-ink-faint'}`} />
        <span className={`min-w-0 flex-1 truncate text-[15px] ${copy.location ? 'font-medium' : 'text-ink-faint'}`}>{copy.location ?? 'Not sure where it is'}</span>
        <Button
          variant="ghost"
          className="-mr-3 shrink-0"
          onClick={() => {
            setValue(copy.location ?? '')
            setEditing(true)
          }}
        >
          {copy.location ? 'Move' : 'Set place'}
        </Button>
      </div>
    )
  }
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        save(value.trim() || null)
      }}
    >
      <LocationField value={value} onChange={setValue} autoFocus />
      <div className="flex gap-2">
        {copy.location ? (
          <Button variant="secondary" className="flex-1" onClick={() => save(null)} disabled={setLocation.isPending}>
            Clear
          </Button>
        ) : (
          <Button variant="secondary" className="flex-1" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="flex-1" busy={setLocation.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

/** Lent out to a friend: who has it and since when. Anyone in the household can lend or take back. */
function LoanControls({ book, copy }: { book: BookDetail; copy: Copy }) {
  const toast = useToast()
  const lend = useLendCopy(book.edition.id)
  const giveBack = useReturnLoan(book.edition.id)
  const loans = useLoans()
  const [form, setForm] = useState(false)
  const [borrower, setBorrower] = useState('')
  const [note, setNote] = useState('')
  const listId = `borrowers-${copy.id}`

  if (copy.loan) {
    return (
      <div className="mt-3 flex items-center gap-3 rounded-xl bg-accent-tint px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">Lent to {copy.loan.borrower}</p>
          <p className="truncate text-[13px] text-ink-muted">
            {formatDate(copy.loan.lentAt)} · {timeSince(copy.loan.lentAt) === 'today' ? 'today' : `${timeSince(copy.loan.lentAt)} ago`}
            {copy.loan.note ? ` · ${copy.loan.note}` : ''}
          </p>
        </div>
        <Button
          variant="secondary"
          className="min-h-10 shrink-0 !px-3 text-[14px]"
          busy={giveBack.isPending}
          onClick={() =>
            giveBack.mutate(copy.loan!.id, {
              onSuccess: () => toast.show(`Welcome back, ${book.edition.title}`),
              onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
            })
          }
        >
          Returned
        </Button>
      </div>
    )
  }
  if (!form) {
    return (
      <Button variant="ghost" className="mt-2 -ml-3" onClick={() => setForm(true)}>
        Lend it to someone
      </Button>
    )
  }
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!borrower.trim()) return
        lend.mutate(
          { copyId: copy.id, borrower: borrower.trim(), note: note.trim() || null },
          {
            onSuccess: () => {
              setForm(false)
              toast.show(`Lent to ${borrower.trim()}`)
            },
            onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
          },
        )
      }}
    >
      <TextField label="Who’s borrowing it?" value={borrower} onChange={(e) => setBorrower(e.target.value)} list={listId} autoComplete="off" maxLength={80} autoFocus />
      <datalist id={listId}>
        {loans.data?.borrowers.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      {!!loans.data?.borrowers.length && (
        <div className="scroll-x -mx-1 flex gap-2 px-1">
          {loans.data.borrowers.slice(0, 6).map((b) => (
            <button key={b} type="button" onClick={() => setBorrower(b)} className="tap min-h-9 shrink-0 rounded-full bg-sunken px-3.5 text-[14px] font-medium">
              {b}
            </button>
          ))}
        </div>
      )}
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Back after the holidays" />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setForm(false)}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" busy={lend.isPending} disabled={!borrower.trim()}>
          Lend
        </Button>
      </div>
    </form>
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
          ? 'It will be taken off your shelf and out of Up Next. What you’ve read and rated stays in your reading history.'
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

const EDIT_FIELDS: { key: keyof EditableEditionFields; label: string; multiline?: boolean; inputMode?: 'numeric' | 'decimal' | 'url' }[] = [
  { key: 'title', label: 'Title' },
  { key: 'subtitle', label: 'Subtitle' },
  { key: 'authors', label: 'Authors' },
  { key: 'publisher', label: 'Publisher' },
  { key: 'publishedDate', label: 'Published' },
  { key: 'pageCount', label: 'Pages', inputMode: 'numeric' },
  { key: 'editionName', label: 'Edition' },
  { key: 'series', label: 'Series' },
  { key: 'seriesNumber', label: 'Number in series', inputMode: 'decimal' },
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
