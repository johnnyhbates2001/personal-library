import { describe, expect, it } from 'vitest'
import { buyLinks } from './buyLinks'

describe('buy links', () => {
  it('searches new-book shops by ISBN and second-hand shops by title and author', () => {
    const links = buyLinks({ title: 'Pride and Prejudice', authors: 'Jane Austen, Vivien Jones', isbn13: '9780141439518' })
    expect(links).toEqual([
      { shop: 'Waterstones', url: 'https://www.waterstones.com/books/search/term/9780141439518' },
      { shop: 'World of Books', url: 'https://www.worldofbooks.com/en-gb/search?q=Pride%20and%20Prejudice%20Jane%20Austen' },
      { shop: 'Bookshop.org', url: 'https://uk.bookshop.org/search?keywords=9780141439518' },
      { shop: 'Amazon', url: 'https://www.amazon.co.uk/s?k=9780141439518&i=stripbooks' },
    ])
  })

  it('falls back to title and author without a usable ISBN, and escapes them', () => {
    const links = buyLinks({ title: 'Cats & Dogs?', authors: null, isbn13: null })
    expect(links.every((l) => l.url.includes('Cats%20%26%20Dogs%3F'))).toBe(true)
    expect(buyLinks({ title: 'X', authors: 'Y', isbn13: '12345' })[0]!.url).toBe('https://www.waterstones.com/books/search/term/X%20Y')
  })
})
