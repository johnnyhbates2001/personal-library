import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { DUR, EASE, flipSnapshot, navKind, popElement, reducedMotion, shakeElement } from '../lib/motion'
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
  useShelveCopy,
  useShelves,
  useSetSpecial,
  useReread,
  useToggleUpNext,
  useUpdateBook,
  useWishlist,
} from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { StarRating } from '../components/StarRating'
import { celebrate } from '../components/Celebrate'
import { BookTags } from '../components/BookTags'
import { RelatedBooks } from '../components/RelatedBooks'
import { OwnerDot } from '../components/BookGrid'
import { Button, Chip, Collapse, ConfirmSheet, ErrorNotice, IconButton, NavBar, Segmented, Sheet, TextField } from '../components/ui'
import { useSpineColour } from '../lib/useSpineColour'
import { CLOTH, hash } from '../lib/cloth'
import { BagIcon, CheckIcon, HandoffIcon, PencilIcon, PeopleIcon, PinIcon, RosetteIcon, PlusIcon, ShelfIcon, StarIcon, TrashIcon, ChevronRightIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { formatDate, languageName, STATUS_LABEL, timeSince } from '../lib/format'
import { OwnerPicker } from '../components/OwnerPicker'
import { LocationField } from '../components/LocationField'
import { ShelfPicker } from '../components/ShelfPicker'
import { BuyLinks } from '../components/BuyLinks'
import { ReadingSessions } from '../components/ReadingSessions'
import { BookNotes } from '../components/BookNotes'
import { LinkBookCard } from '../components/LinkBook'
import { BorrowingPanel } from '../components/Borrowing'
import { SuggestBook } from '../components/SuggestBook'

export function BookScreen() {
  const { editionId = '' } = useParams()
  const book = useBook(editionId)

  if (book.isPending) return <BookSkeleton editionId={editionId} />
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

/**
 * While the book loads: its cover and title from what's already on the phone (the
 * shelf you tapped it on), so a cover flight has somewhere to land, and the rest as a
 * shimmer.
 */
function BookSkeleton({ editionId }: { editionId: string }) {
  const queryClient = useQueryClient()
  const [known] = useState(() => findCachedBook(queryClient, editionId))
  const [flew] = useState(() => {
    skeletonShownFor = editionId
    return navKind() === 'hero'
  })
  return (
    <main className="pb-16" aria-busy="true">
      <NavBar />
      <section className="relative isolate -mt-14 flex flex-col items-center overflow-x-clip px-6 pt-16 text-center">
        <div className={`w-[172px] ${known ? 'vt-hero' : ''} ${flew ? '' : 'anim-lift'}`}>
          {known ? (
            <div className="[&>div]:shadow-[inset_6px_0_0_rgb(0_0_0/0.2),0_40px_60px_-20px_rgb(0_0_0/0.9)]">
              <BookCover title={known.title} authors={known.authors} coverUrl={known.coverUrl} size="L" eager />
            </div>
          ) : (
            <div className="skeleton aspect-[2/3] rounded-[4px_8px_8px_4px]" />
          )}
        </div>
        {known ? (
          <>
            <h1 className="font-display mt-7 text-[32px] leading-[1.08] font-[350] tracking-[-0.01em] text-balance">{known.title}</h1>
            {known.authors && <p className="mt-2 text-[15px] text-ink-soft">{known.authors}</p>}
          </>
        ) : (
          <>
            <div className="skeleton mt-7 h-8 w-3/5 rounded" />
            <div className="skeleton mt-3 h-4 w-2/5 rounded" />
          </>
        )}
      </section>
      {/* Inline delay: the anim-* classes sit outside Tailwind's layers, so its delay utility wouldn't apply. */}
      <div className="anim-fade mx-5 mt-7 space-y-3" style={{ animationDelay: '150ms' }}>
        <div className="skeleton h-[52px] rounded-2xl" />
        <div className="skeleton h-28 rounded-[20px]" />
        <div className="skeleton h-20 rounded-[20px]" />
      </div>
    </main>
  )
}

/** The book whose skeleton was just shown: its cover has already made its entrance. */
let skeletonShownFor: string | null = null

/** A book's title, authors and cover from any list already loaded (library, Up Next, wishlist...). */
function findCachedBook(queryClient: QueryClient, editionId: string): { title: string; authors: string | null; coverUrl: string | null } | null {
  let found: { title: string; authors: string | null; coverUrl: string | null } | null = null
  const visit = (value: unknown, depth: number) => {
    if (found || depth > 6 || !value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const v of value) visit(v, depth + 1)
      return
    }
    const o = value as Record<string, unknown>
    if (o.editionId === editionId && typeof o.title === 'string' && 'coverUrl' in o) {
      found = { title: o.title, authors: (o.authors as string | null) ?? null, coverUrl: (o.coverUrl as string | null) ?? null }
      return
    }
    for (const v of Object.values(o)) visit(v, depth + 1)
  }
  for (const key of [['library'], ['upNext'], ['wishlist'], ['stats'], ['recommendations'], ['loans'], ['tags'], ['shelves'], ['series']]) {
    for (const [, data] of queryClient.getQueriesData({ queryKey: key })) visit(data, 0)
    if (found) break
  }
  return found
}

function BookView({ book }: { book: BookDetail }) {
  const { me, others, nameOf } = useMe()
  // The cover already arrived (by flight, or in the loading skeleton): no second entrance.
  const [flew] = useState(() => navKind() === 'hero' || skeletonShownFor === book.edition.id)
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
  // Opened from the tidy-up list (?edit=1): straight to the details form.
  const [editing, setEditing] = useState(() => owned && new URLSearchParams(window.location.search).get('edit') === '1')
  const [managingCopies, setManagingCopies] = useState(false)
  const [removing, setRemoving] = useState<Copy | null>(null)
  // You can remove your own copies and shared ones, not your housemate's.
  const removable = book.copies.filter((c) => canManageCopy(c, me.id))

  // The status control and the panel under it: shaken when a change doesn't go through.
  const statusArea = useRef<HTMLDivElement>(null)
  // The panel that depends on your status. When the status changes, it glides from its
  // old height to the new one (and the new panel rises in), so the page below doesn't jump.
  const statusPanel = useRef<HTMLDivElement>(null)
  const heightBefore = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = statusPanel.current
    const was = heightBefore.current
    heightBefore.current = null
    if (!el || was === null || reducedMotion()) return
    const now = el.offsetHeight
    if (Math.abs(now - was) < 1) return
    el.animate([{ height: `${was}px`, overflow: 'hidden' }, { height: `${now}px`, overflow: 'hidden' }], { duration: DUR.base, easing: EASE.nav })
  }, [myStatus])
  const fail = (e: unknown) => {
    shakeElement(statusArea.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  const rate = (rating: number) => setRating.mutate(rating === myRating ? null : rating, { onError: fail })
  const upNextMark = useRef<HTMLSpanElement>(null)

  // A book off the shelf that's only in your history: "Unread" takes it out of it.
  const leavesHistory = (status: ReadingStatus) => !owned && status === 'unread' && myRating === null && book.wishlistUserIds.length === 0
  const changeStatus = (status: ReadingStatus) => {
    heightBefore.current = statusPanel.current?.offsetHeight ?? null
    setStatus.mutate(status, {
      onSuccess: (updated) => {
        if (status === 'read' && myStatus !== 'read') celebrate({ editionId: edition.id, title: edition.title, authors: edition.authors, coverUrl: edition.coverUrl, rating: myRating })
        if (updated.pastReads.length > book.pastReads.length) toast.show('Reading it again. Your earlier read is kept.')
        if (status === 'read' && inMyUpNext) toast.show('Marked as read and taken off Up Next')
        if (status === 'did_not_finish') toast.show(inMyUpNext ? 'Marked as not finished and taken off Up Next' : 'Marked as not finished')
        if (status === 'paused') toast.show('Paused. It waits on Up Next.')
        if (leavesHistory(status)) {
          toast.show('Taken out of your reading history')
          navigate(-1)
        }
      },
      onError: (e) => {
        heightBefore.current = null
        fail(e)
      },
    })
  }

  const housemateReaders = book.readers.filter((r) => r.userId !== me.id && (r.status !== 'unread' || r.rating))

  return (
    <main className="pb-16">
      <NavBar
        compactTitle={edition.title}
        right={
          owned && (
            <IconButton raised label="Edit details" onClick={() => setEditing(true)} className="glass-raised">
              <PencilIcon />
            </IconButton>
          )
        }
      />

      {/* Hero: the cover, lit from behind in its own colour. */}
      <section className="relative isolate -mt-14 flex flex-col items-center overflow-x-clip px-6 pt-16 text-center">
        <CoverGlow coverUrl={edition.coverUrl} title={edition.title} />
        <div className={`vt-hero w-[172px] [&>div]:shadow-[inset_6px_0_0_rgb(0_0_0/0.2),0_40px_60px_-20px_rgb(0_0_0/0.9)] ${flew ? '' : 'anim-lift'}`}>
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} size="L" eager />
        </div>
        <h1 className="font-display anim-rise mt-7 text-[32px] leading-[1.08] font-[350] tracking-[-0.01em] text-balance">{edition.title}</h1>
        {edition.subtitle && <p className="font-display mt-1.5 text-[17px] text-ink-muted italic text-balance">{edition.subtitle}</p>}
        {book.authorLinks.length > 0 ? (
          <p className="mt-2 text-[15px] text-ink-soft">
            {book.authorLinks.map((a, i) => (
              <Fragment key={a.id}>
                {i > 0 && ', '}
                <Link to={`/author/${a.id}`} className="underline decoration-line-strong underline-offset-4">
                  {a.name}
                </Link>
              </Fragment>
            ))}
          </p>
        ) : (
          edition.authors && <p className="mt-2 text-[15px] text-ink-soft">{edition.authors}</p>
        )}
        {edition.series && (
          <a href="#series" className="font-display mt-1.5 min-h-6 text-[15px] text-accent italic">
            {edition.seriesNumber ? `Book ${edition.seriesNumber} of ` : 'Part of '}
            {edition.series}
          </a>
        )}
      </section>

      <section aria-label="Your reading" className="mx-5 mt-7">
        {!owned && (
          <p className="mb-3 text-center text-[13px] text-ink-muted">
            {myStatus === 'unread' && myRating === null ? 'Not on your shelf. Read it somewhere else?' : 'Not on your shelf · in your reading history'}
          </p>
        )}
        <div ref={statusArea}>
          <Segmented<ReadingStatus>
            label="Your status"
            tone="accent"
            value={myStatus}
            onChange={changeStatus}
            options={(['unread', 'reading', 'read'] as const).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />

          {/* flow-root keeps the panels' top margin inside, so the height glide measures it. */}
          <div ref={statusPanel} className="flow-root">
            {myStatus === 'reading' && (
              <div className="anim-rise mt-3.5 rounded-[20px] bg-surface p-[18px]">
                <RereadNote book={book} />
                <ProgressPanel book={book} page={mine?.progressPage ?? null} startedAt={mine?.startedAt ?? null} />
                <ReadingDates book={book} startedAt={mine?.startedAt ?? null} finishedAt={null} read={false} />
                <ReadingSessions book={book} reading />
                <div className="mt-3 flex gap-2 border-t border-line pt-3">
                  <Button variant="secondary" size="sm" className="flex-1" disabled={setStatus.isPending} onClick={() => changeStatus('paused')}>
                    Pause for now
                  </Button>
                  <Button variant="secondary" size="sm" className="flex-1" disabled={setStatus.isPending} onClick={() => changeStatus('did_not_finish')}>
                    Didn’t finish
                  </Button>
                </div>
              </div>
            )}
            {myStatus === 'paused' && (
              <div className="anim-rise mt-3.5 rounded-[20px] bg-surface p-[18px]">
                <p className="font-display text-[20px]">Paused</p>
                <RereadNote book={book} />
                <p className="mt-1 text-[14px] text-ink-soft">
                  {mine?.progressPage ? `You stopped on page ${mine.progressPage}${book.edition.pageCount ? ` of ${book.edition.pageCount}` : ''}. ` : ''}
                  It waits under Paused on Up Next until you pick it up again.
                </p>
                <ReadingDates book={book} startedAt={mine?.startedAt ?? null} finishedAt={null} read={false} />
                <div className="mt-3 flex gap-2">
                  <Button size="sm" className="flex-1" busy={setStatus.isPending} onClick={() => changeStatus('reading')}>
                    Carry on reading
                  </Button>
                  <Button variant="secondary" size="sm" className="flex-1" disabled={setStatus.isPending} onClick={() => changeStatus('did_not_finish')}>
                    Didn’t finish
                  </Button>
                </div>
                <ReadingSessions book={book} reading={false} />
              </div>
            )}
            {myStatus === 'did_not_finish' && (
              <div className="anim-rise mt-3.5 flex flex-col items-center rounded-[20px] bg-surface p-[18px] text-center">
                <p className="font-display text-[20px]">You didn’t finish this</p>
                <RereadNote book={book} />
                <p className="mt-1 text-[14px] text-ink-soft">
                  {mine?.progressPage ? `You got to page ${mine.progressPage}. ` : ''}It isn’t counted as read, and Discover suggests fewer books like it.
                </p>
                <StarRating value={myRating} onChange={rate} />
                <ReadingDates book={book} startedAt={mine?.startedAt ?? null} finishedAt={mine?.finishedAt ?? null} read stopped />
                <Button variant="secondary" size="sm" className="mt-3" busy={setStatus.isPending} onClick={() => changeStatus('reading')}>
                  Pick it up again
                </Button>
                <ReadingSessions book={book} reading={false} />
              </div>
            )}
            {myStatus === 'read' && (
              <div className="anim-rise mt-3.5 flex flex-col items-center rounded-[20px] bg-surface p-[18px] text-center">
                {/* Tapping your current rating again clears it. */}
                <StarRating value={myRating} onChange={rate} />
                <p className="font-display mt-1.5 text-[17px] text-accent italic">{myRating ? RATING_WORDS[myRating] : 'How did you like it?'}</p>
                <ReadingDates book={book} startedAt={mine?.startedAt ?? null} finishedAt={mine?.finishedAt ?? null} read />
                <EarlierReads book={book} />
                <ReadingSessions book={book} reading={false} />
              </div>
            )}
            {myStatus === 'unread' && myRating !== null && (
              <div className="anim-rise mt-3.5 flex flex-col items-center rounded-[20px] bg-surface p-[18px]">
                <StarRating value={myRating} onChange={rate} />
                <p className="font-display mt-1.5 text-[17px] text-accent italic">{RATING_WORDS[myRating]}</p>
              </div>
            )}
            {myStatus === 'unread' && myRating === null && owned && (
              <p className="anim-rise mx-1 mt-3.5 text-[13px] text-ink-muted">Not started. Choose Reading when you open it and Folio will note the date.</p>
            )}
          </div>
        </div>

        {owned && (
          <button
            type="button"
            aria-pressed={inMyUpNext}
            disabled={toggleUpNext.isPending}
            onClick={(e) => {
              const button = e.currentTarget
              toggleUpNext.mutate(
                { editionId: edition.id, add: !inMyUpNext },
                {
                  onSuccess: () => {
                    popElement(upNextMark.current)
                    toast.show(inMyUpNext ? 'Removed from Up Next' : 'Added to Up Next')
                  },
                  onError: (err) => {
                    shakeElement(button)
                    toast.show(errorMessage(err), { tone: 'error' })
                  },
                },
              )
            }}
            className="tap mt-3 flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-line px-4 text-left disabled:opacity-60"
          >
            <span ref={upNextMark} className={`flex size-[26px] shrink-0 items-center justify-center rounded-full transition-colors ${inMyUpNext ? 'bg-accent text-accent-ink' : 'border border-line-strong text-ink-muted'}`}>
              {inMyUpNext ? <CheckIcon className="size-3.5" strokeWidth={3} /> : <PlusIcon className="size-3.5" strokeWidth={2.4} />}
            </span>
            <span className="flex-1 text-[15px]">{inMyUpNext ? 'In your Up Next' : 'Add to your Up Next'}</span>
            {inMyUpNext && <span className="text-[13px] text-ink-muted">Remove</span>}
          </button>
        )}

        <div className="stagger">
          {housemateReaders.map((r, i) => (
            <div key={r.userId} className="mt-3 flex items-center gap-3 px-1" style={{ ['--i' as string]: i }}>
              <OwnerDot userId={r.userId} size="md" />
              <p className="text-[14px] text-ink-soft">
                {nameOf(r.userId)}{' '}
                {r.status === 'read'
                  ? 'has read this'
                  : r.status === 'reading'
                    ? `is reading this${r.progressPage ? `, on page ${r.progressPage}${buddyGap(r.progressPage, myStatus === 'reading' ? (mine?.progressPage ?? null) : null)}` : ''}`
                    : r.status === 'paused'
                      ? 'has paused this'
                      : r.status === 'did_not_finish'
                        ? 'didn’t finish this'
                        : ''}
                {r.rating ? (
                  <>
                    {r.status !== 'unread' && ' and '}rated it <Stars value={r.rating} />
                  </>
                ) : null}
              </p>
            </div>
          ))}
        </div>
        <SuggestBook book={book} />
      </section>
      <BorrowingPanel book={book} owned={owned} />
      {!owned && <NotOwnedPanel book={book} />}
      {!owned && <BuyLinks book={{ title: edition.title, authors: edition.authors, isbn13: edition.isbn13 }} />}

      {owned && (
        <section aria-labelledby="copy-h" className="anim-rise mx-5 mt-[30px] rounded-[20px] bg-surface p-[18px]">
          <div className="flex items-center justify-between">
            <h2 id="copy-h" className="eyebrow">
              {others.length ? 'On our shelf' : 'On your shelf'}
            </h2>
            <button type="button" onClick={() => setManagingCopies(true)} className="tap -my-2 min-h-11 text-[13px] text-accent">
              {book.copies.length > 1 ? 'Manage copies' : 'Manage copy'}
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-[24px_1fr] items-start gap-x-2.5 gap-y-3 text-[15px]">
            <dt aria-label="Owner" className="pt-px text-ink-muted">
              <PeopleIcon className="size-5" strokeWidth={1.6} />
            </dt>
            <dd>{ownershipSummary(book.copies, nameOf)}</dd>
            {book.copies
              .filter((c) => c.loan)
              .map((c) => (
                <Fragment key={c.id}>
                  <dt aria-label="Lent out" className="pt-px text-accent">
                    <HandoffIcon className="size-5" strokeWidth={1.6} />
                  </dt>
                  <dd className="text-accent">
                    Lent to {c.loan!.borrower}
                    <span className="text-ink-muted"> · {timeSince(c.loan!.lentAt) === 'today' ? 'today' : `${timeSince(c.loan!.lentAt)} ago`}</span>
                  </dd>
                </Fragment>
              ))}
            <CopyPlaces copies={book.copies} nameOf={nameOf} />
            <CopySpecials copies={book.copies} nameOf={nameOf} />
          </dl>
        </section>
      )}

      <BookTags book={book} />
      <BookNotes book={book} />
      <LinkBookCard book={book} startOpen={new URLSearchParams(window.location.search).get('link') === '1'} />

      {edition.series && <SeriesStrip editionId={edition.id} />}
      <RelatedBooks key={edition.id} editionId={edition.id} />

      <Details book={book} />

      {removable.length > 0 && (
        <section className="mx-5 mt-8">
          <Button
            variant="ghost"
            size="lg"
            className="w-full bg-danger-tint !font-normal !text-danger"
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

/** Buddy reading: how far ahead or behind your housemate is, when you're both tracking pages. */
function buddyGap(theirs: number, mine: number | null): string {
  if (mine === null || mine === 0) return ''
  const gap = theirs - mine
  if (Math.abs(gap) < 3) return ', level with you'
  return `, ${Math.abs(gap)} pages ${gap > 0 ? 'ahead of' : 'behind'} you`
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const ordinal = (n: number) => ORDINALS[n - 1] ?? `${n}th`

/** While re-reading: which read this is, and a way back if you didn't mean to start again. */
function RereadNote({ book }: { book: BookDetail }) {
  const toast = useToast()
  const reread = useReread(book.edition.id)
  if (!book.pastReads.length) return null
  const last = book.pastReads.find((r) => r.finishedAt !== null)
  return (
    <p className="mb-2 text-[13px] text-ink-muted">
      Your {ordinal(book.pastReads.length + 1)} read{last ? ` · last finished ${formatDate(last.finishedAt!)}` : ''} ·{' '}
      <button
        type="button"
        disabled={reread.isPending}
        className="-my-3 min-h-11 text-accent disabled:opacity-60"
        onClick={(e) => {
          const button = e.currentTarget
          reread.mutate(
            { kind: 'cancel' },
            {
              onSuccess: () => toast.show('Back to your earlier read'),
              onError: (err) => {
                shakeElement(button)
                toast.show(errorMessage(err), { tone: 'error' })
              },
            },
          )
        }}
      >
        Not re-reading after all
      </button>
    </p>
  )
}

/** A finished book: earlier reads, "Read it again", and adding a read from before Folio. */
function EarlierReads({ book }: { book: BookDetail }) {
  const toast = useToast()
  const reread = useReread(book.edition.id)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // A read taken out: the others glide up into its place.
  const list = useRef<HTMLUListElement>(null)
  const glide = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    glide.current?.()
    glide.current = null
  }, [book.pastReads])
  const fail = (e: unknown) => {
    glide.current = null
    shakeElement(box.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  return (
    <div ref={box} className="mt-3 w-full border-t border-line pt-3 text-left">
      {book.pastReads.length > 0 && (
        <>
          <p className="eyebrow">Read {book.pastReads.length + 1} times · earlier reads</p>
          <ul ref={list} className="stagger mt-1.5 divide-y divide-line">
            {book.pastReads.map((r, i) => (
              <li key={r.id} data-flip={r.id} className="flex min-h-11 items-center gap-2 text-[14px]" style={{ ['--i' as string]: i }}>
                <span className="flex-1 text-ink-soft">
                  {r.finishedAt ? `Finished ${formatDate(r.finishedAt)}` : 'Some time ago'}
                  {r.startedAt ? <span className="text-ink-faint"> · started {formatDate(r.startedAt)}</span> : null}
                </span>
                {r.rating ? <Stars value={r.rating} /> : null}
                <IconButton label="Remove this read" onClick={() => setRemoving(r.id)}>
                  <TrashIcon className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-2 flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          busy={reread.isPending && reread.variables?.kind === 'start'}
          onClick={() => reread.mutate({ kind: 'start' }, { onSuccess: () => toast.show('Reading it again. Your earlier read is kept.'), onError: fail })}
        >
          Read it again
        </Button>
        <Button variant="secondary" size="sm" className="flex-1" onClick={() => setAdding(true)}>
          Add an earlier read
        </Button>
      </div>
      {adding && <EarlierReadSheet book={book} onClose={() => setAdding(false)} />}
      <ConfirmSheet
        open={removing !== null}
        title="Remove this read?"
        message="It comes out of your reading history and Year in Books. Your current read stays."
        confirmLabel="Remove read"
        busy={reread.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          glide.current = flipSnapshot(list.current)
          reread.mutate({ kind: 'delete', readId: removing! }, { onSuccess: () => setRemoving(null), onError: fail })
        }}
      />
    </div>
  )
}

function EarlierReadSheet({ book, onClose }: { book: BookDetail; onClose: () => void }) {
  const toast = useToast()
  const reread = useReread(book.edition.id)
  const [start, setStart] = useState('')
  const [finish, setFinish] = useState('')
  const [rating, setRating] = useState<number | null>(null)
  const [today] = useState(() => toDateInput(Date.now()))
  const problem = start && finish && start > finish ? 'The start can’t be after the finish.' : null
  const form = useRef<HTMLFormElement>(null)
  return (
    <Sheet open onClose={onClose} title="An earlier read">
      <form
        ref={form}
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (problem) return
          reread.mutate(
            { kind: 'add', read: { startedAt: fromDateInput(start), finishedAt: fromDateInput(finish), rating } },
            {
              onSuccess: () => {
                toast.show('Earlier read added')
                onClose()
              },
              onError: (err) => {
                shakeElement(form.current)
                toast.show(errorMessage(err), { tone: 'error' })
              },
            },
          )
        }}
      >
        <p className="text-[14px] text-ink-soft">A time you read this before, perhaps long before Folio. It counts in Year in Books when it has a finish date.</p>
        <TextField label="Started" type="date" value={start} max={finish || today} min="1900-01-01" onChange={(e) => setStart(e.target.value)} hint="Optional" />
        <TextField label="Finished" type="date" value={finish} max={today} min={start || '1900-01-01'} onChange={(e) => setFinish(e.target.value)} hint="Optional" />
        <div className="flex flex-col items-center">
          <StarRating value={rating} onChange={(n) => setRating(n === rating ? null : n)} />
          <p className="text-[12px] text-ink-faint">How you rated it then (optional)</p>
        </div>
        {problem && (
          <p className="text-[15px] text-danger" role="alert">
            {problem}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!!problem} busy={reread.isPending}>
          Add read
        </Button>
      </form>
    </Sheet>
  )
}

/** "Started 3 Dec · Finished 9 Dec · Edit", with a way to fix them (e.g. for a book read years ago). */
function ReadingDates({
  book,
  startedAt,
  finishedAt,
  read,
  stopped = false,
}: {
  book: BookDetail
  startedAt: number | null
  finishedAt: number | null
  read: boolean
  /** Did not finish: the end date is when you stopped. */
  stopped?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const parts = [startedAt && `Started ${formatDate(startedAt)}`, read && finishedAt && `${stopped ? 'Stopped' : 'Finished'} ${formatDate(finishedAt)}`].filter(Boolean)
  return (
    <>
      <p className="mt-2.5 text-[12px] text-ink-faint">
        {parts.length ? `${parts.join(' · ')} · ` : ''}
        <button type="button" onClick={() => setEditing(true)} className="-my-3 min-h-11 text-accent">
          {parts.length ? (read ? 'Edit' : 'Edit dates') : 'When did you start?'}
        </button>
      </p>
      {editing && <DatesSheet book={book} startedAt={startedAt} finishedAt={finishedAt} read={read} stopped={stopped} onClose={() => setEditing(false)} />}
    </>
  )
}

function DatesSheet({
  book,
  startedAt,
  finishedAt,
  read,
  stopped = false,
  onClose,
}: {
  book: BookDetail
  startedAt: number | null
  finishedAt: number | null
  read: boolean
  stopped?: boolean
  onClose: () => void
}) {
  const toast = useToast()
  const save = useSetReadingDates(book.edition.id)
  const [start, setStart] = useState(toDateInput(startedAt))
  const [finish, setFinish] = useState(toDateInput(finishedAt))
  // Today, as of opening the sheet: the latest date the pickers offer.
  const [today] = useState(() => toDateInput(Date.now()))
  const problem = read && !finish ? (stopped ? 'Choose when you stopped.' : 'Choose when you finished it.') : start && finish && start > finish ? 'The start can’t be after the finish.' : null
  const form = useRef<HTMLFormElement>(null)
  return (
    <Sheet open onClose={onClose} title="Reading dates">
      <form
        ref={form}
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (problem) return
          save.mutate(
            { startedAt: fromDateInput(start), ...(read ? { finishedAt: fromDateInput(finish) } : {}) },
            {
              onSuccess: onClose,
              onError: (err) => {
                shakeElement(form.current)
                toast.show(errorMessage(err), { tone: 'error' })
              },
            },
          )
        }}
      >
        <TextField label="Started" type="date" value={start} max={finish || today} min="1900-01-01" onChange={(e) => setStart(e.target.value)} hint="Leave empty if you don’t remember." />
        {read && <TextField label={stopped ? 'Stopped' : 'Finished'} type="date" value={finish} max={today} min={start || '1900-01-01'} onChange={(e) => setFinish(e.target.value)} required />}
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
  const rate = `${Math.round(pace.pagesPerDay)} ${Math.round(pace.pagesPerDay) === 1 ? 'page' : 'pages'} a day`
  return pace.basis === 'sessions' ? `At your recent ${rate}, you’ll finish ${when}.` : `At your usual ${rate}, you’ll finish ${when}.`
}

/** The page you're on, with quick nudges forward, and when you'll likely finish. */
function ProgressPanel({ book, page, startedAt }: { book: BookDetail; page: number | null; startedAt: number | null }) {
  const { me } = useMe()
  const toast = useToast()
  const setProgress = useSetProgress(book.edition.id, me.id)
  const [editing, setEditing] = useState(false)
  const total = book.edition.pageCount
  const share = page !== null && total ? Math.min(1, page / total) : null
  const estimate = finishEstimate(book.myPace, total, page, startedAt)
  const pageLine = useRef<HTMLParagraphElement>(null)
  const nudges = useRef<HTMLDivElement>(null)
  const save = (next: number | null) =>
    setProgress.mutate(next, {
      onSuccess: () => {
        setEditing(false)
        popElement(pageLine.current)
      },
      onError: (e) => {
        shakeElement(nudges.current)
        toast.show(errorMessage(e), { tone: 'error' })
      },
    })

  return (
    <>
      {page === null ? (
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-[22px]">Reading</p>
          <Button variant="solid" size="sm" onClick={() => setEditing(true)}>
            Track your page
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <p ref={pageLine} className="font-display origin-left text-[22px]">
              Page {page.toLocaleString()}
              {total ? <span className="text-[15px] text-ink-muted"> of {total.toLocaleString()}</span> : null}
            </p>
            {share !== null && <p className="text-[13px] font-semibold text-accent">{Math.round(share * 100)}%</p>}
          </div>
          {share !== null && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
              {/* Grows from nothing when it first shows, then glides as the page moves on. */}
              <div className="anim-grow-x h-full rounded-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]" style={{ width: `${share * 100}%` }} />
            </div>
          )}
          <div ref={nudges} className="mt-3.5 flex gap-2">
            {[10, 25, 50].map((n) => (
              <button
                key={n}
                type="button"
                disabled={setProgress.isPending}
                aria-label={`Add ${n} pages`}
                onClick={() => save(total ? Math.min(total, page + n) : page + n)}
                className="tap h-11 flex-1 rounded-xl border border-line-strong text-[14px] font-medium"
              >
                +{n}
              </button>
            ))}
            <button type="button" onClick={() => setEditing(true)} className="tap h-11 flex-[1.3] rounded-xl bg-ink text-[14px] font-semibold text-paper">
              Set page
            </button>
          </div>
        </>
      )}
      {estimate && <p className="mt-3.5 text-[13px] leading-[1.45] text-ink-soft">{estimate}</p>}
      {editing && <PageSheet initial={page} total={total} busy={setProgress.isPending} onClose={() => setEditing(false)} onSave={save} />}
    </>
  )
}

export function PageSheet({ initial, total, busy, onClose, onSave }: { initial: number | null; total: number | null; busy: boolean; onClose: () => void; onSave: (page: number | null) => void }) {
  const [value, setValue] = useState(initial === null ? '' : String(initial))
  const page = Number(value)
  const valid = value !== '' && Number.isInteger(page) && page >= 0 && page <= 50_000
  const share = valid && total ? Math.min(1, page / total) : 0
  const left = valid && total ? Math.max(0, total - page) : null
  return (
    <Sheet open onClose={onClose} title="Which page are you on?">
      <form
        className="pt-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) onSave(page)
        }}
      >
        <label className="flex items-baseline justify-center gap-2.5">
          <span className="sr-only">Page number</span>
          <input
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            autoFocus
            className="font-display w-[170px] border-b-2 border-accent bg-transparent pb-1 text-center !text-[72px] leading-none font-light outline-none"
          />
          {total ? <span className="text-[17px] text-ink-muted">of {total.toLocaleString()}</span> : null}
        </label>
        {total ? (
          <>
            <div className="mt-5 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <div className="anim-grow-x h-full rounded-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]" style={{ width: `${share * 100}%` }} />

            </div>
            <p className="mt-2.5 text-center text-[14px] text-ink-soft">{left === null ? '\u00a0' : left === 0 ? 'The last page!' : `${left.toLocaleString()} pages to go`}</p>
          </>
        ) : null}
        <div className="mt-[18px] flex gap-2">
          {[10, 25, 50].map((n) => (
            <button key={n} type="button" className="tap h-[52px] flex-1 rounded-2xl border border-line-strong text-[16px] font-medium" onClick={() => setValue(String((Number(value) || 0) + n))}>
              +{n}
            </button>
          ))}
        </div>
        <Button type="submit" size="lg" className="mt-3 w-full" disabled={!valid} busy={busy}>
          {valid ? `Save page ${page.toLocaleString()}` : 'Save'}
        </Button>
        {initial !== null && (
          <Button variant="ghost" className="mt-1.5 w-full !font-normal !text-ink-muted" onClick={() => onSave(null)} disabled={busy}>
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
    <section id="series" aria-labelledby="series-h" className="anim-content mt-[30px] scroll-mt-20">
      <div className="flex items-baseline justify-between px-5">
        <h2 id="series-h" className="font-display text-[20px]">
          In this series
        </h2>
        <Link to={`/series/${editionId}`} className="tap -my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent">
          See all
          <ChevronRightIcon className="size-4" />
        </Link>
      </div>
      <ul className="scroll-x stagger mt-1 flex gap-3 px-5 pt-3.5 pb-1">
        {books.map((b, i) => {
          const here = b.editionId === editionId
          const inFolio = b.owned || !!b.editionId
          const to = b.editionId ? `/book/${b.editionId}` : b.workId ? `/add/work/${b.workId}` : `/add?q=${encodeURIComponent(b.title)}`
          const mark = here ? 'This book' : b.myStatus === 'read' ? 'Read' : b.myStatus === 'reading' ? 'Reading' : b.owned ? 'On your shelf' : b.editionId ? 'In your household' : 'Not in Folio'
          const label = [b.position && `Book ${b.position}`, b.title, mark].filter(Boolean).join(', ')
          const inner = (
            <>
              <div className={`relative ${here ? 'rounded-[4px_8px_8px_4px] outline-2 outline-offset-[3px] outline-accent' : ''} ${inFolio ? '' : 'opacity-50'}`}>
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              </div>
              <p className={`mt-1.5 line-clamp-2 text-[12px] leading-tight ${inFolio ? '' : 'opacity-50'}`}>{b.title}</p>
              <p className={`mt-0.5 text-[11px] ${here ? 'text-accent' : 'text-ink-muted'} ${inFolio ? '' : 'opacity-60'}`}>
                {b.position && !here ? `${b.position} · ` : ''}
                {mark}
              </p>
            </>
          )
          return (
            <li key={b.editionId ?? b.workId ?? i} className="w-[84px] shrink-0" style={{ ['--i' as string]: i }}>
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

/** A small read-only row of stars, e.g. for a housemate's rating. */
function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex translate-y-[2px] text-accent" role="img" aria-label={`${value} out of ${MAX_RATING} stars`}>
      {Array.from({ length: MAX_RATING }, (_, i) => (
        <StarIcon key={i} filled={i < value} className={`size-3.5 ${i < value ? '' : 'text-ink-faint'}`} />
      ))}
    </span>
  )
}

function ownershipSummary(copies: Copy[], nameOf: (id: string | null) => string): ReactNode {
  if (copies.length === 1) {
    const owner = copies[0].ownerUserId
    return owner === null ? (
      <>
        Ours <span className="text-ink-muted">· both of you</span>
      </>
    ) : nameOf(owner) === 'You' ? (
      'Yours'
    ) : (
      `${nameOf(owner)}’s`
    )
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
  const panel = useRef<HTMLElement>(null)
  const myItem = wishlist.data?.mine.find((e) => e.edition.id === book.edition.id)
  const wishers = book.wishlistUserIds.filter((id) => id !== me.id)
  if (!myItem && !wishers.length) return <AddOwnedCopy book={book} />

  return (
    <section ref={panel} className="anim-rise mx-5 mt-5 space-y-3 rounded-[20px] bg-surface p-4">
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
                  onError: (e) => {
                    shakeElement(panel.current)
                    toast.show(errorMessage(e), { tone: 'error' })
                  },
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
  const form = useRef<HTMLDivElement>(null)
  return (
    <section className="mx-5 mt-4">
      <Button variant="ghost" icon={<PlusIcon />} className="w-full" aria-expanded={open} aria-controls="own-copy" onClick={() => setOpen(!open)}>
        We own a copy
      </Button>
      <Collapse open={open} id="own-copy">
        <div ref={form} className="mt-2 space-y-3 rounded-[20px] bg-surface p-4">
          <p className="text-[15px] font-medium">Whose copy is it?</p>
          <OwnerPicker value={owner} onChange={setOwner} />
          <Button
            className="w-full"
            icon={<BagIcon />}
            busy={add.isPending}
            onClick={() =>
              add.mutate(
                { editionId: book.edition.id, owner },
                {
                  onSuccess: () => toast.show('Added to your library'),
                  onError: (e) => {
                    shakeElement(form.current)
                    toast.show(errorMessage(e), { tone: 'error' })
                  },
                },
              )
            }
          >
            Add to library
          </Button>
        </div>
      </Collapse>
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
  // "Read more": the text opens from its six lines to its full height (and back) rather than jumping.
  const about = useRef<HTMLParagraphElement>(null)
  const heightBefore = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = about.current
    const was = heightBefore.current
    heightBefore.current = null
    if (!el || was === null || reducedMotion()) return
    el.animate([{ height: `${was}px`, overflow: 'hidden' }, { height: `${el.offsetHeight}px`, overflow: 'hidden' }], { duration: DUR.base, easing: EASE.nav })
  }, [expanded])

  return (
    <>
      {edition.description && (
        <section className="mx-5 mt-8">
          <h2 className="mb-2 eyebrow">About this book</h2>
          <p ref={about} id="about-text" className={`font-display text-[17px] leading-relaxed whitespace-pre-line ${long && !expanded ? 'line-clamp-6' : ''}`}>
            {edition.description}
          </p>
          {long && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="about-text"
              className="mt-1 min-h-11 text-[15px] font-semibold text-accent"
              onClick={() => {
                heightBefore.current = about.current?.offsetHeight ?? null
                setExpanded((v) => !v)
              }}
            >
              {expanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </section>
      )}

      {visible.length > 0 && (
        <section className="mx-5 mt-7">
          <h2 className="mb-2 eyebrow">This edition</h2>
          <dl className="divide-y divide-line rounded-[20px] bg-surface px-4">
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
  const { me, others } = useMe()
  const [lending, setLending] = useState<Copy | null>(null)
  const n = book.copies.length

  return (
    <Sheet open={open} onClose={onClose} label={n > 1 ? 'Our copies' : 'This copy'}>
      <div className="pb-4">
        <div className="-mt-2 -ml-1 flex">
          <button type="button" onClick={onClose} className="tap h-11 px-1 text-[15px] text-ink-muted">
            Close
          </button>
        </div>
        <h2 className="font-display mt-1 text-[30px] leading-tight font-[350]">{n > 1 ? 'Our copies' : others.length ? 'Our copy' : 'Your copy'}</h2>
        <p className="mt-1 text-[14px] text-ink-muted">
          <em className="font-display">{book.edition.title}</em>
          {n > 1 && ` · ${n} copies`}
        </p>
        <div className="stagger mt-[18px] space-y-3">
          {book.copies.map((copy, i) => (
            <CopyCard key={copy.id} index={i} book={book} copy={copy} canEdit={canManageCopy(copy, me.id)} onLend={() => setLending(copy)} onRemove={() => onRemove(copy)} />
          ))}
        </div>
        {others.length > 0 && <AddAnotherCopy book={book} />}
      </div>
      <LendSheet book={book} copy={lending} onClose={() => setLending(null)} />
    </Sheet>
  )
}

/** One line of a copy card: a small label, the value, and an action on the right. */
function CopyRow({ label, children, action, className = '' }: { label: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`grid min-h-[52px] grid-cols-[76px_1fr_auto] items-center gap-2.5 border-t border-line py-1.5 text-[15px] first:border-t-0 ${className}`}>
      <span className="text-[12px] text-ink-faint">{label}</span>
      <div className={`min-w-0 ${action ? '' : 'col-span-2'}`}>{children}</div>
      {action}
    </div>
  )
}

const rowAction = 'tap min-h-11 text-[14px] text-accent'

function CopyCard({ book, copy, index, canEdit, onLend, onRemove }: { book: BookDetail; copy: Copy; index: number; canEdit: boolean; onLend: () => void; onRemove: () => void }) {
  const { me, others, nameOf } = useMe()
  const toast = useToast()
  const changeOwner = useChangeOwner(book.edition.id)
  const giveBack = useReturnLoan(book.edition.id)
  const [welcome, setWelcome] = useState(false)
  const value: OwnerChoice = copy.ownerUserId === null ? 'ours' : copy.ownerUserId === me.id ? 'me' : `member:${copy.ownerUserId}`
  const options: { value: OwnerChoice; label: string }[] = [
    { value: 'me', label: 'Mine' },
    ...others.map((m) => ({ value: `member:${m.id}` as OwnerChoice, label: `${m.displayName}’s` })),
    { value: 'ours', label: 'Ours' },
  ]

  // A failed change shakes the control you used, beside the error toast.
  const fail = (el: Element | null) => (e: unknown) => {
    shakeElement(el)
    toast.show(errorMessage(e), { tone: 'error' })
  }

  return (
    <article className="rounded-[22px] bg-raised px-4 pt-1 pb-2" style={{ ['--i' as string]: index }}>
      <CopyRow label="Owner">
        {canEdit && others.length > 0 ? (
          <div role="radiogroup" aria-label="Owner of this copy" className="grid gap-1 rounded-xl bg-paper p-[3px]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={o.value === value}
                onClick={(e) => {
                  if (o.value === value) return
                  const button = e.currentTarget
                  changeOwner.mutate({ copyId: copy.id, owner: o.value }, { onSuccess: () => popElement(button), onError: fail(button.parentElement) })
                }}
                className={`h-9 truncate rounded-[9px] px-1 text-[13px] transition-colors duration-200 ${o.value === value ? 'bg-line-strong font-semibold text-ink' : 'text-ink-muted'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="flex items-center gap-2">
            <OwnerDot userId={copy.ownerUserId} />
            {copy.ownerUserId === null ? 'Ours' : copy.ownerUserId === me.id ? 'Your copy' : `${nameOf(copy.ownerUserId)}’s copy`}
          </span>
        )}
      </CopyRow>

      {copy.loan ? (
        <CopyRow
          label="Loan"
          className="py-3"
          action={
            <button
              type="button"
              disabled={giveBack.isPending}
              onClick={(e) => {
                const button = e.currentTarget
                giveBack.mutate(copy.loan!.id, { onSuccess: () => setWelcome(true), onError: fail(button) })
              }}

              className="tap h-10 rounded-full bg-ink px-3.5 text-[14px] font-semibold text-paper disabled:opacity-60"
            >
              Returned
            </button>
          }
        >
          <span className="block">Lent to {copy.loan.borrower}</span>
          <span className="block text-[12px] text-ink-muted">
            {formatDate(copy.loan.lentAt)} · {timeSince(copy.loan.lentAt) === 'today' ? 'today' : `${timeSince(copy.loan.lentAt)} ago`}
          </span>
          {copy.loan.note && <span className="font-display mt-0.5 block text-[13px] text-ink-muted italic">“{copy.loan.note}”</span>}
        </CopyRow>
      ) : welcome ? (
        <CopyRow label="Loan" className="anim-pop">
          <span role="status" className="text-good">
            Welcome back, <em className="font-display">{book.edition.title}</em>
          </span>
        </CopyRow>
      ) : null}

      {!copy.loan && <LocationControls book={book} copy={copy} />}
      <SpecialControls book={book} copy={copy} />
      {!copy.loan && !welcome && (
        <CopyRow label="Loan">
          <button type="button" onClick={onLend} className={rowAction}>
            Lend it to someone
          </button>
        </CopyRow>
      )}
      <CopyRow label="Added">
        <span className="text-ink-soft">{formatDate(copy.addedAt)}</span>
      </CopyRow>
      {canEdit ? (
        <button type="button" onClick={onRemove} className="tap mt-1.5 h-[46px] w-full rounded-[14px] bg-danger-tint text-[15px] text-danger">
          Remove this copy
        </button>
      ) : (
        <p className="mt-1.5 border-t border-line pt-3 pb-1 text-[13px] text-ink-faint">Only {nameOf(copy.ownerUserId)} can change the owner or remove this copy.</p>
      )}
    </article>
  )
}

/** Where the copies at home are, in the shelf card: one place, or each copy's. */
function CopyPlaces({ copies, nameOf }: { copies: Copy[]; nameOf: (id: string | null) => string }) {
  const home = copies.filter((c) => !c.loan)
  if (!home.length) return null
  const places = new Set(home.map((c) => c.location ?? ''))
  const lines =
    places.size === 1
      ? [[...places][0] || null]
      : home.map((c) => `${c.ownerUserId === null ? 'Ours' : nameOf(c.ownerUserId)}: ${c.location ?? 'not set'}`)
  return (
    <>
      <dt aria-label="Where it’s kept" className="pt-px text-ink-muted">
        <PinIcon className="size-5" strokeWidth={1.6} />
      </dt>
      <dd>
        {lines.map((line, i) => (
          <span key={i} className={`block ${line ? '' : 'text-ink-faint'}`}>
            {line ?? 'Not sure where it’s kept'}
          </span>
        ))}
      </dd>
    </>
  )
}

/** Signed, first edition…: in the shelf card, with the note. */
function CopySpecials({ copies, nameOf }: { copies: Copy[]; nameOf: (id: string | null) => string }) {
  const special = copies.filter((c) => c.special)
  if (!special.length) return null
  return (
    <>
      <dt aria-label="Special copy" className="pt-px text-brass">
        <RosetteIcon className="size-5" strokeWidth={1.6} />
      </dt>
      <dd>
        {special.map((c) => (
          <span key={c.id} className="block">
            <span className="text-brass">
              {copies.length > 1 ? `${c.ownerUserId === null ? 'Ours' : nameOf(c.ownerUserId)}: ` : ''}
              {c.special!.tags.map((t) => SPECIAL_TAG_LABEL[t]).join(' · ') || 'Special copy'}
            </span>
            {c.special!.note && <span className="font-display mt-0.5 line-clamp-2 block text-[14px] text-ink-muted italic">“{c.special!.note}”</span>}
          </span>
        ))}
      </dd>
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
  const form = useRef<HTMLFormElement>(null)
  const formId = `special-${copy.id}`
  const save = (next: SpecialCopy) =>
    setSpecial.mutate(
      { copyId: copy.id, ...next },
      {
        onSuccess: () => setEditing(false),
        onError: (e) => {
          shakeElement(form.current)
          toast.show(errorMessage(e), { tone: 'error' })
        },
      },
    )

  return (
    <>
      <CopyRow
        label="Special"
        className="py-2.5"
        action={
          <button
            type="button"
            className={rowAction}
            aria-expanded={editing}
            aria-controls={formId}
            onClick={() => {
              if (editing) return setEditing(false)
              setTags(copy.special?.tags ?? [])
              setNote(copy.special?.note ?? '')
              setEditing(true)
            }}
          >
            {editing ? 'Close' : copy.special ? 'Edit' : 'Mark'}
          </button>
        }
      >
        {copy.special ? (
          <>
            {copy.special.tags.length > 0 && <span className="block text-brass">{copy.special.tags.map((t) => SPECIAL_TAG_LABEL[t]).join(' · ')}</span>}
            {copy.special.note && <span className="font-display block text-[13px] text-ink-muted italic">“{copy.special.note}”</span>}
          </>
        ) : (
          <span className="text-ink-muted">An ordinary copy</span>
        )}
      </CopyRow>
      <Collapse open={editing} id={formId}>
        <form
          ref={form}
          className="space-y-3 border-t border-line py-3"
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
      </Collapse>
    </>
  )
}

/** Where a copy is kept: a shelf in one of your bookcases, or a place typed in.
 *  Anyone in the household can set it, whoever owns the copy. */
function LocationControls({ book, copy }: { book: BookDetail; copy: Copy }) {
  const toast = useToast()
  const setLocation = useSetLocation(book.edition.id)
  const shelves = useShelves()
  const shelve = useShelveCopy()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const [value, setValue] = useState(copy.location ?? '')
  const form = useRef<HTMLFormElement>(null)
  const formId = `where-${copy.id}`
  const hasShelves = (shelves.data?.rooms ?? []).some((r) => r.bookcases.some((b) => b.shelves.length > 0))
  const fail = (e: unknown) => {
    shakeElement(form.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  const save = (location: string | null) => setLocation.mutate({ copyId: copy.id, location }, { onSuccess: () => setEditing(false), onError: fail })

  return (
    <>
      <CopyRow
        label="Where"
        action={
          <button
            type="button"
            className={rowAction}
            aria-expanded={editing}
            aria-controls={formId}
            onClick={() => {
              if (editing) return setEditing(false)
              setValue(copy.location ?? '')
              setEditing(true)
              // The form is always there (so it can open smoothly): focus the field once it's live.
              if (!hasShelves) requestAnimationFrame(() => form.current?.querySelector('input')?.focus({ preventScroll: true }))
            }}
          >
            {editing ? 'Close' : copy.location ? 'Move' : 'Set'}
          </button>
        }
      >
        {copy.shelfId ? (
          <Link to={`/shelves/shelf/${copy.shelfId}`} className="block truncate underline decoration-line-strong underline-offset-4">
            {copy.location}
          </Link>
        ) : (
          <span className={`block truncate ${copy.location ? '' : 'text-ink-muted'}`}>{copy.location ?? 'Not sure where it is'}</span>
        )}
      </CopyRow>
      <Collapse open={editing} id={formId}>
        <form
          ref={form}
          className="space-y-3 border-t border-line py-3"
          onSubmit={(e) => {
            e.preventDefault()
            save(value.trim() || null)
          }}
        >
          {hasShelves && (
            <Button variant="secondary" className="w-full" icon={<ShelfIcon />} busy={shelve.isPending} onClick={() => setPicking(true)}>
              {copy.shelfId ? 'Move to another shelf' : 'Put it on a shelf'}
            </Button>
          )}
          <LocationField value={value} onChange={setValue} />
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
      </Collapse>
      <ShelfPicker
        open={picking}
        current={copy.shelfId}
        onClose={() => setPicking(false)}
        onPick={(shelf) => {
          setPicking(false)
          shelve.mutate(
            { copyId: copy.id, shelfId: shelf.id },
            {
              onSuccess: () => {
                setEditing(false)
                toast.show(`Moved to ${shelf.label}`)
              },
              onError: fail,
            },
          )
        }}
      />
    </>
  )
}

/** Lending a copy to a friend, written out like a library slip. Anyone in the household can lend. */
function LendSheet({ book, copy, onClose }: { book: BookDetail; copy: Copy | null; onClose: () => void }) {
  const toast = useToast()
  const { household } = useMe()
  const lend = useLendCopy(book.edition.id)
  const loans = useLoans()
  const [borrower, setBorrower] = useState('')
  const [note, setNote] = useState('')
  const [lentTo, setLentTo] = useState<string | null>(null)
  const [openFor, setOpenFor] = useState<string | null>(null)
  if ((copy?.id ?? null) !== openFor) {
    setOpenFor(copy?.id ?? null)
    setBorrower('')
    setNote('')
    setLentTo(null)
  }
  const name = borrower.trim()
  const [today] = useState(() => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))
  const form = useRef<HTMLFormElement>(null)

  return (
    <Sheet open={!!copy} onClose={onClose} title="Lend it to someone">
      <form
        ref={form}
        className="pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name || !copy || lentTo) return
          lend.mutate(
            { copyId: copy.id, borrower: name, note: note.trim() || null },
            {
              onSuccess: () => {
                setLentTo(name)
                setTimeout(onClose, 900)
              },
              onError: (err) => {
                shakeElement(form.current)
                toast.show(errorMessage(err), { tone: 'error' })
              },
            },
          )
        }}
      >
        <div aria-hidden="true" className="relative mx-auto mt-2 w-[250px] rotate-[1.5deg] rounded-md bg-[#e9dfcb] px-4 py-3.5 text-[#3a2e24] shadow-[0_20px_40px_-14px_rgb(0_0_0/0.8)]">
          <p className="truncate pr-14 text-[9px] tracking-[0.2em] uppercase opacity-70">Folio · {household.name}</p>
          <p className="font-display mt-1.5 line-clamp-2 text-[17px] leading-[1.1]">{book.edition.title}</p>
          <div className="mt-2.5 grid grid-cols-[1fr_64px] text-[11px]">
            <span className="font-display min-h-[29px] truncate border-b border-[rgb(58_46_36/0.3)] py-1 text-[14px] italic">{name || '\u00a0'}</span>
            <span className="border-b border-[rgb(58_46_36/0.3)] py-1.5 text-right">{today}</span>
            <span className="h-[27px] border-b border-[rgb(58_46_36/0.3)]" />
            <span className="border-b border-[rgb(58_46_36/0.3)]" />
          </div>
          {lentTo && (
            <span className="anim-stamp absolute top-3 right-2.5 rounded-md border-2 border-[#a8432b] px-2.5 py-1 text-[12px] font-bold tracking-[0.12em] text-[#a8432b] uppercase">
              Lent
            </span>
          )}
        </div>

        <label className="mt-6 block">
          <span className="mx-1 mb-1.5 block text-[13px] text-ink-muted">Who’s borrowing it?</span>
          <input
            value={borrower}
            onChange={(e) => {
              setBorrower(e.target.value)
              setLentTo(null)
            }}
            maxLength={80}
            autoComplete="off"
            autoFocus
            className="block h-[52px] w-full rounded-[14px] border border-line bg-surface px-3.5 text-[16px] outline-none focus:border-accent"
          />
        </label>
        {!!loans.data?.borrowers.length && (
          <div aria-label="Recent borrowers" role="group" className="mt-2.5 flex flex-wrap gap-1.5">
            {loans.data.borrowers.slice(0, 6).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBorrower(b)}
                className={`tap h-[38px] rounded-full border px-3.5 text-[14px] ${b === name ? 'border-ink bg-ink text-paper' : 'border-line-strong'}`}
              >
                {b}
              </button>
            ))}
          </div>
        )}
        <label className="mt-4 block">
          <span className="mx-1 mb-1.5 block text-[13px] text-ink-muted">
            Note <span className="text-ink-faint">· optional</span>
          </span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="e.g. Back after the holidays"
            className="block h-[52px] w-full rounded-[14px] border border-line bg-surface px-3.5 text-[16px] outline-none placeholder:text-ink-faint focus:border-accent"
          />
        </label>
        <Button
          type="submit"
          size="lg"
          className={`mt-6 !min-h-14 w-full transition-colors duration-300 ${lentTo ? '!bg-good !text-paper' : ''}`}
          busy={lend.isPending}
          disabled={!name}
        >
          {lentTo ? `Lent to ${lentTo}` : 'Lend'}
        </Button>
      </form>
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
  const form = useRef<HTMLDivElement>(null)
  if (book.copies.some((c) => c.ownerUserId === me.id) && book.copies.some((c) => c.ownerUserId === null)) return null
  return (
    <>
      <button
        type="button"
        aria-expanded={adding}
        aria-controls="another-copy"
        onClick={() => setAdding(!adding)}
        className="tap mt-3.5 h-[52px] w-full rounded-2xl border border-dashed border-line-strong text-[15px]"
      >
        We have another copy
      </button>
      <Collapse open={adding} id="another-copy">
        <div ref={form} className="mt-3 rounded-[22px] bg-raised p-4">
          <OwnerPicker value={owner} onChange={setOwner} label="Whose is the other copy?" />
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
                  onError: (e) => {
                    shakeElement(form.current)
                    toast.show(errorMessage(e), { tone: 'error' })
                  },
                },
              )
            }
          >
            Add copy
          </Button>
        </div>
      </Collapse>
    </>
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
  const errorLine = useRef<HTMLParagraphElement>(null)
  // Shake the message whether it's new or the same one again.
  const problem = (message: string) => {
    setError(message)
    requestAnimationFrame(() => shakeElement(errorLine.current))
  }

  const save = () => {
    const changes: Record<string, string | number | null> = {}
    for (const { key } of EDIT_FIELDS) {
      if (values[key] === initial[key]) continue
      const trimmed = values[key].trim()
      changes[key] = trimmed === '' ? null : key === 'pageCount' ? Number(trimmed) : trimmed
    }
    if (!values.title.trim()) return problem('A title is required.')
    if (Object.keys(changes).length === 0) return onClose()
    update.mutate(changes as Partial<EditableEditionFields>, {
      onSuccess: () => {
        toast.show('Details saved')
        onClose()
      },
      onError: (e) => problem(errorMessage(e)),
    })
  }

  const restore = () =>
    update.mutate(Object.fromEntries(book.correctedFields.map((f) => [f, book.original[f]])) as Partial<EditableEditionFields>, {
      onSuccess: () => {
        toast.show('Original details restored')
        onClose()
      },
      onError: (e) => problem(errorMessage(e)),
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
              <span className="mb-1.5 block eyebrow">{label}</span>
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
          <p ref={errorLine} className="text-[15px] text-danger" role="alert">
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

/** A pool of light behind the cover, in the cover's own colour. */
function CoverGlow({ coverUrl, title }: { coverUrl: string | null; title: string }) {
  const fromCover = useSpineColour(coverUrl)
  const colour = fromCover?.cloth ?? CLOTH[hash(title) % CLOTH.length]![0]
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-1/2 -z-10 size-[460px] -translate-x-1/2 rounded-full opacity-80 transition-[background] duration-700"
      style={{ background: `radial-gradient(circle, color-mix(in srgb, ${colour} 60%, transparent), transparent 65%)` }}
    />
  )
}
