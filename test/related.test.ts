import { afterEach, describe, expect, it } from 'vitest'
import type { RelatedResponse } from '../shared/api'
import { api, createWorld, seedEdition, stubFetch } from './helpers'
import { relatedElsewhere, relatedOnShelf, type RelatedSource } from '../worker/recommend/related'
import type { Candidate } from '../worker/recommend/engine'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

// Searches are cached at the edge across tests, so each test uses its own names.
let n = 0
const unique = (label: string) => `${label} ${++n}q`

const tolkien = { key: 'OL26320A', name: 'J.R.R. Tolkien' }
const hobbit: RelatedSource = { title: 'The Hobbit', authors: [tolkien], subjects: ['Fantasy', 'Dragons', 'Quests'], series: null }

function candidate(overrides: Partial<Candidate>): Candidate {
  n++
  return {
    workId: `OL${n}W`,
    title: `Candidate ${n}`,
    authorNames: [`Author ${n}`],
    authorKeys: [`OL${n}A`],
    coverId: 1,
    coverEditionId: null,
    year: 2000,
    ratingsAverage: 4,
    ratingsCount: 100,
    wantToRead: 10,
    subjects: [],
    trending: false,
    ...overrides,
  }
}

describe('more like this', () => {
  it('finds books on the shelf by the same author or sharing two subjects', () => {
    const books = [
      { id: 'silmarillion', title: 'The Silmarillion', authors: [tolkien], subjects: [], series: null },
      { id: 'eragon', title: 'Eragon', authors: [{ key: 'OL1A', name: 'Christopher Paolini' }], subjects: ['Dragons', 'Fantasy fiction'], series: null },
      { id: 'one subject', title: 'Dragon Facts', authors: [{ key: 'OL2A', name: 'Someone' }], subjects: ['Dragons'], series: null },
      { id: 'same series', title: 'The Two Towers', authors: [{ key: 'OL3A', name: 'Other' }], subjects: ['Fantasy', 'Quests'], series: 'Middle-earth' },
    ]
    const matches = relatedOnShelf({ ...hobbit, series: 'middle-earth' }, books)
    expect(matches.map((m) => [m.book.id, m.reason])).toEqual([
      ['silmarillion', 'Also by J.R.R. Tolkien'],
      ['eragon', 'Also about fantasy and dragons'],
    ])
  })

  it('finds books on Open Library, leaving out what the household has, the book itself and junk', () => {
    const matches = relatedElsewhere(
      hobbit,
      [
        candidate({ title: 'Unfinished Tales', authorKeys: [tolkien.key], authorNames: [tolkien.name] }),
        candidate({ title: 'The Hobbit', authorKeys: [tolkien.key], authorNames: [tolkien.name], workId: 'OL999W' }), // another work id for itself
        candidate({ title: 'Owned One', subjects: ['Fantasy'], workId: 'OL123W' }),
        candidate({ title: 'Dragon Box Set 5 Books', subjects: ['Dragons'] }),
        candidate({ title: 'Earthsea', subjects: ['Fantasy', 'Dragons'] }),
        candidate({ title: 'Tax Law', subjects: ['Taxation'] }),
      ],
      { workIds: new Set(['OL123W']), bookKeys: new Set() },
    )
    expect(matches.map((m) => [m.book.title, m.reason])).toEqual([
      ['Unfinished Tales', 'Also by J.R.R. Tolkien'],
      ['Earthsea', 'Also about fantasy and dragons'],
    ])
  })

  it('serves both through the API, only for books the household can see', async () => {
    const { alex, sam, eve } = await createWorld()
    const author = `OL${++n}77A`
    const [s1, s2] = [unique('Elvish'), unique('Wizardry')]
    const book = (title: string, extra: Record<string, unknown>) => seedEdition({ title, openLibraryWorkId: `OL${++n}5W`, ...extra })
    const hobbitId = await book('The Hobbit', { authors: [{ name: 'J.R.R. Tolkien', openLibraryId: author }], subjects: [s1, s2] })
    await api(alex, 'POST', '/api/library', { editionId: hobbitId, owner: 'me' })
    const silId = await seedEdition({ title: 'The Silmarillion', authors: [{ name: 'J.R.R. Tolkien', openLibraryId: author }], openLibraryWorkId: 'OL27513W' })
    await api(sam, 'POST', '/api/library', { editionId: silId, owner: 'ours' })
    // Read by Sam from the library: in the household, not on the shelf.
    const earthsea = await book('Earthsea', { subjects: [s1, s2] })
    await api(sam, 'PUT', `/api/library/books/${earthsea}/status`, { status: 'read' })
    // Eve's copy by the same author never shows up.
    const evesId = await book('Eve’s Tolkien', { authors: [{ name: 'J.R.R. Tolkien', openLibraryId: author }] })
    await api(eve, 'POST', '/api/library', { editionId: evesId, owner: 'me' })

    const stub = stubFetch({
      'https://openlibrary.org/search.json': (url: URL) => {
        const q = url.searchParams.get('q') ?? ''
        const docs = q.startsWith('author_key:')
          ? [
              { key: '/works/OL27513W', title: 'The Silmarillion', author_name: ['J.R.R. Tolkien'], author_key: [author], cover_i: 1 },
              { key: '/works/OL7001W', title: 'Unfinished Tales', author_name: ['J.R.R. Tolkien'], author_key: [author], cover_i: 2, ratings_average: 4.2, ratings_count: 80 },
            ]
          : [{ key: '/works/OL7002W', title: 'A Wizard Book', author_name: ['Someone'], author_key: ['OL7002A'], cover_i: 3, subject: [s1] }]
        return Response.json({ docs })
      },
    })
    restore = stub.restore

    const res = await api<RelatedResponse>(alex, 'GET', `/api/library/books/${hobbitId}/related`)
    expect(res.status).toBe(200)
    expect(res.body.onShelf.map((b) => [b.title, b.owned, b.reason])).toEqual([
      ['The Silmarillion', true, 'Also by J.R.R. Tolkien'],
      ['Earthsea', false, `Also about ${s1.toLowerCase()} and ${s2.toLowerCase()}`],
    ])
    expect(res.body.elsewhere.map((b) => [b.title, b.workId, b.reason])).toEqual([
      ['Unfinished Tales', 'OL7001W', 'Also by J.R.R. Tolkien'],
      ['A Wizard Book', 'OL7002W', `Also about ${s1.toLowerCase()}`],
    ])
    expect((await api(eve, 'GET', `/api/library/books/${hobbitId}/related`)).status).toBe(404)
  })
})
