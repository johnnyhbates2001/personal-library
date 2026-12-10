/**
 * Where to buy a book: search links for a few UK booksellers. Folio has no deals
 * with any of them and sends nothing but the search itself (the ISBN, or the title
 * and author).
 */

export interface BuyLink {
  shop: string
  url: string
}

export interface BuyableBook {
  title: string
  authors: string | null
  isbn13: string | null
}

const SHOPS: { shop: string; search: (q: string) => string; byIsbn: boolean }[] = [
  { shop: 'Waterstones', search: (q) => `https://www.waterstones.com/books/search/term/${encodeURIComponent(q)}`, byIsbn: true },
  // Second-hand: any edition will do, so search by title rather than this ISBN.
  { shop: 'World of Books', search: (q) => `https://www.worldofbooks.com/en-gb/search?q=${encodeURIComponent(q)}`, byIsbn: false },
  { shop: 'Bookshop.org', search: (q) => `https://uk.bookshop.org/search?keywords=${encodeURIComponent(q)}`, byIsbn: true },
  { shop: 'Amazon', search: (q) => `https://www.amazon.co.uk/s?k=${encodeURIComponent(q)}&i=stripbooks`, byIsbn: true },
]

export function buyLinks(book: BuyableBook): BuyLink[] {
  const firstAuthor = book.authors?.split(',')[0]?.trim()
  const words = [book.title.trim(), firstAuthor].filter(Boolean).join(' ')
  const isbn = book.isbn13 && /^97[89]\d{10}$/.test(book.isbn13) ? book.isbn13 : null
  return SHOPS.map((s) => ({ shop: s.shop, url: s.search(s.byIsbn && isbn ? isbn : words) }))
}
