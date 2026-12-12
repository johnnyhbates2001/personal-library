import { useRef } from 'react'
import { MAX_RATING } from '../../shared/api'
import { StarIcon } from './icons'
import { reducedMotion } from '../lib/motion'

/**
 * Tap a star to rate. The stars that light up pop one after another, from the first to
 * the one you tapped.
 */
export function StarRating({ value, onChange, size = 'md' }: { value: number | null; onChange: (rating: number) => void; size?: 'md' | 'lg' }) {
  const ref = useRef<HTMLDivElement>(null)
  const tap = (n: number) => {
    const was = value ?? 0
    onChange(n)
    if (reducedMotion() || n === value) return
    const stars = ref.current?.querySelectorAll<SVGElement>('svg')
    stars?.forEach((star, i) => {
      if (i >= n) return
      const fresh = i >= was
      star.animate(
        [{ transform: 'scale(1)' }, { transform: `scale(${fresh ? 1.35 : 1.12}) rotate(${fresh ? -8 : 0}deg)`, offset: 0.4 }, { transform: 'scale(1)' }],
        { duration: 380, delay: i * 45, easing: 'cubic-bezier(.3,1.35,.5,1)' },
      )
    })
  }
  return (
    <div ref={ref} role="group" aria-label="Your rating" className="flex gap-1.5">
      {Array.from({ length: MAX_RATING }, (_, i) => i + 1).map((n) => {
        const filled = value !== null && n <= value
        return (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n === 1 ? '' : 's'}${n === value ? ' (tap to clear)' : ''}`}
            aria-pressed={n === value}
            onClick={() => tap(n)}
            className={`tap flex items-center justify-center text-accent ${size === 'lg' ? 'size-12' : 'size-11'}`}
          >
            <StarIcon filled={filled} className={`${size === 'lg' ? 'size-[34px]' : 'size-[30px]'} transition-[fill] duration-[var(--dur-micro)]`} strokeWidth={1.4} />
          </button>
        )
      })}
    </div>
  )
}
