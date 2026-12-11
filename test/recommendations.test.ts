import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { RecommendationsResponse } from '../shared/api'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'
import {
  bookKey,
  buildTaste,
  latestNytDate,
  normaliseSubject,
  scoreCandidates,
  searchSubjects,
  pickNewReleases,
  sharedPicks,
  type Candidate,
  type TasteBook,
} from '../worker/recommend/engine'
import { computeRecommendations } from '../worker/services/recommendations'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

// Search results are cached at the edge across tests, so each test uses its own subjects.
let n = 0
const unique = (label: string) => `${label} ${++n}x`

function book(overrides: Partial<TasteBook> = {}): TasteBook {
  return { title: 'Book', authors: [], subjects: [], rating: null, status: null, onWishlist: false, inUpNext: false, ownedByMe: false, ...overrides }
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    workId: `OL${++n}W`,
    title: `Candidate ${n}`,
    authorNames: [`Author ${n}`],
    authorKeys: [`OL${n}A`],
    coverId: 1,
    coverEditionId: `OL${n}M`,
    year: 2020,
    ratingsAverage: 4,
    ratingsCount: 50,
    wantToRead: 100,
    subjects: [],
    trending: false,
    ...overrides,
  }
}

const noExclusions = () => ({ excludeWorkIds: new Set<string>(), excludeBookKeys: new Set<string>() })

describe('subjects', () => {
  it('reduces Open Library subjects to comparable keys and drops noise', () => {
    expect(normaliseSubject('Fiction, fantasy, epic')).toBe('fantasy')
    expect(normaliseSubject('Fantasy fiction')).toBe('fantasy')
    expect(normaliseSubject('Science fiction')).toBe('science fiction')
    expect(normaliseSubject('SELF-HELP / Personal Growth / General.')).toBe('personal growth')
    expect(normaliseSubject('Fiction')).toBeNull()
    expect(normaliseSubject('Accessible book')).toBeNull()
    expect(normaliseSubject('nyt:combined-print-and-e-book-fiction=2014-03-23')).toBeNull()
  })

  it('finds the latest NYT bestseller date Open Library records', () => {
    expect(latestNytDate(['Fantasy', 'nyt:hardcover-fiction=2024-01-07', 'nyt:combined=2025-03-02'])?.toISOString()).toBe('2025-03-02T00:00:00.000Z')
    expect(latestNytDate(['Fantasy'])).toBeNull()
  })

  it('matches the same book across sources by title and author surname', () => {
    expect(bookKey('THE HOBBIT', 'J.R.R. Tolkien')).toBe(bookKey('The Hobbit: or There and Back Again', 'J. R. R. Tolkien'))
  })
})

