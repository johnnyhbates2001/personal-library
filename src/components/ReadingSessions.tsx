import { useLayoutEffect, useRef, useState } from 'react'
import type { BookDetail, ReadingSession } from '../../shared/api'
import { useDeleteSession, useLogSession } from '../api/queries'
import { errorMessage } from '../api/client'
import { useToast } from './Toast'
import { useMe } from '../auth/AuthProvider'
import { Button, Chip, Collapse, Sheet, TextField } from './ui'
import { formatDay, formatMinutes, localDay } from '../lib/format'
import { flipSnapshot, shakeElement } from '../lib/motion'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

function sessionLine(s: ReadingSession): string {
  const pages = s.pages === null ? `to page ${s.endPage.toLocaleString()}` : s.pages === 0 ? `page ${s.endPage.toLocaleString()}` : `${plural(s.pages, 'page')}, to ${s.endPage.toLocaleString()}`
  return s.minutes ? `${pages} · ${formatMinutes(s.minutes)}` : pages
}

const SHOWN = 4

/**
 * Your reading sessions of a book: the days you read it and how far you got. Moving
 * your page records today's session by itself; this is where you see them, add one
 * for another day or say how long you read.
 */
export function ReadingSessions({ book, reading }: { book: BookDetail; reading: boolean }) {
  const [editing, setEditing] = useState<ReadingSession | 'new' | null>(null)
  const [all, setAll] = useState(false)
  const sessions = book.mySessions
  // A session logged, changed or removed: the rows glide to their new places.
  const list = useRef<HTMLDivElement>(null)
  const glide = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    glide.current?.()
    glide.current = null
  }, [sessions])
  // A finished book with no sessions has nothing to show here.
  if (!reading && sessions.length === 0) return null

  const pages = sessions.reduce((n, s) => n + (s.pages ?? 0), 0)
  const minutes = sessions.reduce((n, s) => n + (s.minutes ?? 0), 0)
  const listId = `sessions-${book.edition.id}`
  const row = (s: ReadingSession, i: number) => (
    <li key={s.id} data-flip={s.id} style={{ ['--i' as string]: i }}>
      <button type="button" onClick={() => setEditing(s)} className="tap flex min-h-11 w-full items-baseline justify-between gap-3 py-2 text-left" aria-label={`${formatDay(s.day)}: ${sessionLine(s)}. Edit`}>
        <span className="text-[14px] font-medium">{formatDay(s.day)}</span>
        <span className="text-[13px] text-ink-muted">{sessionLine(s)}</span>
      </button>
    </li>
  )

  return (
    <div className="mt-4 border-t border-line pt-3.5 text-left">
      <div className="flex items-center justify-between gap-3">
        <h3 className="eyebrow">Reading sessions</h3>
        {reading && (
          <button type="button" onClick={() => setEditing('new')} className="tap -my-2 min-h-11 text-[14px] font-semibold text-accent">
            Log a session
          </button>
        )}
      </div>
      {sessions.length === 0 ? (
        <p className="mt-1 text-[13px] leading-[1.45] text-ink-muted">Each day you move your page counts as a session. Log one to add how long you read, or a day you missed.</p>
      ) : (
        <>
          <p className="mt-1 text-[13px] text-ink-soft">
            {plural(sessions.length, 'day')}
            {pages > 0 && ` · ${plural(pages, 'page')}`}
            {minutes > 0 && ` · ${formatMinutes(minutes)}`}
          </p>
          <div ref={list}>
            <ul className="stagger mt-1.5 divide-y divide-line">{sessions.slice(0, SHOWN).map(row)}</ul>
            {/* The older sessions open beneath the first few. */}
            {sessions.length > SHOWN && (
              <Collapse open={all} id={listId}>
                <ul className="divide-y divide-line border-t border-line">{sessions.slice(SHOWN).map(row)}</ul>
              </Collapse>
            )}
          </div>
          {sessions.length > SHOWN && (
            <button type="button" onClick={() => setAll(!all)} className="min-h-11 text-[13px] text-accent" aria-expanded={all} aria-controls={listId}>
              {all ? 'Show fewer' : `Show all ${sessions.length}`}
            </button>
          )}
        </>
      )}
      {editing && (
        <SessionSheet
          book={book}
          session={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onChanging={(going) => {
            glide.current = going ? flipSnapshot(list.current) : null
          }}
        />
      )}
    </div>
  )
}

