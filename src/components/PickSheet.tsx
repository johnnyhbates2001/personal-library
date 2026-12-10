import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { PickLength, PickResponse } from '../../shared/api'
import { pickNextRead, useLocations, useSetStatus, useToggleUpNext, type PickFilters } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from './BookCover'
import { Button, Chip, Segmented, Sheet, Spinner } from './ui'
import { BookOpenIcon, CheckIcon, DiceIcon, PinIcon, UpNextIcon } from './icons'
import { useToast } from './Toast'

const LENGTHS: { value: PickLength; label: string; hint: string }[] = [
  { value: 'any', label: 'Any', hint: '' },
  { value: 'short', label: 'Short', hint: 'Under 250 pages' },
  { value: 'medium', label: 'Medium', hint: '250 to 450 pages' },
  { value: 'long', label: 'Long', hint: 'Over 450 pages' },
]

const FILTERS_KEY = 'folio-pick-filters'

function savedFilters(): PickFilters {
  try {
    const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}') as Partial<PickFilters>
    return { who: saved.who === 'both' ? 'both' : 'me', length: LENGTHS.some((l) => l.value === saved.length) ? saved.length! : 'any', location: saved.location ?? null }
  } catch {
    return { who: 'me', length: 'any', location: null }
  }
}

/**
 * "Pick our next read": a random unread book from the shelf, filtered by who
 * hasn't read it, how long it is and where it's kept. Another, and another.
 */
export function PickSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { others } = useMe()
  const places = useLocations()
  const [filters, setFilters] = useState<PickFilters>(savedFilters)
  const [result, setResult] = useState<PickResponse | null>(null)
  const [seen, setSeen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)

  const pick = async (next: PickFilters, exclude: string[]) => {
    setBusy(true)
    setError(null)
    try {
      let res = await pickNextRead(next, exclude)
      // Seen every match: start again from the top.
      if (!res.book && exclude.length) {
        exclude = []
        res = await pickNextRead(next, [])
      }
      setResult(res)
      setSeen(res.book ? [...exclude, res.book.editionId] : exclude)
      setRound((r) => r + 1)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const change = (patch: Partial<PickFilters>) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify(next))
    } catch {
      // Private browsing: just don't remember them.
    }
    // A shown pick refreshes for the new filters.
    if (result) void pick(next, [])
  }

  const close = () => {
    onClose()
    setResult(null)
    setSeen([])
    setError(null)
  }

  const placeList = places.data?.locations ?? []
  const lengthHint = LENGTHS.find((l) => l.value === filters.length)!.hint

  return (
    <Sheet open={open} onClose={close} title="Pick our next read">
      <div className="space-y-4 pt-1 pb-4">
        {others.length > 0 && (
          <Segmented
            label="Who hasn’t read it"
            value={filters.who}
            onChange={(who) => change({ who })}
            options={[
              { value: 'me', label: 'New to me' },
              { value: 'both', label: 'New to both of us' },
            ]}
          />
        )}
        <div>
          <Segmented label="Length" value={filters.length} onChange={(length) => change({ length })} options={LENGTHS.map((l) => ({ value: l.value, label: l.label }))} />
          {lengthHint && <p className="mt-1.5 text-center text-[13px] text-ink-faint">{lengthHint}</p>}
        </div>
        {placeList.length > 0 && (
          <div className="scroll-x -mx-5 flex gap-2 px-5" role="group" aria-label="Where it’s kept">
            <Chip active={filters.location === null} onClick={() => change({ location: null })}>
              Anywhere
            </Chip>
            {placeList.map((p) => (
              <Chip key={p.name} active={filters.location?.toLowerCase() === p.name.toLowerCase()} onClick={() => change({ location: p.name })}>
                {p.name}
              </Chip>
            ))}
          </div>
        )}

        {error && (
          <p className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}

        {result === null ? (
          <Button size="lg" className="w-full" icon={<DiceIcon />} busy={busy} onClick={() => void pick(filters, [])}>
            Pick a book
          </Button>
        ) : result.book ? (
          <PickedCard key={round} result={result} busy={busy} onAnother={() => void pick(filters, seen)} onDone={close} />
        ) : (
          <div className="rounded-2xl bg-surface p-5 text-center shadow-card">
            <p className="font-display text-[19px] font-medium">Nothing matches</p>
            <p className="mt-1 text-[15px] text-ink-muted">
              {filters.who === 'both' ? 'Every book like that has been read or started by one of you.' : 'You’ve read or started every book like that.'} Try fewer filters.
            </p>
            {busy && <Spinner className="mx-auto mt-3 size-5" />}
          </div>
        )}
      </div>
    </Sheet>
  )
}

function PickedCard({ result, busy, onAnother, onDone }: { result: PickResponse; busy: boolean; onAnother: () => void; onDone: () => void }) {
  const book = result.book!
  const { me } = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const upNext = useToggleUpNext()
  const start = useSetStatus(book.editionId, me.id)
  const [added, setAdded] = useState(book.inMyUpNext)
  const fail = (e: unknown) => toast.show(errorMessage(e), { tone: 'error' })

  return (
    <div>
      <div className="anim-pop flex gap-4 rounded-2xl bg-surface p-4 shadow-card">
        <button type="button" className="tap w-[96px] shrink-0" onClick={() => navigate(`/book/${book.editionId}`)} aria-label={`Open ${book.title}`}>
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        </button>
        <div className="min-w-0 flex-1 py-0.5">
          <p className="font-display text-[20px] leading-tight font-medium">{book.title}</p>
          {book.authors && <p className="mt-1 truncate text-[15px] text-ink-muted">{book.authors}</p>}
          <p className="mt-2 text-[14px] text-ink-muted">
            {[book.series && (book.seriesNumber ? `${book.series} #${book.seriesNumber}` : book.series), book.pageCount && `${book.pageCount} pages`].filter(Boolean).join(' · ')}
          </p>
          {book.locations.length > 0 && (
            <p className="mt-1 flex items-center gap-1 text-[14px] text-ink-muted">
              <PinIcon className="size-4 shrink-0" />
              <span className="truncate">{book.locations.join(', ')}</span>
            </p>
          )}
          <p className="mt-2 text-[13px] text-ink-faint">{result.matches === 1 ? 'The only match' : `One of ${result.matches} matches`}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button
          variant="secondary"
          icon={added ? <CheckIcon /> : <UpNextIcon />}
          disabled={added}
          busy={upNext.isPending}
          onClick={() =>
            upNext.mutate(
              { editionId: book.editionId, add: true },
              {
                onSuccess: () => {
                  setAdded(true)
                  toast.show('Added to your Up Next')
                },
                onError: fail,
              },
            )
          }
        >
          {added ? 'In Up Next' : 'Up Next'}
        </Button>
        <Button
          icon={<BookOpenIcon />}
          busy={start.isPending}
          onClick={() =>
            start.mutate('reading', {
              onSuccess: () => {
                onDone()
                navigate(`/book/${book.editionId}`)
              },
              onError: fail,
            })
          }
        >
          Start reading
        </Button>
      </div>
      <Button variant="ghost" className="mt-2 w-full" icon={<DiceIcon />} busy={busy} disabled={result.matches < 2} onClick={onAnother}>
        {result.matches < 2 ? 'No others match' : 'Pick another'}
      </Button>
    </div>
  )
}
