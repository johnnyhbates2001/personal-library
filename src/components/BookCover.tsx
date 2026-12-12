import { memo, useState } from 'react'
import { coverAtSize } from '../lib/format'
import { CLOTH, hash } from '../lib/cloth'

interface BookCoverProps {
  title: string
  authors?: string | null
  coverUrl: string | null
  size?: 'M' | 'L'
  className?: string
  /** Load straight away (the book page) rather than lazily (grids). */
  eager?: boolean
}

/**
 * A book cover at a fixed 2:3 ratio. Missing or broken images become a cloth-bound
 * placeholder with the title set in the serif face, so a shelf without covers still
 * looks like a shelf.
 */
export const BookCover = memo(function BookCover({ title, authors, coverUrl, size = 'M', className = '', eager = false }: BookCoverProps) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const src = coverAtSize(coverUrl, size)
  const [cloth, foil] = CLOTH[hash(title) % CLOTH.length]

  return (
    <div data-cover className={`relative aspect-[2/3] overflow-hidden rounded-[4px_8px_8px_4px] shadow-cover ${className}`} style={{ backgroundColor: cloth, containerType: 'inline-size' }}>
      {(!src || failed || !loaded) && (
        <div className="absolute inset-0 flex flex-col justify-between p-[9%] text-left" style={{ color: foil }} aria-hidden={!!src && !failed}>
          <span className="absolute inset-y-0 left-[6%] w-px opacity-25" style={{ background: foil }} />
          {/* Sized to the cover's width (cqw); older iOS falls back to the px class. */}
          <span className="font-display line-clamp-4 pl-[6%] text-[13px] leading-[1.1]" style={{ fontSize: 'clamp(10px, 12cqw, 24px)' }}>
            {title}
          </span>
          {authors && <span className="line-clamp-2 pl-[6%] text-[9px] tracking-wide uppercase opacity-80" style={{ fontSize: 'clamp(8px, 6.5cqw, 13px)' }}>
              {authors}
            </span>}
        </div>
      )}
      {src && !failed && (
        <img
          src={src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={(e) => {
            // Open Library returns a 1×1 pixel for some missing covers.
            if (e.currentTarget.naturalWidth < 10) setFailed(true)
            else setLoaded(true)
          }}
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {/* Subtle spine crease and sheen, so covers feel like objects. */}
      <span className="pointer-events-none absolute inset-y-0 left-0 w-[5%] bg-black/20" />
      <span className="pointer-events-none absolute inset-y-0 left-[5%] w-[4%] bg-gradient-to-r from-white/10 to-transparent" />
      <span className="pointer-events-none absolute inset-0 rounded-[4px_8px_8px_4px] ring-1 ring-black/10 ring-inset" />
    </div>
  )
})