describe('taste and scoring', () => {
  it('weighs ratings most, and treats low ratings as dislikes', () => {
    const taste = buildTaste([
      book({ title: 'Loved', rating: 5, subjects: ['Fantasy'], authors: [{ key: 'OL1A', name: 'A' }] }),
      book({ title: 'Hated', rating: 1, subjects: ['Horror'], authors: [{ key: 'OL2A', name: 'B' }] }),
      book({ title: 'Untouched', subjects: ['Westerns'] }),
    ])
    expect(taste.personalised).toBe(true)
    expect(taste.subjects.get('fantasy')!.score).toBeGreaterThan(0)
    expect(taste.subjects.get('horror')!.score).toBeLessThan(0)
    expect(taste.subjects.has('westerns')).toBe(false) // owned by someone else, never touched: says nothing
  })

  it('is not personal until something has been read, rated or wished for', () => {
    expect(buildTaste([book({ subjects: ['Fantasy'] })]).personalised).toBe(false)
  })

  it('ranks by taste, explains picks, and skips disliked authors, junk and owned books', () => {
    const taste = buildTaste([
      book({ title: 'The Hobbit', rating: 5, subjects: ['Fantasy', 'Dragons'], authors: [{ key: 'OL26320A', name: 'J.R.R. Tolkien' }] }),
      book({ title: 'Bad Book', rating: 1, subjects: ['Romance'], authors: [{ key: 'OL9A', name: 'Disliked' }] }),
    ])
    const byAuthor = candidate({ title: 'The Silmarillion', authorKeys: ['OL26320A'], authorNames: ['J.R.R. Tolkien'], subjects: ['Fantasy'] })
    const bySubject = candidate({ title: 'Dragon Tale', subjects: ['Dragons', 'Fantasy fiction'] })
    const unrelated = candidate({ title: 'Tax Law', subjects: ['Taxation'] })
    const disliked = candidate({ title: 'More Bad', authorKeys: ['OL9A'], subjects: ['Fantasy'] })
    const junk = candidate({ title: 'Fantasy 5 Books Box Set', subjects: ['Fantasy'] })
    const owned = candidate({ title: 'Owned One', subjects: ['Fantasy'] })

    const picks = scoreCandidates(taste, [byAuthor, bySubject, unrelated, disliked, junk, owned], {
      ...noExclusions(),
      excludeWorkIds: new Set([owned.workId]),
    })
    expect(picks.map((p) => p.title)).toEqual(['The Silmarillion', 'Dragon Tale'])
    expect(picks[0]!.reason).toBe('Because you loved The Hobbit')
    expect(picks[1]!.reason).toMatch(/^(Dragons|Fantasy), like The Hobbit$/)
  })

  it('marks recent bestsellers and trending books', () => {
    const taste = buildTaste([book({ title: 'Seed', rating: 5, subjects: ['Fantasy'] })])
    const now = new Date('2026-12-01T00:00:00Z')
    const recent = candidate({ title: 'Recent Hit', subjects: ['Fantasy', 'nyt:hardcover-fiction=2026-06-01'] })
    const old = candidate({ title: 'Old Hit', subjects: ['Fantasy', 'nyt:hardcover-fiction=2009-06-01'] })
    const trending = candidate({ title: 'Buzzing', subjects: ['Fantasy'], trending: true })
    const picks = scoreCandidates(taste, [recent, old, trending], { ...noExclusions(), now })
    const badge = (title: string) => picks.find((p) => p.title === title)?.badge
    expect(badge('Recent Hit')).toBe('bestseller')
    expect(badge('Old Hit')).toBeNull()
    expect(badge('Buzzing')).toBe('trending')
  })

  it('lists books in other scripts only for people who read them', () => {
    const taste = buildTaste([book({ title: 'Seed', rating: 5, subjects: ['History'] })])
    const hebrew = candidate({ title: 'ההיסטוריה של המחר', subjects: ['History'] })
    const english = candidate({ title: 'Homo Deus', subjects: ['History'] })
    expect(scoreCandidates(taste, [hebrew, english], { ...noExclusions(), latinOnly: true }).map((p) => p.title)).toEqual(['Homo Deus'])
    expect(scoreCandidates(taste, [hebrew, english], noExclusions())).toHaveLength(2)
  })

  it('treats an adaptation of a book you rated as the same book', () => {
    expect(bookKey('The Da Vinci Code [adaptation]', 'Dan Brown')).toBe(bookKey('The Da Vinci Code', 'Dan Brown'))
  })

  it('searches subjects from several favourite books, not just one', () => {
    const taste = buildTaste([
      book({ title: 'Epic', rating: 5, subjects: ['Fantasy', 'Dragons', 'Elves', 'Quests', 'Wizards', 'Battles'] }),
      book({ title: 'Science', rating: 4, subjects: ['Psychology', 'Neuroscience'] }),
    ])
    const subjects = searchSubjects(taste, 5)
    expect(subjects.filter((s) => ['psychology', 'neuroscience'].includes(s))).toHaveLength(2)
    expect(subjects).toHaveLength(4) // two from each book
  })

  it('suggests at most two books by one author', () => {
    const taste = buildTaste([book({ title: 'Seed', rating: 5, subjects: ['Fantasy'], authors: [{ key: 'OL5A', name: 'Prolific' }] })])
    const many = Array.from({ length: 5 }, (_, i) => candidate({ title: `Prolific ${i}`, authorKeys: ['OL5A'], authorNames: ['Prolific'], subjects: ['Fantasy'] }))
    expect(scoreCandidates(taste, many, noExclusions())).toHaveLength(2)
  })
})

