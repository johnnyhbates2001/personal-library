import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useSetRating } from '../api/queries'
import { useMe } from '../auth/AuthProvider'
import { errorMessage } from '../api/client'
import { BookCover } from './BookCover'
import { StarRating } from './StarRating'
import { Button } from './ui'
import { useToast } from './Toast'
import { reducedMotion } from '../lib/motion'
import { haptic } from '../lib/feedback'

interface Finished {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  rating: number | null
}

let finished: Finished | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

/** A moment for finishing a book: the cover rises in a burst of light, and you can rate it there and then. */
export function celebrate(book: Finished) {
  finished = book
  haptic()
  emit()
}

/** Where the celebration shows. One, in the signed-in layout. */
export function CelebrationHost() {
  const book = useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => finished,
    () => null,
  )
  const [leaving, setLeaving] = useState(false)
  const close = () => {
    if (reducedMotion()) {
      finished = null
      emit()
      return
    }
    setLeaving(true)
    setTimeout(() => {
      setLeaving(false)
      finished = null
      emit()
    }, 260)
  }
  useEffect(() => {
    if (!book) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  if (!book) return null
  return createPortal(<Celebration key={book.editionId} book={book} leaving={leaving} onClose={close} />, document.body)
}

const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2) * 0.2
  const reach = 110 + (i % 3) * 30
  return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, delay: (i % 4) * 30, size: 5 + (i % 3) * 2 }
})

function Celebration({ book, leaving, onClose }: { book: Finished; leaving: boolean; onClose: () => void }) {
  const { me } = useMe()
  const toast = useToast()
  const setRating = useSetRating(book.editionId, me.id)
  const [rating, setLocal] = useState(book.rating)
  const rate = (n: number) => {
    const next = n === rating ? null : n
    setLocal(next)
    setRating.mutate(next, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={`You finished ${book.title}`} className={`fixed inset-0 z-[65] flex items-center justify-center px-8 ${leaving ? 'anim-out-fade' : ''}`}>
      <div className="anim-fade absolute inset-0 bg-[rgb(8_6_5/0.82)] backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative flex w-full max-w-xs flex-col items-center text-center">
        <div className="relative">
          {/* Light spreading from behind the cover, then sparks. */}
          <span aria-hidden="true" className="absolute inset-[-30%] rounded-full bg-[radial-gradient(circle,var(--glow),transparent_65%)] [animation:fade-in_900ms_ease-out_both]" />
          <span
            aria-hidden="true"
            className="absolute top-1/2 left-1/2 -mt-[90px] -ml-[90px] size-[180px] rounded-full border-2 border-accent [animation:ring-burst_900ms_200ms_var(--ease-out-soft)_both]"
          />
          {SPARKS.map((s, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="absolute top-1/2 left-1/2 rounded-full bg-accent"
              style={{
                width: s.size,
                height: s.size,
                marginLeft: -s.size / 2,
                marginTop: -s.size / 2,
                ['--dx' as string]: `${s.dx}px`,
                ['--dy' as string]: `${s.dy}px`,
                animation: `spark 800ms ${260 + s.delay}ms var(--ease-out-soft) both`,
              }}
            />
          ))}
          <div className="anim-pop relative w-[150px] [animation-duration:620ms]">
            <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} size="L" eager />
          </div>
        </div>
        <p className="eyebrow anim-rise mt-8 text-accent [animation-delay:280ms]">Finished</p>
        <h2 className="font-display anim-rise mt-2 text-[28px] leading-tight text-balance text-[#f2ebe1] [animation-delay:340ms]">{book.title}</h2>
        <p className="anim-rise mt-4 text-[14px] text-[#cfc5b8] [animation-delay:420ms]">How was it?</p>
        <div className="anim-rise mt-1 [animation-delay:460ms]">
          <StarRating value={rating} onChange={rate} size="lg" />
        </div>
        <Button size="lg" className="anim-rise mt-7 w-full [animation-delay:520ms]" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  )
}
