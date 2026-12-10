import { describe, expect, it } from 'vitest'
import type { BookDetail, LibraryPage, TagResponse, TagsResponse } from '../shared/api'
import { api, createWorld, seedEdition } from './helpers'

const setTags = (user: Parameters<typeof api>[0], editionId: string, tags: unknown) => api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/tags`, { tags })

describe('tags and collections', () => {
  it('tags a book for the whole household, tidying names and spellings', async () => {
    const { alex, sam } = await createWorld()
    const dune = await seedEdition({ title: 'Dune' })
    await api(alex, 'POST', '/api/library', { editionId: dune, owner: 'ours' })

    const tagged = await setTags(alex, dune, ['  Summer   reads ', 'Classics', 'classics', ''])
    expect(tagged.status).toBe(200)
    expect(tagged.body.tags).toEqual(['Classics', 'Summer reads'])

    // Sam sees the same tags, and a new spelling files with the household's.
    expect((await api<BookDetail>(sam, 'GET', `/api/library/books/${dune}`)).body.tags).toEqual(['Classics', 'Summer reads'])
    const emma = await seedEdition({ title: 'Emma' })
    await api(sam, 'POST', '/api/library', { editionId: emma, owner: 'me' })
    expect((await setTags(sam, emma, ['CLASSICS'])).body.tags).toEqual(['Classics'])

    const list = await api<TagsResponse>(sam, 'GET', '/api/tags')
    expect(list.body.tags.map((t) => [t.name, t.count])).toEqual([
      ['Classics', 2],
      ['Summer reads', 1],
    ])

    // Taking tags off leaves the rest.
    expect((await setTags(alex, dune, ['Summer reads'])).body.tags).toEqual(['Summer reads'])
    expect((await setTags(alex, dune, [])).body.tags).toEqual([])
  })

  it('keeps tags to books the household can see, and to sensible names', async () => {
    const { alex, eve } = await createWorld()
    const dune = await seedEdition({ title: 'Dune' })
    // Nobody here owns, wants or has read it.
    expect((await setTags(alex, dune, ['Classics'])).status).toBe(404)
    await api(alex, 'POST', '/api/library', { editionId: dune, owner: 'me' })
    expect((await setTags(eve, dune, ['Mine now'])).status).toBe(404)
    expect((await setTags(alex, dune, 'Classics')).status).toBe(400)
    expect((await setTags(alex, dune, [1])).status).toBe(400)
    expect((await setTags(alex, dune, Array.from({ length: 13 }, (_, i) => `Tag ${i}`))).status).toBe(400)
    expect((await setTags(alex, dune, ['x'.repeat(60)])).body.tags).toEqual(['x'.repeat(40)])

    // Other households never see the tag.
    await setTags(alex, dune, ['Classics'])
    expect((await api<TagsResponse>(eve, 'GET', '/api/tags')).body.tags).toEqual([])
    expect((await api(eve, 'GET', '/api/tags/Classics')).status).toBe(404)
  })

  it('shows a collection with books owned and only read, and filters the Library by tag', async () => {
    const { alex, sam } = await createWorld()
    const dune = await seedEdition({ title: 'Dune', coverUrl: 'https://covers.example/dune.jpg' })
    const emma = await seedEdition({ title: 'Emma' })
    await api(alex, 'POST', '/api/library', { editionId: dune, owner: 'ours' })
    // Read from the library down the road: not on the shelf.
    await api(sam, 'PUT', `/api/library/books/${emma}/status`, { status: 'read' })
    await setTags(sam, dune, ['Favourites'])
    await setTags(sam, emma, ['Favourites'])

    const tag = await api<TagResponse>(alex, 'GET', `/api/tags/${encodeURIComponent('favourites')}`)
    expect(tag.status).toBe(200)
    expect(tag.body.name).toBe('Favourites')
    expect(tag.body.books.map((b) => [b.title, b.owned, b.myStatus])).toEqual([
      ['Emma', false, 'unread'],
      ['Dune', true, 'unread'],
    ])
    expect((await api<TagsResponse>(alex, 'GET', '/api/tags')).body.tags[0]!.covers).toEqual(['https://covers.example/dune.jpg'])

    // The Library only has the book on the shelf, by filter or by search.
    expect((await api<LibraryPage>(alex, 'GET', '/api/library?tag=Favourites')).body.books.map((b) => b.title)).toEqual(['Dune'])
    expect((await api<LibraryPage>(alex, 'GET', '/api/library?q=favour')).body.books.map((b) => b.title)).toEqual(['Dune'])
    expect((await api<LibraryPage>(alex, 'GET', '/api/library?tag=Nothing')).body.total).toBe(0)
  })

  it('renames, merges and deletes tags across books', async () => {
    const { alex } = await createWorld()
    const dune = await seedEdition({ title: 'Dune' })
    const emma = await seedEdition({ title: 'Emma' })
    for (const id of [dune, emma]) await api(alex, 'POST', '/api/library', { editionId: id, owner: 'me' })
    await setTags(alex, dune, ['Sci-fi', 'Classics'])
    await setTags(alex, emma, ['Classics'])

    // Case only.
    expect((await api<TagResponse>(alex, 'PATCH', '/api/tags/sci-fi', { name: 'SF' })).body.name).toBe('SF')
    expect((await api<TagResponse>(alex, 'PATCH', '/api/tags/SF', { name: 'sf' })).body.name).toBe('sf')
    // Into an existing tag: the two merge, with no duplicates.
    const merged = await api<TagResponse>(alex, 'PATCH', '/api/tags/sf', { name: 'classics' })
    expect(merged.body.name).toBe('Classics')
    expect(merged.body.books.map((b) => b.title).sort()).toEqual(['Dune', 'Emma'])
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${dune}`)).body.tags).toEqual(['Classics'])

    expect((await api(alex, 'PATCH', '/api/tags/Classics', { name: '  ' })).status).toBe(400)
    expect((await api(alex, 'PATCH', '/api/tags/Nope', { name: 'Yes' })).status).toBe(404)

    expect((await api(alex, 'DELETE', '/api/tags/Classics')).status).toBe(204)
    expect((await api<TagsResponse>(alex, 'GET', '/api/tags')).body.tags).toEqual([])
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${emma}`)).status).toBe(200)
    expect((await api(alex, 'DELETE', '/api/tags/Classics')).status).toBe(404)
  })

  it('exports tags on the books in the export', async () => {
    const { alex } = await createWorld()
    const dune = await seedEdition({ title: 'Dune' })
    await api(alex, 'POST', '/api/library', { editionId: dune, owner: 'me' })
    await setTags(alex, dune, ['Summer reads', 'Classics'])
    const exported = await api(alex, 'GET', '/api/export')
    expect(exported.body.tags).toEqual([{ book: dune, tags: ['Classics', 'Summer reads'] }])
  })
})
