import { useRef, useState } from 'react'
import type { BookDetail, Member } from '../../shared/api'
import { errorMessage } from '../api/client'
import { useDismissSuggestion, useSuggestBook } from '../api/queries'
import { useMe } from '../auth/AuthProvider'
import { shakeElement } from '../lib/motion'
import { OwnerDot } from './BookGrid'
import { Button, Sheet } from './ui'
import { SparkleIcon } from './icons'
import { useToast } from './Toast'

/**
 * "You'd like this": what a housemate said about this book, what you've
 * suggested to them, and a button to suggest it.
 */
export function SuggestBook({ book }: { book: BookDetail }) {
  const { me, others, nameOf } = useMe()
  const toast = useToast()
  const dismiss = useDismissSuggestion()
  const [to, setTo] = useState<Member | null>(null)
  const editionId = book.edition.id
  const received = book.suggestions.filter((s) => s.toUserId === me.id)
  const sent = book.suggestions.filter((s) => s.fromUserId === me.id)
  // Housemates you could still suggest it to: not already suggested either way, and not read by them.
  const candidates = others.filter((m) => !sent.some((s) => s.toUserId === m.id) && !received.some((s) => s.fromUserId === m.id) && !book.readers.some((r) => r.userId === m.id && (r.status === 'read' || r.status === 'did_not_finish')))
  if (!received.length && !sent.length && !candidates.length) return null

  // A failed dismiss shakes the suggestion it was for.
  const remove = (suggestionId: string, done: string, row: Element | null) =>
    dismiss.mutate(
      { suggestionId, editionId },
      {
        onSuccess: () => toast.show(done),
        onError: (e) => {
          shakeElement(row)
          toast.show(errorMessage(e), { tone: 'error' })
        },
      },
    )

  return (
    <div className="mt-3 space-y-3">
      {received.map((s) => (
        <div key={s.id} className="anim-rise rounded-[20px] border border-accent/40 bg-accent-tint p-4">
          <div className="flex items-center gap-2.5">
            <OwnerDot userId={s.fromUserId} size="md" />
            <p className="flex-1 text-[14px]">
              <span className="font-medium">{nameOf(s.fromUserId)}</span> thinks you’d like this
            </p>
          </div>
          {s.message && <p className="font-display mt-2 text-[17px] leading-snug italic">“{s.message}”</p>}
          <button type="button" disabled={dismiss.isPending} onClick={(e) => remove(s.id, 'Suggestion dismissed', e.currentTarget.parentElement)} className="tap -mb-2 min-h-11 text-[13px] text-ink-muted">
            Dismiss
          </button>
        </div>
      ))}
      {sent.map((s) => (
        <div key={s.id} className="anim-rise flex items-center gap-3 px-1">
          <OwnerDot userId={s.toUserId} size="md" />
          <p className="flex-1 text-[14px] text-ink-soft">You suggested this to {nameOf(s.toUserId)}</p>
          <button type="button" disabled={dismiss.isPending} onClick={(e) => remove(s.id, 'Suggestion taken back', e.currentTarget.parentElement)} className="tap -my-2 min-h-11 text-[13px] text-accent">
            Take back
          </button>
        </div>
      ))}
      {candidates.map((m) => (
        <Button key={m.id} variant="ghost" icon={<SparkleIcon />} className="w-full" onClick={() => setTo(m)}>
          Suggest to {m.displayName}
        </Button>
      ))}
      {to && <SuggestSheet editionId={editionId} title={book.edition.title} to={to} onClose={() => setTo(null)} />}
    </div>
  )
}

function SuggestSheet({ editionId, title, to, onClose }: { editionId: string; title: string; to: Member; onClose: () => void }) {
  const toast = useToast()
  const suggest = useSuggestBook(editionId)
  const [message, setMessage] = useState('')
  const form = useRef<HTMLFormElement>(null)
  return (
    <Sheet open onClose={onClose} title={`Suggest to ${to.displayName}`}>
      <form
        ref={form}
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          suggest.mutate(
            { toUserId: to.id, message: message.trim() || null },
            {
              onSuccess: () => {
                toast.show(`Suggested to ${to.displayName}`)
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
        <p className="text-[15px] text-ink-soft">
          <span className="font-display italic">{title}</span> will show at the top of {to.displayName}’s Discover.
        </p>
        <label className="block">
          <span className="eyebrow mb-1.5 block">Why they’d like it</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={280}
            rows={3}
            placeholder="Optional"
            autoFocus
            className="block w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-[16px] outline-none placeholder:text-ink-faint focus:border-accent"
          />
        </label>
        <Button type="submit" size="lg" className="w-full" busy={suggest.isPending}>
          Suggest it
        </Button>
      </form>
    </Sheet>
  )
}
