import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { UpNextEntry } from '../../shared/api'
import { useReorderUpNext, useToggleUpNext, useUpNext } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { EmptyState, ErrorNotice, PageHeader, PageSpinner } from '../components/ui'
import { OwnerDot } from '../components/BookGrid'
import { surname } from '../lib/spine'
import { ChevronRightIcon, ChevronUpIcon, DiceIcon, GripIcon, MinusIcon, UpNextIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { DUE_TONE, STATUS_LABEL, dueLabel, timeSince } from '../lib/format'
import { haptic } from '../lib/feedback'

const ROW_HEIGHT = 86 // px, including the gap; rows are a fixed height so drag maths stays simple.

export function UpNextScreen() {
  const upNext = useUpNext()
  const [editing, setEditing] = useState(false)
  const navigate = useNavigate()
  const mine = upNext.data?.mine ?? []

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Up Next"
        lamp="right"
        subtitle={mine.length ? (mine.length === 1 ? '1 book waiting' : `${mine.length} books waiting`) : undefined}
        actions={
          mine.length > 0 && (
            <button type="button" className="tap min-h-11 rounded-full bg-raised px-4 text-[15px] font-medium" onClick={() => setEditing((v) => !v)}>
              {editing ? 'Done' : 'Edit'}
            </button>
          )
        }
      />
      {upNext.isPending ? (
        <PageSpinner />
      ) : upNext.isError && !upNext.data ? (
        <ErrorNotice message={errorMessage(upNext.error)} onRetry={() => void upNext.refetch()} />
      ) : (
        <>
          <Link
            to="/pick"
            className="tap mx-5 mt-5 flex items-center gap-3.5 rounded-[22px] border border-accent/40 bg-gradient-to-br from-accent-tint to-surface p-4 text-left"
          >
            <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-accent text-accent-ink">
              <DiceIcon className="size-[26px]" strokeWidth={1.8} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-display block text-[19px]">Pick our next read</span>
              <span className="block text-[13px] text-ink-muted">A random unread book from your shelf</span>
            </span>
            <ChevronRightIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />
          </Link>

          {mine.length === 0 ? (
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
              <h2 className="eyebrow mx-5 mt-7 mb-2.5">Yours, in order</h2>
              <ReorderableList entries={mine} editing={editing} />
              <p className="mx-5 mt-3 text-[12px] text-ink-faint">{editing ? 'Move books up, or take them off the list.' : 'Hold and drag to reorder. Edit gives you buttons instead.'}</p>
            </>
          )}
          {(upNext.data?.borrowed.length ?? 0) > 0 && (
            <section aria-labelledby="un-borrowed" className="mx-5 mt-[30px]">
              <h2 id="un-borrowed" className="eyebrow mb-2.5">
                Borrowed
              </h2>
              <ul className="overflow-hidden rounded-[20px] bg-surface">
                {upNext.data!.borrowed.map((book, i) => {
                  const due = book.dueOn ? dueLabel(book.dueOn) : null
                  return (
                    <li key={book.borrowingId} className={i ? 'border-t border-line' : ''}>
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
            <section aria-labelledby="un-paused" className="mx-5 mt-[30px]">
              <h2 id="un-paused" className="eyebrow mb-2.5">
                Paused
              </h2>
              <ul className="overflow-hidden rounded-[20px] bg-surface">
                {upNext.data!.paused.map((book, i) => (
                  <li key={book.editionId} className={i ? 'border-t border-line' : ''}>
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
          {upNext.data?.others.map(({ member, entries }) => (
            <section key={member.id} aria-labelledby={`un-${member.id}`} className="mx-5 mt-[30px]">
              <div className="flex items-center gap-2.5">
                <OwnerDot userId={member.id} size="md" />
                <h2 id={`un-${member.id}`} className="font-display text-[20px]">
                  {member.displayName}’s Up Next
                </h2>
              </div>
              {entries.length === 0 ? (
                <p className="pt-2 text-[14px] text-ink-muted">Nothing lined up yet.</p>
              ) : (
                <ol className="mt-3 border-t border-line">
                  {entries.map((entry, i) => (
                    <li key={entry.editionId} className="border-b border-line">
                      <Link to={`/book/${entry.editionId}`} className="tap flex min-h-12 items-center gap-3 py-3 text-[15px]">
                        <span className="font-display w-4 text-ink-faint">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">
                          {entry.title}
                          {entry.authors && <span className="text-ink-muted"> · {surnameOf(entry.authors)}</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-2.5 text-[12px] text-ink-faint">Only {member.displayName} can change this list.</p>
            </section>
          ))}
        </>
      )}
    </main>
  )
}

const surnameOf = (authors: string) => surname(authors) ?? authors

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
    <ol className="relative px-3" style={{ height: entries.length * ROW_HEIGHT - 6 }}>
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
            className={`absolute inset-x-3 flex h-20 items-center gap-3 rounded-[18px] bg-surface px-2 ${dragging ? 'z-10 scale-[1.02] shadow-float' : ''}`}
            style={{ transform: `translateY(${y}px)`, transition: dragging ? 'none' : 'transform 260ms var(--ease-out-soft), box-shadow 200ms' }}
          >
            <span className="font-display w-[26px] shrink-0 text-center text-[24px] text-accent">{i + 1}</span>
            <Link to={`/book/${entry.editionId}`} className="flex min-w-0 flex-1 items-center gap-3" draggable={false}>
              <div className="w-10 shrink-0">
                <BookCover title={entry.title} coverUrl={entry.coverUrl} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display truncate text-[17px] leading-tight">{entry.title}</p>
                {entry.authors && <p className="truncate text-[13px] text-ink-muted">{entry.authors}</p>}
                {entry.status === 'reading' &&
                  (entry.progressPage !== null ? (
                    <ProgressLine page={entry.progressPage} of={entry.pageCount} />
                  ) : (
                    <span className="mt-1 inline-block text-[11px] text-accent">{STATUS_LABEL.reading}</span>
                  ))}
              </div>
            </Link>
            {editing ? (
              <span className="flex shrink-0 gap-0.5">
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

/** "p. 120 of 300" with a thin meter, for books you're tracking. */
function ProgressLine({ page, of }: { page: number; of: number | null }) {
  const share = of ? Math.min(1, page / of) : null
  return (
    <span className="mt-1.5 flex items-center gap-2">
      {share !== null && (
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
        </span>
      )}
      <span className="shrink-0 text-[11px] text-accent">
        p. {page.toLocaleString()}
        {of ? ` of ${of.toLocaleString()}` : ''}
      </span>
    </span>
  )
}
