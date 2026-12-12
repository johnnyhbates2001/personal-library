import { useRef, useState } from 'react'
import type { BookDetail, Borrowing } from '../../shared/api'
import { errorMessage } from '../api/client'
import { useBorrowing, useLenders } from '../api/queries'
import { useMe } from '../auth/AuthProvider'
import { DUE_TONE, dueLabel, formatDate, localDay } from '../lib/format'
import { shakeElement } from '../lib/motion'
import { OwnerDot } from './BookGrid'
import { Button, ConfirmSheet, Sheet, TextField } from './ui'
import { HandoffIcon } from './icons'
import { useToast } from './Toast'

/**
 * Books borrowed from a library or a friend: your open borrowing with its due
 * date, what your housemate has borrowed, and "We've borrowed it" for a book
 * that isn't on the shelf.
 */
export function BorrowingPanel({ book, owned }: { book: BookDetail; owned: boolean }) {
  const { me, nameOf } = useMe()
  const toast = useToast()
  const change = useBorrowing()
  const [editing, setEditing] = useState<Borrowing | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Borrowing | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const fail = (e: unknown) => {
    shakeElement(card.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  const open = book.borrowings.filter((b) => b.returnedAt === null)
  const mine = open.find((b) => b.userId === me.id)
  const theirs = open.filter((b) => b.userId !== me.id)
  // The last time you borrowed it and gave it back: a line of history.
  const before = mine ? undefined : book.borrowings.find((b) => b.userId === me.id && b.returnedAt !== null)
  const editionId = book.edition.id

  if (!mine && !theirs.length && !before && owned) return null

  return (
    <section aria-label="Borrowed" className="mx-5 mt-5">
      {mine && (
        <div ref={card} className="anim-rise rounded-[20px] bg-surface p-[18px]">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 text-accent">
              <HandoffIcon className="size-5" strokeWidth={1.6} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px]">
                You borrowed this from <span className="font-medium">{mine.lender}</span>
              </p>
              <p className="mt-0.5 text-[13px] text-ink-muted">
                {formatDate(mine.borrowedAt)}
                {mine.dueOn && (
                  <>
                    {' · '}
                    <span className={DUE_TONE[dueLabel(mine.dueOn).tone]}>{dueLabel(mine.dueOn).text}</span>
                  </>
                )}
              </p>
              {mine.note && <p className="mt-1 text-[14px] text-ink-soft">{mine.note}</p>}
            </div>
          </div>
          <div className="mt-3 flex gap-2 border-t border-line pt-3">
            <Button
              size="sm"
              className="flex-1"
              busy={change.isPending && change.variables?.kind === 'return'}
              disabled={change.isPending}
              onClick={() =>
                change.mutate(
                  { kind: 'return', editionId, borrowingId: mine.id },
                  { onSuccess: () => toast.show(`Given back to ${mine.lender}`), onError: fail },
                )
              }
            >
              Given back
            </Button>
            <Button variant="secondary" size="sm" className="flex-1" disabled={change.isPending} onClick={() => setEditing(mine)}>
              Edit
            </Button>
          </div>
        </div>
      )}

      {theirs.map((b) => (
        <div key={b.id} className="anim-rise mt-3 flex items-center gap-3 px-1">
          <OwnerDot userId={b.userId} size="md" />
          <p className="text-[14px] text-ink-soft">
            {nameOf(b.userId)} borrowed this from {b.lender}
            {b.dueOn && <span className={DUE_TONE[dueLabel(b.dueOn).tone]}> · {dueLabel(b.dueOn).text.toLowerCase()}</span>}
          </p>
        </div>
      ))}

      {before && (
        <p className="anim-rise mb-2 px-1 text-[13px] text-ink-muted">
          You borrowed this from {before.lender} · given back {formatDate(before.returnedAt!)}
        </p>
      )}

      {!mine && !owned && (
        <Button variant="ghost" icon={<HandoffIcon />} className="mt-1 w-full" onClick={() => setEditing('new')}>
          I’ve borrowed it
        </Button>
      )}

      {editing && !deleting && (
        <BorrowSheet
          editionId={editionId}
          borrowing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDelete={editing === 'new' ? undefined : () => setDeleting(editing)}
        />
      )}
      <ConfirmSheet
        open={!!deleting}
        title="Delete this borrowing?"
        message="Use this if it was entered by mistake. If you’ve returned the book, choose Given back instead so it stays in your history."
        confirmLabel="Delete"
        busy={change.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          change.mutate(
            { kind: 'delete', editionId, borrowingId: deleting.id },
            {
              onSuccess: () => {
                setDeleting(null)
                setEditing(null)
              },
              onError: fail,
            },
          )
        }
      />
    </section>
  )
}

/** Who it's from, when it's due back and a note. For a new borrowing or to change one. */
export function BorrowSheet({ editionId, borrowing, onClose, onDelete, onDone }: { editionId: string; borrowing: Borrowing | null; onClose: () => void; onDelete?: () => void; onDone?: () => void }) {
  const toast = useToast()
  const change = useBorrowing()
  const lenders = useLenders(true)
  const [lender, setLender] = useState(borrowing?.lender ?? '')
  const [due, setDue] = useState(borrowing?.dueOn ?? '')
  const [note, setNote] = useState(borrowing?.note ?? '')
  const [today] = useState(() => localDay())
  const name = lender.trim()
  const form = useRef<HTMLFormElement>(null)

  return (
    <Sheet open onClose={onClose} title={borrowing ? 'Borrowed' : 'Who did you borrow it from?'}>
      <form
        ref={form}
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name) return
          const borrow = { lender: name, dueOn: due || null, note: note.trim() || null }
          change.mutate(borrowing ? { kind: 'edit', editionId, borrowingId: borrowing.id, borrow } : { kind: 'borrow', editionId, borrow }, {
            onSuccess: () => {
              if (!borrowing) toast.show(`Borrowed from ${name}`)
              onClose()
              onDone?.()
            },
            onError: (err) => {
              shakeElement(form.current)
              toast.show(errorMessage(err), { tone: 'error' })
            },

          })
        }}
      >
        <div>
          <TextField label="From" value={lender} onChange={(e) => setLender(e.target.value)} maxLength={80} autoComplete="off" placeholder="e.g. the library, or a friend" required />
          {!!lenders.data?.lenders.length && (
            <div aria-label="Borrowed from before" role="group" className="mt-2.5 flex flex-wrap gap-1.5">
              {lenders.data.lenders.slice(0, 6).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={l === name}
                  onClick={() => setLender(l)}
                  className={`tap h-[38px] rounded-full border px-3.5 text-[14px] ${l === name ? 'border-ink bg-ink text-paper' : 'border-line-strong'}`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
        <TextField
          label="Due back"
          type="date"
          value={due}
          min={borrowing ? '2000-01-01' : today}
          max="2099-12-31"
          onChange={(e) => setDue(e.target.value)}
          hint="Optional. Up Next reminds you as it gets close."
        />
        <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Optional, e.g. Renewed once" />
        <Button type="submit" size="lg" className="w-full" disabled={!name} busy={change.isPending}>
          {borrowing ? 'Save' : 'Borrowed it'}
        </Button>
        {onDelete && (
          <Button variant="ghost" className="w-full !text-danger" onClick={onDelete}>
            Delete
          </Button>
        )}
      </form>
    </Sheet>
  )
}
