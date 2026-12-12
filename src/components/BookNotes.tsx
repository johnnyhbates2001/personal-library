import { useLayoutEffect, useRef, useState } from 'react'
import { MAX_NOTE_LENGTH, type BookDetail, type BookNote, type NoteKind } from '../../shared/api'
import { useEditNotes } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { formatDate } from '../lib/format'
import { flipSnapshot, shakeElement } from '../lib/motion'
import { OwnerDot } from './BookGrid'
import { PencilIcon, PlusIcon } from './icons'
import { Button, Segmented, Sheet } from './ui'
import { useToast } from './Toast'

/**
 * Your notebook on a book: thoughts and favourite quotes. Your housemate's show too,
 * to read; only the writer can change a note.
 */
export function BookNotes({ book }: { book: BookDetail }) {
  const { me, nameOf, others } = useMe()
  const [editing, setEditing] = useState<BookNote | 'new' | null>(null)
  const notes = book.notes
  // A note added, changed or deleted: the others glide to their new places.
  const list = useRef<HTMLUListElement>(null)
  const glide = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    glide.current?.()
    glide.current = null
  }, [notes])
  return (
    <section aria-labelledby="notes-h" className="mx-5 mt-[30px]">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 id="notes-h" className="eyebrow">
          Notes and quotes
        </h2>
        <button type="button" onClick={() => setEditing('new')} className="tap -my-2 flex min-h-11 items-center gap-1 text-[14px] font-semibold text-accent">
          <PlusIcon className="size-4" strokeWidth={2.4} />
          Add
        </button>
      </div>
      {notes.length === 0 ? (
        <p className="text-[14px] text-ink-muted">
          Jot down what you think, or a line you loved.{others.length ? ` ${others.map((m) => m.displayName).join(' and ')} can read your notes, not change them.` : ''}
        </p>
      ) : (
        <ul ref={list} className="stagger space-y-2.5">
          {notes.map((note, i) => {
            const mine = note.userId === me.id
            return (
              <li key={note.id} data-flip={note.id} className="rounded-[18px] bg-surface p-4" style={{ ['--i' as string]: i }}>
                {note.kind === 'quote' ? (
                  <blockquote className="font-display border-l-2 border-accent pl-3 text-[17px] leading-snug whitespace-pre-line italic">“{note.body}”</blockquote>
                ) : (
                  <p className="text-[15px] leading-relaxed whitespace-pre-line">{note.body}</p>
                )}
                <div className="mt-2.5 flex items-center gap-2 text-[12px] text-ink-muted">
                  {others.length > 0 && <OwnerDot userId={note.userId} />}
                  <span className="flex-1">
                    {others.length > 0 && `${mine ? 'You' : nameOf(note.userId)} · `}
                    {note.kind === 'quote' && note.page ? `Page ${note.page} · ` : ''}
                    {formatDate(note.createdAt)}
                  </span>
                  {mine && (
                    <button type="button" onClick={() => setEditing(note)} aria-label="Edit this note" className="tap -my-3 -mr-2 flex size-11 items-center justify-center text-ink-muted">
                      <PencilIcon className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && (
        <NoteSheet
          book={book}
          note={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onChanging={(going) => {
            glide.current = going ? flipSnapshot(list.current) : null
          }}
        />
      )}
    </section>
  )
}

function NoteSheet({ book, note, onClose, onChanging }: { book: BookDetail; note: BookNote | null; onClose: () => void; onChanging: (going: boolean) => void }) {
  const toast = useToast()
  const edit = useEditNotes(book.edition.id)
  const [kind, setKind] = useState<NoteKind>(note?.kind ?? 'note')
  const [body, setBody] = useState(note?.body ?? '')
  const [page, setPage] = useState(note?.page ? String(note.page) : '')
  const text = body.trim()
  const pageNumber = page.trim() ? Number(page) : null
  const badPage = pageNumber !== null && (!Number.isInteger(pageNumber) || pageNumber < 1)
  const form = useRef<HTMLFormElement>(null)
  const fail = (e: unknown) => {
    onChanging(false)
    shakeElement(form.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  return (
    <Sheet open onClose={onClose} title={note ? (note.kind === 'quote' ? 'Edit quote' : 'Edit note') : 'Add to your notes'}>
      <form
        ref={form}
        className="space-y-4 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text || badPage) return
          const p = kind === 'quote' ? pageNumber : null
          onChanging(true)
          edit.mutate(note ? { kind: 'update', noteId: note.id, body: text, page: p } : { kind: 'add', note: { kind, body: text, page: p } }, { onSuccess: onClose, onError: fail })
        }}
      >
        {!note && (
          <Segmented<NoteKind>
            label="Note or quote"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'note', label: 'A note' },
              { value: 'quote', label: 'A quote' },
            ]}
          />
        )}
        <label className="block">
          <span className="eyebrow mb-1.5 block">{kind === 'quote' ? 'The quote' : 'Your note'}</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MAX_NOTE_LENGTH}
            rows={5}
            autoFocus
            placeholder={kind === 'quote' ? 'A line you loved' : 'What you thought, who you’d lend it to…'}
            className={`w-full resize-none rounded-2xl border border-line bg-paper px-4 py-3 text-[16px] leading-relaxed outline-none placeholder:text-ink-faint focus:border-accent ${kind === 'quote' ? 'font-display italic' : ''}`}
          />
        </label>
        {kind === 'quote' && (
          <label className="block">
            <span className="eyebrow mb-1.5 block">Page (optional)</span>
            <input
              value={page}
              onChange={(e) => setPage(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              className="min-h-12 w-32 rounded-2xl border border-line bg-paper px-4 text-[16px] outline-none focus:border-accent"
            />
          </label>
        )}
        <Button type="submit" size="lg" className="w-full" busy={edit.isPending && edit.variables?.kind !== 'delete'} disabled={!text || badPage}>
          Save
        </Button>
        {note && (
          <Button
            variant="ghost"
            size="lg"
            className="w-full !text-danger"
            busy={edit.isPending && edit.variables?.kind === 'delete'}
            onClick={() => {
              onChanging(true)
              edit.mutate({ kind: 'delete', noteId: note.id }, { onSuccess: onClose, onError: fail })
            }}

          >
            Delete
          </Button>
        )}
      </form>
    </Sheet>
  )
}
