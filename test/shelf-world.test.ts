import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, CountriesResponse, LibraryPage, LocationsResponse, PickResponse } from '../shared/api'
import { enrichAuthors } from '../worker/services/series'
import { shortCountryName } from '../worker/services/countries'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

const own = async (user: TestUser, editionId: string, extra: Record<string, unknown> = {}) => {
  const res = await api<{ book: BookDetail }>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true, ...extra })
  expect(res.status).toBe(201)
  return res.body.book
}
const markRead = (user: TestUser, editionId: string) => api(user, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
const setSeries = (editionId: string, name: string, number: string) =>
  env.DB.prepare('UPDATE editions SET series_name = ?, series_number = ? WHERE id = ?').bind(name, number, editionId).run()

describe('where each copy lives', () => {
  it('records a place per copy, reusing the household’s spelling, and filters and searches by it', async () => {
    const { alex, sam } = await createWorld()
    const a = await seedEdition({ title: 'Atlas' })
    const b = await seedEdition({ title: 'Bramble' })
    const c = await seedEdition({ title: 'Cobble' })
    const bookA = await own(alex, a, { location: '  Living   room ' })
    expect(bookA.copies[0]!.location).toBe('Living room')
    const bookB = await own(sam, b)
    expect(bookB.copies[0]!.location).toBeNull()
    await own(sam, c)

    // Sam types it differently: it files with the existing place.
    const moved = await api<BookDetail>(sam, 'PUT', `/api/library/copies/${bookB.copies[0]!.id}/location`, { location: 'living ROOM' })
    expect(moved.status).toBe(200)
    expect(moved.body.copies[0]!.location).toBe('Living room')

    const places = await api<LocationsResponse>(alex, 'GET', '/api/locations')
    expect(places.body).toEqual({ locations: [{ name: 'Living room', count: 2 }], unplaced: 1 })

    const inRoom = await api<LibraryPage>(alex, 'GET', '/api/library?location=living%20room&sort=title')
    expect(inRoom.body.books.map((x) => x.title)).toEqual(['Atlas', 'Bramble'])
    expect(inRoom.body.books[0]!.copies[0]!.location).toBe('Living room')
    const nowhere = await api<LibraryPage>(alex, 'GET', '/api/library?location=__none__')
    expect(nowhere.body.books.map((x) => x.title)).toEqual(['Cobble'])
    const search = await api<LibraryPage>(alex, 'GET', '/api/library?q=living')
    expect(search.body.total).toBe(2)

    // Clearing it.
    const cleared = await api<BookDetail>(alex, 'PUT', `/api/library/copies/${bookA.copies[0]!.id}/location`, { location: null })
    expect(cleared.body.copies[0]!.location).toBeNull()
    expect((await api(alex, 'PUT', `/api/library/copies/${bookA.copies[0]!.id}/location`, {})).status).toBe(400)
    expect((await api(alex, 'PUT', `/api/library/copies/${bookA.copies[0]!.id}/location`, { location: 'x'.repeat(81) })).status).toBe(400)

    // The export carries it.
    const exported = await api(sam, 'GET', '/api/export')
    expect(exported.body.library.map((l: { location: string | null }) => l.location)).toContain('Living room')
  })

  it('keeps places private to the household', async () => {
    const { alex, eve } = await createWorld()
    const book = await own(alex, await seedEdition(), { location: 'Attic' })
    expect((await api(eve, 'PUT', `/api/library/copies/${book.copies[0]!.id}/location`, { location: 'Mine now' })).status).toBe(404)
    expect((await api<LocationsResponse>(eve, 'GET', '/api/locations')).body).toEqual({ locations: [], unplaced: 0 })
    expect((await api<LibraryPage>(eve, 'GET', '/api/library?q=attic')).body.total).toBe(0)
    expect((await api(null, 'GET', '/api/locations')).status).toBe(401)
  })
})

describe('special copies', () => {
  it('tags a copy with a note, filters by it, exports it and clears it', async () => {
    const { alex, sam, eve } = await createWorld()
    const signed = await own(alex, await seedEdition({ title: 'Signed one' }))
    await own(alex, await seedEdition({ title: 'Ordinary' }))
    const copyId = signed.copies[0]!.id
    expect(signed.copies[0]!.special).toBeNull()

    // Sam can mark Alex's copy (anyone in the household can); tags come back in a fixed order.
    const marked = await api<BookDetail>(sam, 'PUT', `/api/library/copies/${copyId}/special`, { tags: ['sentimental', 'signed'], note: ' Signed at Hay, 2019 ' })
    expect(marked.status).toBe(200)
    expect(marked.body.copies[0]!.special).toEqual({ tags: ['signed', 'sentimental'], note: 'Signed at Hay, 2019' })

    const list = await api<LibraryPage>(alex, 'GET', '/api/library?special=1')
    expect(list.body.books.map((b) => [b.title, b.copies[0]!.special])).toEqual([['Signed one', true]])
    expect((await api<LibraryPage>(alex, 'GET', '/api/library?sort=title')).body.books.map((b) => b.copies[0]!.special)).toEqual([false, true])

    const exported = await api(alex, 'GET', '/api/export')
    expect(exported.body.library.find((l: { special: unknown }) => l.special)?.special).toEqual({ tags: ['signed', 'sentimental'], note: 'Signed at Hay, 2019' })

    // A note alone is enough to make it special.
    const noteOnly = await api<BookDetail>(alex, 'PUT', `/api/library/copies/${copyId}/special`, { tags: [], note: 'Grandad’s copy' })
    expect(noteOnly.body.copies[0]!.special).toEqual({ tags: [], note: 'Grandad’s copy' })
    const cleared = await api<BookDetail>(alex, 'PUT', `/api/library/copies/${copyId}/special`, { tags: [], note: null })
    expect(cleared.body.copies[0]!.special).toBeNull()

    expect((await api(alex, 'PUT', `/api/library/copies/${copyId}/special`, { tags: ['stolen'] })).status).toBe(400)
    expect((await api(alex, 'PUT', `/api/library/copies/${copyId}/special`, { tags: 'signed' })).status).toBe(400)
    expect((await api(alex, 'PUT', `/api/library/copies/${copyId}/special`, { note: 'x'.repeat(301) })).status).toBe(400)
    expect((await api(eve, 'PUT', `/api/library/copies/${copyId}/special`, { tags: ['signed'] })).status).toBe(404)
  })
})

describe('pick our next read', () => {
  it('picks only unread books at home, honouring who, length, place and exclusions', async () => {
    const { alex, sam } = await createWorld()
    const short = await seedEdition({ title: 'Short', pageCount: 180 })
    const long = await seedEdition({ title: 'Long', pageCount: 700 })
    const samRead = await seedEdition({ title: 'Sam read it', pageCount: 300 })
    const alexRead = await seedEdition({ title: 'Alex read it', pageCount: 300 })
    const lent = await seedEdition({ title: 'Lent', pageCount: 300 })
    await own(alex, short, { location: 'Bedroom' })
    await own(alex, long, { location: 'Hall' })
    await own(alex, samRead)
    await own(alex, alexRead)
    const lentBook = await own(alex, lent)
    await api(alex, 'POST', `/api/library/copies/${lentBook.copies[0]!.id}/loans`, { borrower: 'Pat' })
    await markRead(sam, samRead)
    await markRead(alex, alexRead)

    const titlesFor = async (query: string) => {
      const seen: string[] = []
      for (;;) {
        const res = await api<PickResponse>(alex, 'GET', `/api/library/pick?${query}&exclude=${seen.join(',')}`)
        expect(res.status).toBe(200)
        if (!res.body.book) return seen.map((id) => titles.get(id)).sort()
        expect(seen).not.toContain(res.body.book.editionId)
        seen.push(res.body.book.editionId)
      }
    }
    const titles = new Map([short, long, samRead, alexRead, lent].map((id, i) => [id, ['Short', 'Long', 'Sam read it', 'Alex read it', 'Lent'][i]]))

    expect(await titlesFor('who=me')).toEqual(['Long', 'Sam read it', 'Short'])
    expect(await titlesFor('who=both')).toEqual(['Long', 'Short'])
    expect(await titlesFor('who=me&length=short')).toEqual(['Short'])
    expect(await titlesFor('who=me&length=long')).toEqual(['Long'])
    expect(await titlesFor('who=me&location=bedroom')).toEqual(['Short'])

    const one = await api<PickResponse>(alex, 'GET', '/api/library/pick?who=me&length=short')
    expect(one.body).toMatchObject({ matches: 1, book: { title: 'Short', pageCount: 180, locations: ['Bedroom'], inMyUpNext: false } })
    expect((await api(alex, 'GET', '/api/library/pick?who=everyone')).status).toBe(400)
  })

  it('skips later books in a series until you’ve read an earlier one', async () => {
    const { alex } = await createWorld()
    const first = await seedEdition({ title: 'First' })
    const second = await seedEdition({ title: 'Second' })
    const fourth = await seedEdition({ title: 'Fourth' }) // the only one owned of its own series
    await setSeries(first, 'Saga', '1')
    await setSeries(second, 'Saga', '2')
    await setSeries(fourth, 'Other Saga', '4')
    for (const id of [first, second, fourth]) await own(alex, id)

    const picks = async () => {
      const seen: string[] = []
      for (;;) {
        const res = await api<PickResponse>(alex, 'GET', `/api/library/pick?exclude=${seen.join(',')}`)
        if (!res.body.book) return seen
        seen.push(res.body.book.editionId)
      }
    }
    expect((await picks()).sort()).toEqual([first, fourth].sort())
    await markRead(alex, first)
    expect((await picks()).sort()).toEqual([second, fourth].sort())
  })
})

describe('around the world', () => {
  const row = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }]))
  const sparql = (rows: Record<string, string>[]) => Response.json({ results: { bindings: rows.map(row) } })

  function stubWikidata(options: { down?: boolean } = {}) {
    const stub = stubFetch({
      'https://query.wikidata.org/sparql': (url: URL) => {
        if (options.down) return new Response('busy', { status: 503 })
        const q = url.searchParams.get('query') ?? ''
        if (q.includes('VALUES ?ol')) {
          // Two citizenships: the one matching the birthplace wins.
          return sparql([
            { ol: 'OL1A', cIso: '528', cName: 'Kingdom of the Netherlands', bIso: '392', bName: 'Japan' },
            { ol: 'OL1A', cIso: '392', cName: 'Japan', bIso: '392', bName: 'Japan' },
          ])
        }
        // By name: Ann has only a birthplace; "Common Name" is two different people.
        const p = (q: string) => `http://www.wikidata.org/entity/${q}`
        return sparql([
          { name: 'Ann Author', person: p('Q1'), bIso: '250', bName: 'France' },
          { name: 'Common Name', person: p('Q2'), cIso: '840', cName: 'United States' },
          { name: 'Common Name', person: p('Q3'), cIso: '124', cName: 'Canada' },
        ])
      },
    })
    restore = stub.restore
  }

  it('looks up author countries, then maps read books and the shelf by country', async () => {
    const { alex, sam, eve } = await createWorld()
    const tokyo = await seedEdition({ title: 'Tokyo', authors: [{ name: 'Kaz Writer', openLibraryId: 'OL1A' }] })
    const paris = await seedEdition({ title: 'Paris', authors: [{ name: 'Ann Author', openLibraryId: null }] })
    const both = await seedEdition({
      title: 'Together',
      authors: [
        { name: 'Ann Author', openLibraryId: null },
        { name: 'Kaz Writer', openLibraryId: 'OL1A' },
      ],
    })
    const mystery = await seedEdition({ title: 'Mystery', authors: [{ name: 'Common Name', openLibraryId: null }] })
    for (const id of [tokyo, paris, both, mystery]) await own(alex, id)

    stubWikidata({ down: true })
    expect(await enrichAuthors(env)).toBe(0) // nothing marked: tried again later
    restore!()
    stubWikidata()
    expect(await enrichAuthors(env)).toBeGreaterThanOrEqual(3)
    const authors = await env.DB.prepare('SELECT name, country_code, country_name FROM authors ORDER BY name').all()
    expect(authors.results).toEqual([
      { name: 'Ann Author', country_code: '250', country_name: 'France' },
      { name: 'Common Name', country_code: null, country_name: null },
      { name: 'Kaz Writer', country_code: '392', country_name: 'Japan' },
    ])
    expect(await enrichAuthors(env)).toBe(0) // all checked recently

    await markRead(alex, tokyo)
    await markRead(alex, both)
    await markRead(alex, mystery)
    await markRead(sam, paris)

    const mine = await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=me')
    expect(mine.body.total).toBe(3)
    expect(mine.body.unknown).toBe(1)
    expect(mine.body.countries.map((c) => [c.name, c.books.map((b) => b.title)])).toEqual([
      ['Japan', ['Together', 'Tokyo']],
      ['France', ['Together']],
    ])

    const samsViaAlex = await api<CountriesResponse>(alex, 'GET', `/api/countries?scope=member:${sam.id}`)
    expect(samsViaAlex.body.countries.map((c) => c.code)).toEqual(['250'])

    const shelf = await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=shelf')
    expect(shelf.body).toMatchObject({ total: 4, unknown: 1 })
    expect(shelf.body.countries.map((c) => [c.code, c.books.length])).toEqual([
      ['250', 2],
      ['392', 2],
    ])

    // Another household can't peek, and sees nothing of ours.
    expect((await api(eve, 'GET', `/api/countries?scope=member:${alex.id}`)).status).toBe(400)
    expect((await api<CountriesResponse>(eve, 'GET', '/api/countries?scope=shelf')).body).toEqual({ basis: 'authors', countries: [], unknown: 0, total: 0, toRead: [] })
    expect((await api(alex, 'GET', '/api/countries?scope=planet')).status).toBe(400)
    expect(shortCountryName('Kingdom of the Netherlands')).toBe('Netherlands')
    expect(shortCountryName('Japan')).toBe('Japan')
  })
})