/** Where you'd have begun on a day: where the session before it ended, or your page now. */
function suggestedStart(book: BookDetail, day: string, myPage: number | null, except: string | null): number | null {
  const before = book.mySessions.find((s) => s.day < day && s.id !== except)
  if (before) return before.endPage
  return book.mySessions.some((s) => s.id !== except) ? null : myPage
}

function SessionSheet({ book, session, onClose, onChanging }: { book: BookDetail; session: ReadingSession | null; onClose: () => void; onChanging: (going: boolean) => void }) {
  const toast = useToast()
  const form = useRef<HTMLFormElement>(null)
  const fail = (e: unknown) => {
    onChanging(false)
    shakeElement(form.current)
    toast.show(errorMessage(e), { tone: 'error' })
  }
  const log = useLogSession(book.edition.id)
  const remove = useDeleteSession(book.edition.id)
  const [today] = useState(() => localDay())
  const { me } = useMe()
  const myPage = book.readers.find((r) => r.userId === me.id)?.progressPage ?? null
  const [day, setDay] = useState(session?.day ?? today)
  const initialStart = session ? session.startPage : suggestedStart(book, today, myPage, null)
  const [from, setFrom] = useState(initialStart === null ? '' : String(initialStart))
  const [to, setTo] = useState(session ? String(session.endPage) : '')
  const [minutes, setMinutes] = useState(session?.minutes ? String(session.minutes) : '')
  const total = book.edition.pageCount

  const fromN = from === '' ? null : Number(from)
  const toN = Number(to)
  const minutesN = minutes === '' ? null : Number(minutes)
  const clash = book.mySessions.find((s) => s.day === day && s.id !== session?.id)
  const problem =
    !day || day > today
      ? 'Choose a day up to today.'
      : to === ''
        ? null
        : fromN !== null && toN < fromN
          ? 'The page you stopped on is before the one you started on.'
          : minutesN !== null && (minutesN < 1 || minutesN > 1440)
            ? 'Minutes are from 1 to 1,440.'
            : null
  const valid = to !== '' && !problem

  const save = () => {
    onChanging(true)
    log.mutate(
      { day, ...(fromN === null ? {} : { startPage: fromN }), endPage: toN, minutes: minutesN, ...(session && session.day !== day ? { replaces: session.id } : {}) },
      {
        onSuccess: () => {
          toast.show(session ? 'Session updated' : 'Session logged')
          onClose()
        },
        onError: fail,
      },
    )
  }

  return (
    <Sheet open onClose={onClose} title={session ? 'Reading session' : 'Log a session'}>
      <form
        ref={form}
        className="space-y-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save()
        }}
      >
        <TextField
          label="Day"
          type="date"
          value={day}
          max={today}
          min="1900-01-01"
          onChange={(e) => {
            setDay(e.target.value)
            if (!session && e.target.value) {
              const start = suggestedStart(book, e.target.value, myPage, null)
              setFrom(start === null ? '' : String(start))
            }
          }}
          hint={clash ? `You already have ${formatDay(clash.day)}: saving replaces it.` : undefined}
          required
        />
        <div className="flex gap-3">
          <TextField label="From page" inputMode="numeric" className="flex-1" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ''))} hint="If you know it" />
          <TextField
            label="To page"
            inputMode="numeric"
            className="flex-1"
            value={to}
            onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))}
            hint={total ? `of ${total.toLocaleString()}` : undefined}
            autoFocus={!session}
            required
          />
        </div>
        <div>
          <TextField label="Minutes (optional)" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))} />
          <div className="mt-2 flex flex-wrap gap-2">
            {[15, 30, 45, 60, 90].map((n) => (
              <Chip key={n} active={minutes === String(n)} onClick={() => setMinutes(minutes === String(n) ? '' : String(n))}>
                {n < 60 ? `${n} min` : formatMinutes(n)}
              </Chip>
            ))}
          </div>
        </div>
        {problem && (
          <p className="text-[15px] text-danger" role="alert">
            {problem}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!valid} busy={log.isPending}>
          {session ? 'Save' : 'Log session'}
        </Button>
        {session && (
          <Button
            variant="quiet-danger"
            className="w-full"
            disabled={remove.isPending}
            onClick={() => {
              onChanging(true)
              remove.mutate(session.id, {
                onSuccess: () => {
                  toast.show('Session removed')
                  onClose()
                },
                onError: fail,
              })
            }}

          >
            Remove this session
          </Button>
        )}
      </form>
    </Sheet>
  )
}
