import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, WishlistResponse, WorkDetail } from '../shared/api'
import { api, createWorld, stubFetch } from './helpers'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

const OL = 'https://openlibrary.org'
const edition = (id: string, extra: Record<string, unknown>) => ({
  key: `/books/${id}`,
  title: 'Pride and Prejudice',
  works: [{ key: '/works/OL66554W' }],
  authors: [{ key: '/authors/OL21594A' }],
  ...extra,
})

/** One work with three editions: French with a cover, English without, English with. */
function stubOpenLibrary() {
  const stub = stubFetch({
    [`${OL}/works/OL66554W.json`]: {
      key: '/works/OL66554W',
      title: 'Pride and Prejudice',
      authors: [{ author: { key: '/authors/OL21594A' } }],
      description: { type: '/type/text', value: 'A novel of manners.' },
      first_publish_date: '1853', // a later printing's date: the search index knows better
      covers: [-1, 14348537],
      subjects: ['Courtship', 'England'],
    },
    [`${OL}/search.json`]: { docs: [{ key: '/works/OL66554W', first_publish_year: 1813 }] },
    [`${OL}/authors/OL21594A`]: { key: '/authors/OL21594A', name: 'Jane Austen' },
    [`${OL}/works/OL66554W/editions`]: {
      entries: [
        edition('OL1M', { isbn_13: ['9782070338665'], covers: [1], languages: [{ key: '/languages/fre' }] }),
        edition('OL2M', { isbn_13: ['9780141439518'], languages: [{ key: '/languages/eng' }] }),
        edition('OL3M', { isbn_13: ['9780141199078'], covers: [3], languages: [{ key: '/languages/eng' }] }),
      ],
    },
    [`${OL}/books/OL3M.json`]: edition('OL3M', { isbn_13: ['9780141199078'], covers: [3], publishers: ['Penguin'] }),
    [`${OL}/books/OL2M.json`]: edition('OL2M', { isbn_13: ['9780141439518'], publishers: ['Penguin Classics'] }),
  })
  restore = stub.restore
  return stub.calls
}

describe('wishing for a book, not an edition', () => {
  it('shows a book before choosing an edition', async () => {
    const { alex } = await createWorld()
    stubOpenLibrary()
    const res = await api<WorkDetail>(alex, 'GET', '/api/books/works/OL66554W')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      openLibraryWorkId: 'OL66554W',
      title: 'Pride and Prejudice',
      authors: 'Jane Austen',
      description: 'A novel of manners.',
      firstPublishYear: 1813,
      coverUrl: 'https://covers.openlibrary.org/b/id/14348537-L.jpg',
      subjects: ['Courtship', 'England'],
      owned: false,
      onMyWishlist: false,
    })
    expect((await api(alex, 'GET', '/api/books/works/nonsense')).status).toBe(400)
  })

  it('wishlists the book with a typical English edition, and buying any edition fulfils it', async () => {
    const { alex, sam } = await createWorld()
    stubOpenLibrary()
    const wished = await api<WishlistResponse>(alex, 'POST', '/api/wishlist/works', { workId: 'OL66554W' })
    expect(wished.status).toBe(201)
    const [entry] = wished.body.mine
    expect(entry).toMatchObject({ anyEdition: true, inLibrary: false, edition: { isbn13: '9780141199078', openLibraryEditionId: 'OL3M' } })
    expect((await api<WorkDetail>(alex, 'GET', '/api/books/works/OL66554W')).body.onMyWishlist).toBe(true)

    // Once is enough.
    expect((await api(alex, 'POST', '/api/wishlist/works', { workId: 'OL66554W' })).status).toBe(409)

    // Sam buys a different edition for the shared shelf: Alex's wish is fulfilled.
    const other = (await api<{ edition: { id: string } }>(sam, 'POST', '/api/books/openlibrary/OL2M')).body.edition.id
    expect((await api(sam, 'POST', '/api/library', { editionId: other, owner: 'ours' })).status).toBe(201)
    expect((await api<WishlistResponse>(alex, 'GET', '/api/wishlist')).body.mine).toEqual([])
    expect((await api<WorkDetail>(alex, 'GET', '/api/books/works/OL66554W')).body.owned).toBe(true)
    // ...and wishing for it again is refused, as the household has it.
    expect((await api(alex, 'POST', '/api/wishlist/works', { workId: 'OL66554W' })).status).toBe(409)
  })

  it('brings in a typical edition for adding or marking read without choosing one', async () => {
    const { alex } = await createWorld()
    stubOpenLibrary()
    const res = await api<{ edition: { id: string; openLibraryEditionId: string } }>(alex, 'POST', '/api/books/works/OL66554W/typical')
    expect(res.status).toBe(200)
    expect(res.body.edition.openLibraryEditionId).toBe('OL3M')
    // Asking again reuses the stored edition.
    expect((await api<{ edition: { id: string } }>(alex, 'POST', '/api/books/works/OL66554W/typical')).body.edition.id).toBe(res.body.edition.id)
    expect((await api(alex, 'POST', '/api/books/works/bad/typical')).status).toBe(400)
  })

  it('keeps an edition-specific wish when a different edition is bought', async () => {
    const { alex, sam } = await createWorld()
    stubOpenLibrary()
    const wanted = (await api<{ edition: { id: string } }>(alex, 'POST', '/api/books/openlibrary/OL3M')).body.edition.id
    await api(alex, 'POST', '/api/wishlist', { editionId: wanted })
    const other = (await api<{ edition: { id: string } }>(sam, 'POST', '/api/books/openlibrary/OL2M')).body.edition.id
    await api(sam, 'POST', '/api/library', { editionId: other, owner: 'ours' })
    const mine = (await api<WishlistResponse>(alex, 'GET', '/api/wishlist')).body.mine
    expect(mine.map((e) => [e.edition.openLibraryEditionId, e.anyEdition, e.inLibrary])).toEqual([['OL3M', false, false]])

    // Widening it to any edition keeps one entry.
    const widened = await api<WishlistResponse>(alex, 'POST', '/api/wishlist', { editionId: wanted, anyEdition: true })
    expect(widened.status).toBe(409) // the household already has the book in another edition
  })

  it('moves an any-edition wish to the shelf as its typical edition, and exports the flag', async () => {
    const { alex } = await createWorld()
    stubOpenLibrary()
    const [entry] = (await api<WishlistResponse>(alex, 'POST', '/api/wishlist/works', { workId: 'OL66554W' })).body.mine
    const exported = await api(alex, 'GET', '/api/export')
    expect(exported.body.wishlist).toEqual([expect.objectContaining({ anyEdition: true })])
    const moved = await api<{ book: BookDetail }>(alex, 'POST', `/api/wishlist/${entry!.id}/move-to-library`, { owner: 'me' })
    expect(moved.status).toBe(201)
    expect(moved.body.book.edition.openLibraryEditionId).toBe('OL3M')
    expect((await api<WishlistResponse>(alex, 'GET', '/api/wishlist')).body.mine).toEqual([])
  })
})
