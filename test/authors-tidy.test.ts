import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, AuthorResponse, BookDetail, TidyResponse } from '../shared/api'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const own = async (user: TestUser, editionId: string) => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
}

describe('author pages', () => {
  it('shows the household’s books by an author and their other works', async () => {
    const { alex, sam, eve } = await createWorld()
    const ursula = { name: 'Ursula K. Le Guin', openLibraryId: 'OL31353A' }
    const wizard = await seedEdition({ title: 'A Wizard of Earthsea', authors: [ursula], openLibraryWorkId: 'OL59791W', workTitle: 'A Wizard of Earthsea', publishedDate: '1968', coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' })
    const tombs = await seedEdition({ title: 'The Tombs of Atuan', authors: [ursula], openLibraryWorkId: 'OL59792W', workTitle: 'The Tombs of Atuan', publishedDate: '1971' })
    await own(alex, wizard)
    await api(sam, 'PUT', `/api/library/books/${wizard}/status`, { status: 'read' })
    await api(alex, 'POST', '/api/wishlist', { editionId: tombs })

    restore = stubFetch({
      'https://openlibrary.org/search.json': {
        docs: [
          { key: '/works/OL59791W', title: 'A Wizard of Earthsea', first_publish_year: 1968, cover_i: 1 },
          { key: '/works/OL59800W', title: 'The Left Hand of Darkness', first_publish_year: 1969, cover_i: 2 },
          { key: '/works/OL59801W', title: 'The Dispossessed', first_publish_year: 1974 },
        ],
      },
    }).restore

    const detail = (await api<BookDetail>(alex, 'GET', `/api/library/books/${wizard}`)).body
    expect(detail.authorLinks.map((a) => a.name)).toEqual(['Ursula K. Le Guin'])
    const authorId = detail.authorLinks[0]!.id
    await env.DB.prepare("UPDATE authors SET country_code = 'US', country_name = 'United States' WHERE id = ?").bind(authorId).run()

    const res = await api<AuthorResponse>(alex, 'GET', `/api/authors/${authorId}`)
    expect(res.status).toBe(200)
    expect(res.body.country).toEqual({ code: 'US', name: 'United States' })
    expect(res.body.books.map((b) => [b.title, b.owned, b.onMyWishlist, b.readBy])).toEqual([
      ['A Wizard of Earthsea', true, false, [sam.id]],
      ['The Tombs of Atuan', false, true, []],
    ])
    // Works the household already has are left out of "more by".
    expect(res.body.works?.map((w) => w.title)).toEqual(['The Left Hand of Darkness', 'The Dispossessed'])

    // Another household has none of their books, so no page.
    expect((await api(eve, 'GET', `/api/authors/${authorId}`)).status).toBe(404)
  })
})

describe('tidy up', () => {
  it('lists gaps on the shelf and books owned twice', async () => {
    const { alex, sam } = await createWorld()
    const bare = await seedEdition({ title: 'Bare', pageCount: null, coverUrl: null })
    const fine = await seedEdition({ title: 'Fine', pageCount: 200, coverUrl: 'https://covers.openlibrary.org/b/id/2-L.jpg' })
    const hard = await seedEdition({ title: 'Twice (hardback)', pageCount: 300, coverUrl: 'https://covers.openlibrary.org/b/id/3-L.jpg', openLibraryWorkId: 'OL900W', workTitle: 'Twice' })
    const paper = await seedEdition({ title: 'Twice (paperback)', pageCount: 310, coverUrl: 'https://covers.openlibrary.org/b/id/4-L.jpg', openLibraryWorkId: 'OL900W', workTitle: 'Twice' })
    await own(alex, bare)
    await own(alex, fine)
    await own(alex, hard)
    await own(sam, paper)

    const tidy = (await api<TidyResponse>(alex, 'GET', '/api/tidy')).body
    expect(tidy.noCover.books.map((b) => b.title)).toEqual(['Bare'])
    expect(tidy.noPages.books.map((b) => b.title)).toEqual(['Bare'])
    // Test authors have no country yet.
    expect(tidy.noCountry.total).toBe(4)
    expect(tidy.twoEditions).toEqual([{ workTitle: 'Twice', books: expect.any(Array) }])
    expect(tidy.twoEditions[0]!.books.map((b) => b.title)).toEqual(['Twice (hardback)', 'Twice (paperback)'])
  })
})
