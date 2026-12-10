import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { UpNextEntry } from '../../shared/api'
import { useReorderUpNext, useToggleUpNext, useUpNext } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { Button, EmptyState, ErrorNotice, PageHeader, PageSpinner } from '../components/ui'
import { DiceIcon, GripIcon, UpNextIcon } from '../components/icons'
import { PickSheet } from '../components/PickSheet'
import { useToast } from '../components/Toast'
import { STATUS_LABEL } from '../lib/format'
import { haptic } from '../lib/feedback'

const ROW_HEIGHT = 96 // px, including the gap; rows are a fixed height so drag maths stays simple.

export function UpNextScreen() {
  const upNext = useUpNext()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const navigate = useNavigate()
  const mine = upNext.data?.mine ?? []

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Up Next"
        subtitle={mine.length ? (mine.length === 1 ? 'One book waiting' : `${mine.length} books waiting`) : undefined}
        actions={
          mine.length > 0 && (
            <button type="button" className="min-h-11 px-3 text-[17px] font-semibold text-accent" onClick={() => setEditing((v) => !v)}>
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
          {mine.length === 0 ? (
            <EmptyState
              icon={<UpNextIcon />}
              title="Not sure what to read next?"
              message="Let Folio pick something from your shelf, or browse your unread books."
              action={
                <div className="flex flex-col items-center gap-3">
                  <Button icon={<DiceIcon />} onClick={() => setPicking(true)}>
                    Pick our next read
                  </Button>
                  <button type="button" onClick={() => navigate('/?status=unread')} className="min-h-11 text-[15px] font-semibold text-accent">
                    Browse unread books
                  </button>
                </div>
              }
            />
          ) : (
            <>
              <ReorderableList entries={mine} editing={editing} />
              {!editing && (
                <div className="px-5 pt-2">
                  <button
                    type="button"
                    onClick={() => setPicking(true)}
                    className="tap flex min-h-14 w-full items-center gap-3 rounded-2xl bg-accent-tint px-4 py-3 text-left"
                  >
                    <DiceIcon className="size-6 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold">Pick our next read</span>
                      <span className="block text-[14px] text-ink-muted">A random unread book from your shelf</span>
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
          {upNext.data?.others.map(({ member, entries }) => (
            <section key={member.id} className="mt-10">
              <h2 className="font-display px-5 text-[22px] font-medium">{member.displayName}’s Up Next</h2>
              {entries.length === 0 ? (
                <p className="px-5 pt-2 text-[15px] text-ink-muted">Nothing lined up yet.</p>
              ) : (
                <ol className="scroll-x mt-1 flex gap-4 px-5 pt-2 pb-2">
                  {entries.map((entry, i) => (
                    <li key={entry.editionId} className="w-[92px] shrink-0">
                      <Link to={`/book/${entry.editionId}`} className="tap block">
                        <div className="relative">
                          <BookCover title={entry.title} authors={entry.authors} coverUrl={entry.coverUrl} />
                          <span className="absolute -top-1.5 -left-1.5 flex size-6 items-center justify-center rounded-full bg-ink text-[12px] font-bold text-paper ring-2 ring-paper">{i + 1}</span>
                        </div>
                        <p className="font-display mt-1.5 line-clamp-2 text-[14px] leading-tight">{entry.title}</p>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ))}
        </>
      )}
      <PickSheet open={picking} onClose={() => setPicking(false)} />
    </main>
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
    <ol className="relative px-5" style={{ height: entries.length * ROW_HEIGHT }}>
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
            className={`absolute inset-x-5 flex h-[84px] items-center gap-3.5 rounded-2xl bg-surface pr-1 pl-2.5 ${dragging ? 'z-10 scale-[1.02] shadow-float' : 'shadow-card'}`}
            style={{ transform: `translateY(${y}px)`, transition: dragging ? 'none' : 'transform 260ms var(--ease-out-soft), box-shadow 200ms' }}
          >
            <span className="w-5 shrink-0 text-center font-display text-[18px] font-medium text-ink-faint">{i + 1}</span>
            <Link to={`/book/${entry.editionId}`} className="flex min-w-0 flex-1 items-center gap-3.5" draggable={false}>
              <div className="w-[46px] shrink-0">
                <BookCover title={entry.title} coverUrl={entry.coverUrl} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display truncate text-[17px] leading-tight font-medium">{entry.title}</p>
                {entry.authors && <p className="truncate text-[14px] text-ink-muted">{entry.authors}</p>}
                {entry.status === 'reading' &&
                  (entry.progressPage !== null ? (
                    <ProgressLine page={entry.progressPage} of={entry.pageCount} />
                  ) : (
                    <span className="mt-1 inline-block rounded-full bg-accent-tint px-2 py-0.5 text-[11px] font-bold tracking-wide text-accent uppercase">{STATUS_LABEL.reading}</span>
                  ))}
              </div>
            </Link>
            {editing ? (
              <button
                type="button"
                className="tap min-h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold text-danger"
                onClick={() =>
                  remove.mutate(
                    { editionId: entry.editionId, add: false },
                    { onSuccess: () => toast.show(`Removed ${entry.title}`), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) },
                  )
                }
              >
                Remove
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Reorder ${entry.title}. Use the arrow keys to move it.`}
                className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center text-ink-faint active:cursor-grabbing"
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
        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-accent-tint" aria-hidden="true">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
        </span>
      )}
      <span className="text-[12px] text-ink-muted">
        p. {page.toLocaleString()}
        {of ? ` of ${of.toLocaleString()}` : ''}
      </span>
    </span>
  )
}
