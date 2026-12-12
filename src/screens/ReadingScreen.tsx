import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { UpNextEntry } from '../../shared/api'
import { useBook, useLibrary, useReorderUpNext, useSetProgress, useSetStatus, useStats, useToggleUpNext, useUpNext } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Button, EmptyState, ErrorNotice, PageHeader, PageSpinner, Segmented } from '../components/ui'
import { OwnerDot } from '../components/BookGrid'
import { surname } from '../lib/spine'
import { CheckIcon, ChevronRightIcon, ChevronUpIcon, DiceIcon, GripIcon, MinusIcon, StarIcon, UpNextIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { celebrate } from '../components/Celebrate'
import { PageSheet } from './BookScreen'
import { DUE_TONE, STATUS_LABEL, dueLabel, timeSince } from '../lib/format'
import { haptic } from '../lib/feedback'

const ROW_HEIGHT = 86 // px, including the gap; rows are a fixed height so drag maths stays simple.

interface ReadingBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  /** Borrowed from someone: whose it is. */
  lender?: string
}

/**
 * Reading: the books you have on the go at the top, each with its page and a buddy's
 * alongside, then Up Next in order, what you finished lately, and what's borrowed or
 * paused. A switch shows a housemate's reading instead.
 */
export function ReadingScreen() {
  const { others } = useMe()
  const [who, setWho] = useState<string>('me')
  const upNext = useUpNext()
  const housemate = others.find((m) => m.id === who)

  return (
    <main className="pb-tabbar">
      <PageHeader title="Reading" lamp="right" />
      {others.length > 0 && (
        <div className="px-5 pb-1">
          <Segmented
            label="Whose reading"
            value={who}
            onChange={setWho}
            options={[{ value: 'me', label: 'Me' }, ...others.map((m) => ({ value: m.id, label: m.displayName }))]}
          />
        </div>
      )}
      {upNext.isPending ? (
        <PageSpinner />
      ) : upNext.isError && !upNext.data ? (
        <ErrorNotice message={errorMessage(upNext.error)} onRetry={() => void upNext.refetch()} />
      ) : housemate ? (
        <div key={housemate.id} className="anim-content">
          <TheirReading memberId={housemate.id} name={housemate.displayName} entries={upNext.data.others.find((o) => o.member.id === housemate.id)?.entries ?? []} />
        </div>
      ) : (
        <div key="me" className="anim-content">
          <MyReading />
        </div>
      )}
    </main>
  )
}

