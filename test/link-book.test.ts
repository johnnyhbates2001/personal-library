import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, LookupResponse, TidyResponse } from '../shared/api'
import { api, createWorld, stubFetch } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('linking a hand-entered book', () => {
  it('links it to its Open Library work, filling only the gaps', async () => {
    const { alex, eve } = await createWorld()
    const made = await api<LookupResponse>(alex, 'POST', '/api/books/manual', { title: 'Earthsea (my copy)', authors: 'U. Le Guin', pageCount: 183 })
    expect(made.status).toBe(201)
    const id = made.body.edition.id
    await api(alex, 'POST', '/api/library', { editionId: id, owner: 'ours' })

    let tidy = (await api<TidyResponse>(alex, 'GET', '/api/tidy')).body
    expect(tidy.notLinked.books.map((b) => b.title)).toEqual(['Earthsea (my copy)'])

    restore = stubFetch({
      'https://openlibrary.org/works/OL59791W.json': {
        title: 'A Wizard of Earthsea',
        authors: [{ author: { key: '/authors/OL31353A' } }],
        description: 'A boy with a gift for magic.',
        covers: [123],
        subjects: ['Fantasy', 'Wizards'],
      },
      'https://openlibrary.org/authors/OL31353A.json': { name: 'Ursula K. Le Guin' },
      'https://openlibrary.org/search.json': { docs: [{ key: '/works/OL59791W', first_publish_year: 1968 }] },
    }).restore

    expect((await api(eve, 'POST', `/api/library/books/${id}/link`, { openLibraryWorkId: 'OL59791W' })).status).toBe(404)
    expect((await api(alex, 'POST', `/api/library/books/${id}/link`, { openLibraryWorkId: 'nope' })).status).toBe(400)
    const linked = await api<BookDetail>(alex, 'POST', `/api/library/books/${id}/link`, { openLibraryWorkId: 'OL59791W' })
    expect(linked.status).toBe(200)
    const { edition } = linked.body
    // What you typed stays; the gaps are filled.
    expect(edition).toMatchObject({ title: 'Earthsea (my copy)', authors: 'U. Le Guin', pageCount: 183, openLibraryWorkId: 'OL59791W', description: 'A boy with a gift for magic.' })
    expect(edition.coverUrl).toContain('/b/id/123')
    expect(linked.body.authorLinks.map((a) => a.name)).toEqual(['Ursula K. Le Guin'])

    tidy = (await api<TidyResponse>(alex, 'GET', '/api/tidy')).body
    expect(tidy.notLinked.total).toBe(0)
    // Once is enough.
    expect((await api(alex, 'POST', `/api/library/books/${id}/link`, { openLibraryWorkId: 'OL59791W' })).status).toBe(400)
  })
})