describe('new releases', () => {
  it('finds recent books by authors you like, newest first', () => {
    const taste = buildTaste([
      book({ title: 'The Hobbit', rating: 5, authors: [{ key: 'OL1A', name: 'Loved Author' }] }),
      book({ title: 'Meh', rating: 3, authors: [{ key: 'OL2A', name: 'Lukewarm Author' }] }),
    ])
    const loved = { authorKeys: ['OL1A'], authorNames: ['Loved Author'] }
    const picks = pickNewReleases(
      taste,
      [
        candidate({ ...loved, title: 'Last Year', year: 2025 }),
        candidate({ ...loved, title: 'This Year', year: 2026 }),
        candidate({ ...loved, title: 'Old One', year: 2001 }),
        candidate({ ...loved, title: 'Summary of The Hobbit', year: 2026 }),
        candidate({ authorKeys: ['OL2A'], authorNames: ['Lukewarm Author'], title: 'Not Liked Enough', year: 2026 }),
        candidate({ ...loved, title: 'Already Wished', year: 2026, workId: 'OL42W' }),
      ],
      { excludeWorkIds: new Set(['OL42W']), excludeBookKeys: new Set(), sinceYear: 2025 },
    )
    expect(picks.map((p) => [p.title, p.reason])).toEqual([
      ['This Year', 'New from Loved Author'],
      ['Last Year', 'New from Loved Author'],
    ])
  })

  it('weeds out translations, reissues, special editions and placeholders', () => {
    const taste = buildTaste([book({ title: 'The Hobbit', rating: 5, authors: [{ key: 'OL1A', name: 'Loved Author' }] })])
    const loved = { authorKeys: ['OL1A'], authorNames: ['Loved Author'], year: 2026 }
    const picks = pickNewReleases(
      taste,
      [
        candidate({ ...loved, title: 'Genuinely New', languages: ['eng'] }),
        candidate({ ...loved, title: 'Genuinely New', languages: ['eng'] }), // listed twice
        candidate({ ...loved, title: 'O Hobbit ou ida e volta', languages: ['por'] }),
        candidate({ ...loved, title: 'No Language Listed' }),
        candidate({ ...loved, title: 'The Hobbit', languages: ['eng'] }), // a reissue of an old title
        candidate({ ...loved, title: 'The Hobbit: Illustrated Edition', languages: ['eng'] }),
        candidate({ ...loved, title: 'Klara and the Sun / Never Let Me Go', languages: ['eng'] }),
        candidate({ ...loved, title: 'Book Three', languages: ['eng'], year: 2030 }),
      ],
      {
        excludeWorkIds: new Set(),
        excludeBookKeys: new Set(),
        sinceYear: 2025,
        languages: new Set(['eng']),
        olderBookKeys: new Set([bookKey('The Hobbit', 'Loved Author')]),
      },
    )
    expect(picks.map((p) => p.title)).toEqual(['Genuinely New'])
  })
})

describe('a book you would both like', () => {
  const tolkien = { key: 'OL26320A', name: 'J.R.R. Tolkien' }
  const alex = buildTaste([
    book({ title: 'The Hobbit', rating: 5, subjects: ['Fantasy', 'Dragons'], authors: [tolkien] }),
    book({ title: 'Emma', rating: 5, subjects: ['Courtship'], authors: [{ key: 'OL1A', name: 'Jane Austen' }] }),
  ])
  const sam = buildTaste([
    book({ title: 'The Lord of the Rings', rating: 4, subjects: ['Fantasy', 'Quests'], authors: [tolkien] }),
    book({ title: 'A Wizard of Earthsea', rating: 5, subjects: ['Fantasy', 'Wizards'], authors: [{ key: 'OL2A', name: 'Ursula K. Le Guin' }] }),
    book({ title: 'Awful', rating: 1, subjects: ['Courtship'], authors: [{ key: 'OL3A', name: 'Disliked' }] }),
  ])
  const shared = (id: string, extra: Partial<{ authorKeys: string[]; authorNames: string[]; subjects: string[] }>) => ({ id, authorKeys: [], authorNames: [], subjects: [], ...extra })

  it('picks books through something both people like, and says what', () => {
    const picks = sharedPicks(alex, sam, [
      shared('silmarillion', { authorKeys: [tolkien.key], authorNames: [tolkien.name], subjects: ['Fantasy'] }),
      shared('dragon tale', { subjects: ['Fantasy fiction', 'Dragons'] }),
      shared('persuasion', { authorKeys: ['OL1A'], authorNames: ['Jane Austen'], subjects: ['Courtship'] }), // only Alex
      shared('by someone sam dislikes', { authorKeys: ['OL3A'], subjects: ['Fantasy'] }),
      shared('tax law', { subjects: ['Taxation'] }),
    ])
    expect(picks.map((p) => p.id)).toEqual(['silmarillion', 'dragon tale'])
    expect(picks[0]!.reason).toBe('You both like J.R.R. Tolkien')
    expect(picks[1]!.reason).toBe('Fantasy, a favourite with you both')
  })

  it('needs both people to have read or rated something', () => {
    const blank = buildTaste([])
    expect(sharedPicks(alex, blank, [shared('x', { subjects: ['Fantasy'] })])).toEqual([])
  })
})