function MyReading() {
  const upNext = useUpNext()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const reading = useLibrary({ q: '', owner: 'all', status: 'reading', sort: 'title', location: null, special: false, tag: null })
  const mine = upNext.data?.mine ?? []

  // On the go: from your shelf, from Up Next, and borrowed.
  const now = new Map<string, ReadingBook>()
  for (const b of reading.data?.pages.flatMap((p) => p.books) ?? []) now.set(b.editionId, b)
  for (const e of mine) if (e.status === 'reading' && !now.has(e.editionId)) now.set(e.editionId, e)
  for (const b of upNext.data?.borrowed ?? []) if (b.status === 'reading') now.set(b.editionId, { ...b, lender: b.lender })
  const onTheGo = [...now.values()]
  const queue = mine.filter((e) => !now.has(e.editionId))

  return (
    <>
      {onTheGo.length > 0 ? (
        <section aria-label="Reading now" className="stagger mt-3 space-y-3 px-5">
          {onTheGo.map((b, i) => (
            <div key={b.editionId} style={{ ['--i' as string]: i }}>
              <ReadingCard book={b} />
            </div>
          ))}
        </section>
      ) : (
        !reading.isPending && (
          <div className="mx-5 mt-3 rounded-[22px] bg-surface p-5 text-center text-[15px] text-ink-muted">
            Nothing on the go. {queue.length ? 'Start the first book in Up Next?' : 'Pick something from your shelf.'}
          </div>
        )
      )}

      <div className="mx-5 mt-8 mb-2.5 flex items-center justify-between gap-3">
        <h2 className="font-display text-[22px]">Up Next</h2>
        {queue.length > 0 && (
          <button type="button" className="tap -my-2 min-h-11 rounded-full px-3 text-[15px] font-semibold text-accent" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      <Link to="/pick" className="tap mx-5 mb-3 flex items-center gap-3.5 rounded-[22px] border border-accent/40 bg-gradient-to-br from-accent-tint to-surface p-4 text-left">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-accent text-accent-ink">
          <DiceIcon className="size-[26px]" strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-display block text-[19px]">Pick our next read</span>
          <span className="block text-[13px] text-ink-muted">A random unread book from your shelf</span>
        </span>
        <ChevronRightIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />
      </Link>
      {queue.length === 0 ? (
        <EmptyState
          icon={<UpNextIcon />}
          title="Nothing lined up yet"
          message="Add books from their page, or let Folio pick one from your shelf."
          action={
            <button type="button" onClick={() => navigate('/?status=unread')} className="min-h-11 text-[15px] text-accent">
              Browse unread books
            </button>
          }
        />
      ) : (
        <>
          <ReorderableList entries={queue} editing={editing} />
          <p className="mx-5 mt-3 text-[12px] text-ink-faint">{editing ? 'Move books up, or take them off the list.' : 'Hold and drag to reorder. Edit gives you buttons instead.'}</p>
        </>
      )}

      <FinishedLately />

      {(upNext.data?.borrowed.length ?? 0) > 0 && (
        <section aria-labelledby="rd-borrowed" className="mx-5 mt-[30px]">
          <h2 id="rd-borrowed" className="eyebrow mb-2.5">
            Borrowed
          </h2>
          <ul className="stagger overflow-hidden rounded-[20px] bg-surface">
            {upNext.data!.borrowed.map((book, i) => {
              const due = book.dueOn ? dueLabel(book.dueOn) : null
              return (
                <li key={book.borrowingId} className={i ? 'border-t border-line' : ''} style={{ ['--i' as string]: i }}>
                  <Link to={`/book/${book.editionId}`} className="tap flex items-center gap-3 px-3 py-2.5">
                    <span className="w-10 shrink-0">
                      <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-ink-muted">
                        From {book.lender}
                        {book.status === 'reading' && book.progressPage ? ` · page ${book.progressPage}${book.pageCount ? ` of ${book.pageCount}` : ''}` : book.status === 'read' ? ' · read' : ''}
                      </span>
                      {due && <span className={`mt-0.5 block text-[13px] ${due.tone === 'overdue' ? 'font-medium' : ''} ${DUE_TONE[due.tone]}`}>{due.text}</span>}
                    </span>
                    <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
                  </Link>
                </li>
              )
            })}
          </ul>
          <p className="mt-2.5 text-[12px] text-ink-faint">Mark one as given back from its page.</p>
        </section>
      )}
      {(upNext.data?.paused.length ?? 0) > 0 && (
        <section aria-labelledby="rd-paused" className="mx-5 mt-[30px]">
          <h2 id="rd-paused" className="eyebrow mb-2.5">
            Paused
          </h2>
          <ul className="stagger overflow-hidden rounded-[20px] bg-surface">
            {upNext.data!.paused.map((book, i) => (
              <li key={book.editionId} className={i ? 'border-t border-line' : ''} style={{ ['--i' as string]: i }}>
                <Link to={`/book/${book.editionId}`} className="tap flex items-center gap-3 px-3 py-2.5">
                  <span className="w-10 shrink-0">
                    <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
                    <span className="mt-0.5 block truncate text-[13px] text-ink-muted">
                      {book.progressPage ? `Page ${book.progressPage}${book.pageCount ? ` of ${book.pageCount}` : ''} · ` : ''}
                      paused {timeSince(book.pausedAt) === 'today' ? 'today' : `${timeSince(book.pausedAt)} ago`}
                    </span>
                  </span>
                  <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2.5 text-[12px] text-ink-faint">Pick one up again from its page.</p>
        </section>
      )}
    </>
  )
}

/**
 * A book you're reading: the cover (tap for its page), your page with a meter, a
 * housemate reading along as a marker on it, and the two things you do most: update the
 * page, or finish it.
 */
function ReadingCard({ book }: { book: ReadingBook }) {
  const { me, nameOf } = useMe()
  const toast = useToast()
  const detail = useBook(book.editionId)
  const setProgress = useSetProgress(book.editionId, me.id)
  const setStatus = useSetStatus(book.editionId, me.id)
  const [editing, setEditing] = useState(false)
  const readers = detail.data?.readers ?? []
  const mine = readers.find((r) => r.userId === me.id)
  const buddies = readers.filter((r) => r.userId !== me.id && r.status === 'reading')
  const total = detail.data?.edition.pageCount ?? null
  const page = mine?.progressPage ?? null
  const share = page !== null && total ? Math.min(1, page / total) : null
  const save = (next: number | null) =>
    setProgress.mutate(next, { onSuccess: () => setEditing(false), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
  const finish = () =>
    setStatus.mutate('read', {
      onSuccess: (updated) => celebrate({ ...book, rating: updated.readers.find((r) => r.userId === me.id)?.rating ?? null }),
      onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    })

  return (
    <article className="flex gap-4 rounded-[22px] bg-surface p-4">
      <Link to={`/book/${book.editionId}`} className="tap w-[88px] shrink-0" aria-label={book.title}>
        <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="eyebrow !text-accent">{buddies.length ? 'Buddy read' : book.lender ? `Borrowed from ${book.lender}` : STATUS_LABEL.reading}</p>
        <Link to={`/book/${book.editionId}`} className="font-display mt-1 line-clamp-2 text-[20px] leading-[1.12]">
          {book.title}
        </Link>
        {book.authors && <p className="mt-0.5 truncate text-[13px] text-ink-muted">{book.authors}</p>}
        <div className="mt-auto pt-3">
          {share !== null && (
            <div className="relative h-1.5 rounded-full bg-line" aria-hidden="true">
              <div className="h-full rounded-full bg-accent transition-[width] duration-[700ms] ease-[var(--ease-out-soft)]" style={{ width: `${share * 100}%` }} />
              {total &&
                buddies.map((b) =>
                  b.progressPage ? (
                    <span
                      key={b.userId}
                      className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-mate ring-2 ring-surface transition-[left] duration-[700ms] ease-[var(--ease-out-soft)]"
                      style={{ left: `${Math.min(1, b.progressPage / total) * 100}%` }}
                    />
                  ) : null,
                )}
            </div>
          )}
          <p className="mt-1.5 text-[12px] text-ink-muted">
            {detail.isPending ? ' ' : page !== null ? `p. ${page.toLocaleString()}${total ? ` of ${total.toLocaleString()}` : ''}` : 'Not tracking pages'}
            {buddies.map((b) => (b.progressPage ? ` · ${nameOf(b.userId)} p. ${b.progressPage.toLocaleString()}` : ` · ${nameOf(b.userId)} too`)).join('')}
          </p>
          <div className="mt-2.5 flex gap-2">
            <Button size="sm" className="flex-1 !px-3 whitespace-nowrap" onClick={() => setEditing(true)} disabled={detail.isPending}>
              {page === null ? 'Track page' : 'Update page'}
            </Button>
            <Button variant="secondary" size="sm" className="!px-3 whitespace-nowrap" icon={<CheckIcon className="size-4" strokeWidth={2.4} />} busy={setStatus.isPending} onClick={finish} aria-label={`I finished ${book.title}`}>
              Finished
            </Button>
          </div>
        </div>
      </div>
      {editing && <PageSheet initial={page} total={total} busy={setProgress.isPending} onClose={() => setEditing(false)} onSave={save} />}
    </article>
  )
}

/** Covers of what you finished most recently this year, with your stars. */
function FinishedLately() {
  const stats = useStats(null)
  const books = stats.data?.books.slice(0, 10) ?? []
  if (!books.length) return null
  return (
    <section aria-labelledby="rd-finished" className="mt-[30px]">
      <div className="mx-5 mb-1 flex items-baseline justify-between">
        <h2 id="rd-finished" className="font-display text-[22px]">
          Finished lately
        </h2>
        <Link to="/stats" className="-my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent">
          Year in Books
          <ChevronRightIcon className="size-4" />
        </Link>
      </div>
      <ul className="scroll-x stagger flex gap-3 px-5 pt-2 pb-1">
        {books.map((b, i) => (
          <li key={`${b.editionId}-${b.finishedAt}`} className="w-[84px] shrink-0" style={{ ['--i' as string]: i }}>
            <Link to={`/book/${b.editionId}`} className="tap block" aria-label={`${b.title}${b.rating ? `, ${b.rating} stars` : ''}`}>
              <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              <span className="mt-1.5 flex justify-center gap-px text-accent" aria-hidden="true">
                {b.rating ? Array.from({ length: b.rating }, (_, k) => <StarIcon key={k} filled className="size-3" />) : <span className="text-[11px] text-ink-faint">Not rated</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A housemate's reading: what they have on the go, then their Up Next. Only they can change it. */
function TheirReading({ memberId, name, entries }: { memberId: string; name: string; entries: UpNextEntry[] }) {
  const reading = entries.filter((e) => e.status === 'reading')
  const queue = entries.filter((e) => e.status !== 'reading')
  return (
    <>
      {reading.length > 0 && (
        <section aria-label={`${name} is reading`} className="stagger mt-3 space-y-3 px-5">
          {reading.map((e, i) => {
            const share = e.progressPage !== null && e.pageCount ? Math.min(1, e.progressPage / e.pageCount) : null
            return (
              <Link key={e.editionId} to={`/book/${e.editionId}`} className="tap flex gap-4 rounded-[22px] bg-surface p-4" style={{ ['--i' as string]: i }}>
                <span className="w-[72px] shrink-0">
                  <BookCover title={e.title} authors={e.authors} coverUrl={e.coverUrl} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="eyebrow">{name} is reading</span>
                  <span className="font-display mt-1 line-clamp-2 text-[20px] leading-[1.12]">{e.title}</span>
                  {e.authors && <span className="mt-0.5 truncate text-[13px] text-ink-muted">{e.authors}</span>}
                  {share !== null && (
                    <span className="mt-auto pt-3">
                      <span className="block h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                        <span className="block h-full rounded-full bg-mate" style={{ width: `${share * 100}%` }} />
                      </span>
                      <span className="mt-1.5 block text-[12px] text-ink-muted">
                        p. {e.progressPage!.toLocaleString()} of {e.pageCount!.toLocaleString()}
                      </span>
                    </span>
                  )}
                </span>
              </Link>
            )
          })}
        </section>
      )}
      <div className="mx-5 mt-8 mb-2.5 flex items-center gap-2.5">
        <OwnerDot userId={memberId} size="md" />
        <h2 className="font-display text-[22px]">{name}’s Up Next</h2>
      </div>
      {queue.length === 0 ? (
        <p className="mx-5 text-[15px] text-ink-muted">Nothing lined up yet.</p>
      ) : (
        <ol className="stagger mx-5 overflow-hidden rounded-[20px] bg-surface">
          {queue.map((entry, i) => (
            <li key={entry.editionId} className={i ? 'border-t border-line' : ''} style={{ ['--i' as string]: i }}>
              <Link to={`/book/${entry.editionId}`} className="tap flex min-h-12 items-center gap-3 px-3 py-2.5 text-[15px]">
                <span className="font-display w-5 shrink-0 text-center text-[18px] text-ink-faint">{i + 1}</span>
                <span className="w-9 shrink-0">
                  <BookCover title={entry.title} authors={entry.authors} coverUrl={entry.coverUrl} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-display block truncate text-[16px] leading-tight">{entry.title}</span>
                  {entry.authors && <span className="block truncate text-[13px] text-ink-muted">{surname(entry.authors) ?? entry.authors}</span>}
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
              </Link>
            </li>
          ))}
        </ol>
      )}
      <p className="mx-5 mt-2.5 text-[12px] text-ink-faint">Only {name} can change this list.</p>
    </>
  )
}

function ReorderableList({ entries, editing }: { entries: UpNextEntry[]; editing: boolean }) {
  const reorder = useReorderUpNext()
  const remove = useToggleUpNext()
  const toast = useToast()
  const [drag, setDrag] = useState<{ index: number; startY: number; dy: number } | null>(null)
  const lastTarget = useRef<number | null>(null)

  const targetIndex = drag ? Math.max(0, Math.min(entries.length - 1, drag.index + Math.round(drag.dy / ROW_HEIGHT))) : null

  const commit = (from: number, to: number) => {
    if (from === to) return
    const ids = entries.map((e) => e.editionId)
    const [moved] = ids.splice(from, 1)
    ids.splice(to, 0, moved)
    reorder.mutate(ids, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
  }

  const onPointerDown = (index: number) => (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    lastTarget.current = index
    setDrag({ index, startY: e.clientY, dy: 0 })
    haptic()
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!drag) return
    const next = { ...drag, dy: e.clientY - drag.startY }
    setDrag(next)
    const target = Math.max(0, Math.min(entries.length - 1, next.index + Math.round(next.dy / ROW_HEIGHT)))
    if (target !== lastTarget.current) {
      lastTarget.current = target
      haptic()
    }
  }
  const onPointerUp = () => {
    if (drag && targetIndex !== null) commit(drag.index, targetIndex)
    setDrag(null)
  }

  return (
    <ol className="relative px-5 transition-[height] duration-[var(--dur-base)] ease-[var(--ease-nav)]" style={{ height: entries.length * ROW_HEIGHT - 6 }}>
      {entries.map((entry, i) => {
        // Rows between the dragged row's origin and target slide out of its way.
        let offset = 0
        if (drag && targetIndex !== null && i !== drag.index) {
          if (drag.index < i && i <= targetIndex) offset = -ROW_HEIGHT
          if (targetIndex <= i && i < drag.index) offset = ROW_HEIGHT
        }
        const dragging = drag?.index === i
        const y = i * ROW_HEIGHT + (dragging ? drag.dy : offset)
        return (
          <li
            key={entry.editionId}
            className={`absolute inset-x-5 flex h-20 items-center gap-3 rounded-[18px] bg-surface px-2 ${dragging ? 'z-10 scale-[1.02] shadow-float' : ''}`}
            style={{
              transform: `translateY(${y}px)`,
              transition: dragging ? 'none' : 'transform 420ms var(--ease-nav), box-shadow 200ms, scale 200ms',
            }}
          >
            <span className="font-display w-[26px] shrink-0 text-center text-[24px] text-accent">{i + 1}</span>
            <Link to={`/book/${entry.editionId}`} className="flex min-w-0 flex-1 items-center gap-3" draggable={false}>
              <div className="w-10 shrink-0">
                <BookCover title={entry.title} coverUrl={entry.coverUrl} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display truncate text-[17px] leading-tight">{entry.title}</p>
                {entry.authors && <p className="truncate text-[13px] text-ink-muted">{entry.authors}</p>}
              </div>
            </Link>
            {editing ? (
              <span className="anim-fade flex shrink-0 gap-0.5">
                <button
                  type="button"
                  aria-label={`Move ${entry.title} up`}
                  disabled={i === 0}
                  onClick={() => commit(i, i - 1)}
                  className="tap flex h-11 w-10 items-center justify-center rounded-xl bg-raised disabled:opacity-30"
                >
                  <ChevronUpIcon className="size-4" strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${entry.title} from Up Next`}
                  className="tap flex h-11 w-10 items-center justify-center rounded-xl bg-danger-tint text-danger"
                  onClick={() =>
                    remove.mutate(
                      { editionId: entry.editionId, add: false },
                      { onSuccess: () => toast.show(`Removed ${entry.title}`), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) },
                    )
                  }
                >
                  <MinusIcon className="size-4" strokeWidth={2.2} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Reorder ${entry.title}. Use the arrow keys to move it.`}
                className="flex h-11 w-8 shrink-0 cursor-grab touch-none items-center justify-center text-ink-faint/60 active:cursor-grabbing [&_svg]:size-4"
                onPointerDown={onPointerDown(i)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' && i > 0) commit(i, i - 1)
                  if (e.key === 'ArrowDown' && i < entries.length - 1) commit(i, i + 1)
                }}
              >
                <GripIcon />
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}
