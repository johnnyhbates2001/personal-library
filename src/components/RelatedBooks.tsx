import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { RelatedBook } from '../../shared/api'
import { useRelated } from '../api/queries'
import { BookCover } from './BookCover'
import { CheckIcon } from './icons'

/** True once the element has come near the screen, so below-the-fold lists load on demand. */
function useNearScreen<T extends Element>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && setNear(true), { rootMargin: '400px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [near])
  return [ref, near] as const
}

/** "More like this": books by the same author or about the same things, ours first. */
export function RelatedBooks({ editionId }: { editionId: string }) {
  const [ref, near] = useNearScreen<HTMLElement>()
  const related = useRelated(editionId, near)
  const books = related.data ? [...related.data.onShelf, ...related.data.elsewhere] : []
  // Nothing to show (or still waiting to be scrolled to): keep a marker so it can load.
  if (!books.length) return <section ref={ref} aria-hidden="true" className="h-px" />
  return (
    <section ref={ref} className="mt-7">
      <h2 className="px-5 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">More like this</h2>
      <ul className="scroll-x mt-2 flex gap-3.5 px-5 pt-1 pb-2">
        {books.map((b) => (
          <RelatedTile key={b.editionId ?? b.workId} book={b} />
        ))}
      </ul>
    </section>
  )
}

function RelatedTile({ book: b }: { book: RelatedBook }) {
  const where = b.editionId ? (b.owned ? 'On your shelf' : 'In your household') : null
  return (
    <li className="w-[104px] shrink-0">
      <Link
        to={b.editionId ? `/book/${b.editionId}` : `/add/work/${b.workId}`}
        className="tap block"
        aria-label={[b.title, b.authors && `by ${b.authors}`, b.reason, where ?? 'not in Folio'].filter(Boolean).join('. ')}
      >
        <div className="relative w-[84px]">
          <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
          {b.myStatus === 'read' && (
            <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent shadow-card">
              <CheckIcon className="size-3.5" strokeWidth={2.6} />
            </span>
          )}
        </div>
        {where && <p className="mt-1.5 text-[12px] font-semibold text-accent">{where}</p>}
        <p className={`font-display line-clamp-2 text-[13px] leading-tight ${where ? '' : 'mt-1.5'}`}>{b.title}</p>
        <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink-muted">{b.reason}</p>
      </Link>
    </li>
  )
}