// ─── Through the API ───────────────────────────────────────────────────────────

interface Setup {
  alex: TestUser
  sam: TestUser
  eve: TestUser
  subject: string
  hobbitId: string
}

/** Alex owns and loved a fantasy book; Open Library answers searches with a few candidates. */
async function setup(searchDocs?: (q: string, sort: string) => unknown[]): Promise<Setup & { calls: string[] }> {
  const world = await createWorld()
  const subject = unique('Dragonlore')
  const tolkien = `OL${++n}000A` // unique per test: searches are cached by query
  const hobbitId = await seedEdition({
    title: 'The Hobbit',
    authors: [{ name: 'J.R.R. Tolkien', openLibraryId: tolkien }],
    openLibraryWorkId: 'OL27482W',
    subjects: [subject], // unique: shared subjects would hit other tests' cached searches
  })
  await api(world.alex, 'POST', '/api/library', { editionId: hobbitId, owner: 'me' })
  await api(world.alex, 'PUT', `/api/library/books/${hobbitId}/status`, { status: 'read' })
  await api(world.alex, 'PUT', `/api/library/books/${hobbitId}/rating`, { rating: 5 })

  const docs =
    searchDocs ??
    ((q: string) => {
      if (q.startsWith(`author_key:${tolkien}`)) {
        return [
          { key: '/works/OL27513W', title: 'The Silmarillion', author_name: ['J.R.R. Tolkien'], author_key: [tolkien], cover_i: 1, cover_edition_key: 'OL1M', ratings_average: 4.2, ratings_count: 300, subject: [subject] },
          // The book Alex already owns must not come back.
          { key: '/works/OL27482W', title: 'The Hobbit', author_name: ['J.R.R. Tolkien'], author_key: [tolkien], cover_i: 2, subject: ['Fantasy'] },
        ]
      }
      return [
        { key: '/works/OL900W', title: 'The Name of the Wind', author_name: ['Patrick Rothfuss'], author_key: ['OL900A'], cover_i: 3, cover_edition_key: 'OL9M', ratings_average: 4.5, ratings_count: 400, want_to_read_count: 3000, subject: ['Fantasy', subject] },
        { key: '/works/OL901W', title: 'Dragonlore 10 Books Box Set', author_name: ['Various'], author_key: ['OL901A'], cover_i: 4, subject: [subject] },
      ]
    })
  const stub = stubFetch({
    'https://openlibrary.org/search.json': (url: URL) => Response.json({ docs: docs(url.searchParams.get('q') ?? '', url.searchParams.get('sort') ?? '') }),
  })
  restore = stub.restore
  return { ...world, subject, hobbitId, calls: stub.calls }
}

const getRecs = async (user: TestUser) => (await api<RecommendationsResponse>(user, 'GET', '/api/recommendations')).body

