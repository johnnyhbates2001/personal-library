import { buyLinks, type BuyableBook } from '../../shared/buyLinks'
import { ExternalIcon } from './icons'

/** Search links to a few booksellers, opened in a new tab. */
export function BuyLinks({ book, compact = false }: { book: BuyableBook; compact?: boolean }) {
  const links = buyLinks(book)
  return (
    <div className={compact ? '' : 'mx-5 mt-5'}>
      {!compact && <h2 className="mb-2 eyebrow">Find it at</h2>}
      <ul className={`grid grid-cols-2 gap-1.5 ${compact ? 'anim-rise mt-3' : ''}`} aria-label="Where to buy">
        {links.map((l) => (
          <li key={l.shop}>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`tap flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-[13px] whitespace-nowrap text-ink ${compact ? 'bg-raised' : 'bg-surface'}`}
            >
              {l.shop}
              <ExternalIcon className="size-3.5 shrink-0 text-ink-muted" strokeWidth={2} />
            </a>
          </li>
        ))}
        <li className="col-span-2 mx-0.5 mt-1 text-[11px] text-ink-faint">Opens the shop’s website. Folio isn’t paid by any of them.</li>
      </ul>
    </div>
  )
}
