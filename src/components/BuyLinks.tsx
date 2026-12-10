import { buyLinks, type BuyableBook } from '../../shared/buyLinks'

/** Search links to a few booksellers, opened in a new tab. */
export function BuyLinks({ book, compact = false }: { book: BuyableBook; compact?: boolean }) {
  const links = buyLinks(book)
  return (
    <div className={compact ? '' : 'mx-5 mt-5'}>
      {!compact && <h2 className="mb-2 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">Find it at</h2>}
      <ul className={`scroll-x flex gap-2 ${compact ? '-mx-3 px-3' : '-mx-5 px-5'}`} aria-label="Where to buy">
        {links.map((l) => (
          <li key={l.shop} className="shrink-0">
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`tap flex items-center rounded-full bg-surface font-semibold whitespace-nowrap text-accent ring-1 ring-line ${
                compact ? 'min-h-9 px-3 text-[13px]' : 'min-h-11 px-4 text-[15px] shadow-card'
              }`}
            >
              {l.shop}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