describe('recommendations API', () => {
  it('suggests books matched to your taste, with reasons, leaving out what you own', async () => {
    const { alex } = await setup()
    const recs = await getRecs(alex)
    expect(recs.personalised).toBe(true)
    expect(recs.generatedAt).not.toBeNull()
    const titles = recs.picks.map((p) => p.title)
    expect(titles).toContain('The Silmarillion')
    expect(titles).toContain('The Name of the Wind')
    expect(titles).not.toContain('The Hobbit')
    expect(titles.some((t) => /box set/i.test(t))).toBe(false)
    expect(recs.picks.find((p) => p.title === 'The Silmarillion')).toMatchObject({
      workId: 'OL27513W',
      openLibraryEditionId: 'OL1M',
      reason: 'Because you loved The Hobbit',
      coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
    })
  })

  it('serves stored picks without asking Open Library again, until your taste changes', async () => {
    const { alex, calls } = await setup()
    await getRecs(alex)
    const after = calls.length
    await getRecs(alex)
    expect(calls.length).toBe(after)

    // A new rating changes the fingerprint: stored picks are returned and refreshed in the background.
    const other = await seedEdition({ title: 'Another', openLibraryWorkId: 'OL555W', subjects: ['Fantasy'] })
    await api(alex, 'POST', '/api/library', { editionId: other, owner: 'me' })
    const recs = await getRecs(alex)
    expect(recs.refreshing).toBe(true)
    expect(recs.picks.length).toBeGreaterThan(0)
  })

  it('forgets dismissed books, and hides books once wished for', async () => {
    const { alex } = await setup()
    await getRecs(alex)
    expect((await api(alex, 'POST', '/api/recommendations/OL27513W/dismiss')).status).toBe(204)
    expect((await api(alex, 'POST', '/api/recommendations/nonsense/dismiss')).status).toBe(400)

    const wished = await seedEdition({ title: 'The Name of the Wind', openLibraryWorkId: 'OL900W' })
    await api(alex, 'POST', '/api/wishlist', { editionId: wished })

    const titles = (await getRecs(alex)).picks.map((p) => p.title)
    expect(titles).not.toContain('The Silmarillion')
    expect(titles).not.toContain('The Name of the Wind')

    // A full refresh still leaves the dismissed book out.
    const refreshed = (await api<RecommendationsResponse>(alex, 'POST', '/api/recommendations/refresh')).body
    expect(refreshed.picks.map((p) => p.title)).not.toContain('The Silmarillion')
  })

  it('suggests books a housemate loved, never another household’s', async () => {
    const { alex, sam, eve } = await setup()
    const loved = await seedEdition({ title: 'Circe' })
    await api(sam, 'POST', '/api/library', { editionId: loved, owner: 'me' })
    await api(sam, 'PUT', `/api/library/books/${loved}/rating`, { rating: 5 })
    const meh = await seedEdition({ title: 'Meh' })
    await api(sam, 'POST', '/api/library', { editionId: meh, owner: 'me' })
    await api(sam, 'PUT', `/api/library/books/${meh}/rating`, { rating: 3 })
    const evesFavourite = await seedEdition({ title: 'Eve’s favourite' })
    await api(eve, 'POST', '/api/library', { editionId: evesFavourite, owner: 'me' })
    await api(eve, 'PUT', `/api/library/books/${evesFavourite}/rating`, { rating: 5 })

    const recs = await getRecs(alex)
    expect(recs.fromHousehold).toEqual([expect.objectContaining({ editionId: loved, title: 'Circe', memberId: sam.id, rating: 5 })])

    // Once Alex has read it, it's no longer a suggestion.
    await api(alex, 'PUT', `/api/library/books/${loved}/status`, { status: 'read' })
    expect((await getRecs(alex)).fromHousehold).toEqual([])
  })

  it('finds books you and a housemate would both like, on the shelf and beyond', async () => {
    const { alex, sam, eve, subject } = await setup()
    // Sam loved another fantasy book in the same subject.
    const sams = await seedEdition({ title: 'Earthsea', authors: [{ name: 'Ursula K. Le Guin', openLibraryId: 'OL2A' }], openLibraryWorkId: `OL${++n}7W`, subjects: [subject] })
    await api(sam, 'PUT', `/api/library/books/${sams}/rating`, { rating: 5 })
    // On the shelf, read by neither of them.
    const shelf = await seedEdition({ title: 'Dragon Tales', openLibraryWorkId: `OL${++n}8W`, subjects: [subject] })
    await api(sam, 'POST', '/api/library', { editionId: shelf, owner: 'ours' })

    const recs = await getRecs(alex)
    expect(recs.together).toHaveLength(1)
    expect(recs.together[0]!.memberId).toBe(sam.id)
    expect(recs.together.some((g) => g.memberId === eve.id)).toBe(false)
    const books = recs.together[0]!.books
    expect(books.find((b) => b.editionId === shelf)).toMatchObject({ title: 'Dragon Tales', workId: null })
    // Alex's own picks are weighed against Sam's taste too, and shown once.
    const name = books.find((b) => b.workId === 'OL900W')
    expect(name).toMatchObject({ title: 'The Name of the Wind', editionId: null })
    expect(name!.reason).toMatch(/a favourite with you both$/)
    expect(recs.picks.map((p) => p.workId)).not.toContain('OL900W')

    // Once Sam has started it, the shelf book is no longer new to both of them.
    await api(sam, 'PUT', `/api/library/books/${shelf}/status`, { status: 'reading' })
    expect((await getRecs(alex)).together[0]?.books.some((b) => b.editionId === shelf) ?? false).toBe(false)
  })

  it('keeps new releases by authors you like, and says which you haven’t seen', async () => {
    const year = new Date().getUTCFullYear()
    const { alex } = await setup((q, sort) => {
      const author = /author_key:(\S+)/.exec(q)?.[1]
      if (sort !== 'new' || !author) return []
      expect(q).toContain(`first_publish_year:[${year - 1} TO *]`)
      return [
        { key: '/works/OL8001W', title: 'A Brand New Tale', author_name: ['J.R.R. Tolkien'], author_key: [author], first_publish_year: year, cover_i: 5, cover_edition_key: 'OL8001M' },
        { key: '/works/OL8002W', title: 'An Old Tale', author_name: ['J.R.R. Tolkien'], author_key: [author], first_publish_year: 1980 },
      ]
    })
    const count = async () => (await api<{ count: number }>(alex, 'GET', '/api/recommendations/new-count')).body.count
    expect(await count()).toBe(0)
    await computeRecommendations(env, { ...alex, displayName: 'Alex' })
    expect(await count()).toBe(1)

    const first = await getRecs(alex)
    expect(first.newReleases).toEqual([
      expect.objectContaining({ workId: 'OL8001W', title: 'A Brand New Tale', year, reason: 'New from J.R.R. Tolkien', isNew: true, openLibraryEditionId: 'OL8001M' }),
    ])
    // Seen now: no more dot, and no "new" badge next time.
    expect(await count()).toBe(0)
    expect((await getRecs(alex)).newReleases[0]!.isNew).toBe(false)

    // Not for me: gone for good.
    await api(alex, 'POST', '/api/recommendations/OL8001W/dismiss')
    expect((await getRecs(alex)).newReleases).toEqual([])
  })

  it('flags new books in series you read', async () => {
    const year = new Date().getUTCFullYear()
    const { alex } = await setup()
    await env.DB.prepare("UPDATE works SET series_qid = 'Q4242', series_name = 'Middle-earth' WHERE ol_work_id = 'OL27482W'").run()
    await env.DB.batch([
      env.DB.prepare('INSERT INTO series_fetches (series_qid, name, fetched_at) VALUES (?, ?, ?)').bind('Q4242', 'Middle-earth', Date.now()),
      ...[
        ['OL27482W', '1', 'The Hobbit', 1937], // read already
        ['OL5550W', '2', 'An Older Sequel', 1954],
        ['OL5551W', '3', 'The Brand New One', year],
        ['wd:Q99', '4', 'Not on Open Library', year],
      ].map(([work, pos, title, y]) =>
        env.DB.prepare('INSERT INTO series_books (series_qid, ol_work_id, position, sort_key, title, authors, first_publish_year) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(
          'Q4242',
          work,
          pos,
          Number(pos),
          title,
          'J.R.R. Tolkien',
          y,
        ),
      ),
    ])
    await computeRecommendations(env, { ...alex, displayName: 'Alex' })
    const recs = await getRecs(alex)
    expect(recs.newReleases.filter((b) => b.reason.startsWith('New in'))).toEqual([
      expect.objectContaining({ workId: 'OL5551W', title: 'The Brand New One', year, reason: 'New in Middle-earth (book 3)', isNew: true }),
    ])
  })

  it('shows popular books until you’ve read or rated something', async () => {
    const { eve } = await createWorld()
    restore = stubFetch({
      'https://openlibrary.org/trending/weekly.json': {
        works: [{ key: '/works/OL777W', title: 'Fourth Wing', author_name: ['Rebecca Yarros'], author_key: ['OL777A'], cover_i: 7 }],
      },
    }).restore
    const recs = await getRecs(eve)
    expect(recs.personalised).toBe(false)
    expect(recs.picks).toEqual([expect.objectContaining({ title: 'Fourth Wing', reason: 'Popular with readers this week', badge: 'trending' })])
  })

  it('copes with Open Library being down', async () => {
    const { alex } = await setup()
    restore?.()
    restore = stubFetch({ 'https://': () => new Response('down', { status: 503 }) }).restore
    const res = await api<RecommendationsResponse>(alex, 'GET', '/api/recommendations')
    expect(res.status).toBe(200)
    expect(res.body.picks).toEqual([])
    expect(res.body.generatedAt).toBeNull()
  })

  it('fetches subjects for books saved before Folio stored them, following redirects', async () => {
    const { alex } = await createWorld()
    const subject = unique('Seafaring')
    const old = await seedEdition({ title: 'Old Book', authors: [{ name: 'Sailor', openLibraryId: 'OL321A' }], openLibraryWorkId: 'OL100W' })
    await api(alex, 'POST', '/api/library', { editionId: old, owner: 'me' })
    await api(alex, 'PUT', `/api/library/books/${old}/rating`, { rating: 5 })
    const stub = stubFetch({
      'https://openlibrary.org/works/OL100W.json': { type: { key: '/type/redirect' }, location: '/works/OL101W' },
      'https://openlibrary.org/works/OL101W.json': { key: '/works/OL101W', title: 'Old Book', subjects: [subject, 'Fiction'] },
      'https://openlibrary.org/search.json': { docs: [] },
    })
    restore = stub.restore
    await getRecs(alex)
    const row = await env.DB.prepare("SELECT subjects FROM works WHERE ol_work_id = 'OL100W'").first<{ subjects: string }>()
    expect(JSON.parse(row!.subjects)).toEqual([subject, 'Fiction'])
    // …and the new subject is used straight away to search for books.
    const searches = stub.calls.filter((u) => u.startsWith('https://openlibrary.org/search.json')).map((u) => new URL(u).searchParams.get('q') ?? '')
    expect(searches.some((q) => q.includes(subject.toLowerCase()))).toBe(true)
  })

  it('uses the NYT bestseller lists only when a key is set', async () => {
    const { alex, subject } = await setup()
    restore?.()
    const stub = stubFetch({
      'https://openlibrary.org/search.json': {
        docs: [{ key: '/works/OL950W', title: 'Iron Flame', author_name: ['Rebecca Yarros'], author_key: ['OL950A'], cover_i: 9, subject: [subject] }],
      },
      'https://api.nytimes.com/svc/books/v3/lists/overview.json': {
        results: { lists: [{ list_name: 'Hardcover Fiction', books: [{ title: 'IRON FLAME', author: 'Rebecca Yarros' }] }] },
      },
    })
    restore = stub.restore

    await computeRecommendations(env, { ...alex, displayName: 'Alex' })
    expect(stub.calls.some((u) => u.includes('nytimes'))).toBe(false)

    await computeRecommendations({ ...env, NYT_API_KEY: 'test-key' }, { ...alex, displayName: 'Alex' })
    expect(stub.calls.some((u) => u.includes('api-key=test-key'))).toBe(true)
    const pick = (await getRecs(alex)).picks.find((p) => p.title === 'Iron Flame')
    expect(pick?.badge).toBe('bestseller')
  })

  it('requires sign-in', async () => {
    expect((await api(null, 'GET', '/api/recommendations')).status).toBe(401)
  })
})
