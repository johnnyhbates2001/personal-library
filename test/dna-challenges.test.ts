import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { BookDetail, DnaResponse, StatsResponse } from '../shared/api'
import { similarity, traitsOf } from '../worker/services/dna'
import { api, createHousehold, createUser, createWorld, seedEdition, type TestUser } from './helpers'

let work = 0
const book = (title: string, extra: { subjects?: string[]; pages?: number; year?: string; author?: string } = {}) =>
  seedEdition({
    title,
    pageCount: extra.pages ?? null,
    publishedDate: extra.year ?? null,
    authors: [{ name: extra.author ?? `${title} Writer`, openLibraryId: null }],
    openLibraryWorkId: `OL${7000 + ++work}W`,
    workTitle: title,
    subjects: extra.subjects,
  })

const own = async (user: TestUser, editionId: string) => {
  const res = await api<{ book: BookDetail }>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
}
const finish = async (user: TestUser, editionId: string, at: number, rating?: number) => {
  await api(user, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
  await api(user, 'PUT', `/api/library/books/${editionId}/dates`, { finishedAt: at })
  if (rating) await api(user, 'PUT', `/api/library/books/${editionId}/rating`, { rating })
}

describe('literary DNA', () => {
  it('profiles each reader and compares the household', async () => {
    const { alex, sam, eve } = await createWorld()
    const dragons = await book('Dragons', { subjects: ['Fantasy fiction', 'Dragons'], pages: 600, year: '2019' })
    const wizards = await book('Wizards', { subjects: ['Fantasy fiction', 'Magic'], pages: 520, year: '2021', author: 'Dragons Writer' })
    const history = await book('History', { subjects: ['History', 'Nonfiction'], pages: 200, year: '1850' })
    const at = Date.UTC(2025, 5, 1)
    await finish(alex, dragons, at, 5)
    await finish(alex, wizards, at, 4)
    await finish(alex, history, at, 2)
    await finish(sam, dragons, at, 4)
    await finish(sam, history, at, 5)
    await finish(eve, dragons, at, 5) // another household: never counted

    const res = await api<DnaResponse>(alex, 'GET', '/api/dna')
    expect(res.status).toBe(200)
    const [mine, theirs] = res.body.readers
    expect(mine!.memberId).toBe(alex.id)
    expect(theirs!.memberId).toBe(sam.id)
    expect(mine!.booksRead).toBe(3)
    expect(mine!.themes[0]).toEqual({ name: 'fantasy', share: 0.67 })
    expect(mine!.length).toEqual({ short: 1, medium: 0, long: 2, averagePages: 440 })
    expect(mine!.eras.find((e) => e.label === 'Before 1900')!.count).toBe(1)
    expect(mine!.medianYear).toBe(2019)
    expect(mine!.fiction).toEqual({ fiction: 2, nonfiction: 1 })
    expect(mine!.ratings).toEqual({ average: 3.7, rated: 3, generous: 0.67 })
    expect(mine!.authors).toEqual({ distinct: 2, returning: 0.67, favourite: 'Dragons Writer' })

    const [cmp] = res.body.comparisons
    expect(cmp!.memberId).toBe(sam.id)
    expect(cmp!.similarity).toBeGreaterThan(0)
    expect(cmp!.sharedThemes).toContain('fantasy')
    expect(cmp!.bothLoved.map((b) => b.title)).toEqual(['Dragons'])

    // Nothing read yet: an empty profile, not an error.
    const newcomer = await createUser('newbie', await createHousehold('New'))
    expect((await api<DnaResponse>(newcomer, 'GET', '/api/dna')).body.readers[0]!.booksRead).toBe(0)
  })

  it('names traits only with enough to go on, and measures likeness', () => {
    const base = {
      memberId: 'x',
      booksRead: 8,
      themes: [{ name: 'fantasy', share: 0.5 }],
      length: { short: 0, medium: 2, long: 6, averagePages: 520 },
      eras: [{ label: '2015 on', count: 6 }],
      medianYear: 2020,
      fiction: { fiction: 8, nonfiction: 0 },
      ratings: { average: 4.6, rated: 8, generous: 1 },
      authors: { distinct: 3, returning: 0.75, favourite: 'A' },
      countries: 2,
      traits: [],
    }
    expect(traitsOf(base)).toEqual(['Drawn to long books', 'Reads what’s new', 'Lives in fiction', 'Loyal to favourite authors', 'Generous with stars', 'Devoted to fantasy'])
    expect(traitsOf({ ...base, booksRead: 2, length: { short: 0, medium: 0, long: 2, averagePages: 500 }, eras: [], fiction: { fiction: 2, nonfiction: 0 }, ratings: { average: 5, rated: 2, generous: 1 } })).toEqual([])
    expect(similarity(new Map([['a', 2]]), new Map([['a', 5]]))).toBe(100)
    expect(similarity(new Map([['a', 1]]), new Map([['b', 1]]))).toBe(0)
  })
})

describe('reading challenges', () => {
  it('are off until chosen, and count the year’s books', async () => {
    const { alex, sam } = await createWorld()
    const year = 2025
    const old = await book('Old Favourite', { year: '1847', author: 'Known Author' })
    const earlier = await book('Read Before', { author: 'Known Author' })
    const big = await book('Big One', { pages: 800, author: 'Brand New' })
    const shelved = await book('Long Shelved', { author: 'Known Author' })
    for (const id of [old, big, shelved]) await own(alex, id)
    await env.DB.prepare('UPDATE library_items SET added_at = ? WHERE edition_id = ?').bind(Date.UTC(year - 2, 0, 1), shelved).run()
    await env.DB.prepare("UPDATE authors SET country_code = '826', country_name = 'United Kingdom' WHERE name = 'Known Author'").run()
    await env.DB.prepare("UPDATE authors SET country_code = '250', country_name = 'France' WHERE name = 'Brand New'").run()

    await finish(alex, earlier, Date.UTC(year - 1, 3, 1))
    await finish(sam, big, Date.UTC(year, 0, 5), 5)
    await finish(alex, old, Date.UTC(year, 1, 1))
    await finish(alex, big, Date.UTC(year, 2, 1))
    await finish(alex, shelved, Date.UTC(year, 3, 1))

    const stats = async () => (await api<StatsResponse>(alex, 'GET', `/api/stats?year=${year}&tz=0`)).body.challenges
    const byId = (list: StatsResponse['challenges']) => Object.fromEntries(list.map((c) => [c.id, [c.chosen, c.progress, c.books.map((b) => b.title)]]))
    expect(byId(await stats())).toEqual({
      new_authors: [false, 1, ['Big One']], // Known Author was read the year before
      countries: [false, 2, ['Old Favourite', 'Big One']],
      from_the_shelf: [false, 1, ['Long Shelved']],
      before_1900: [false, 1, ['Old Favourite']],
      doorstop: [false, 1, ['Big One']],
      housemate_pick: [false, 1, ['Big One']],
    })

    const choose = (challenge: string, chosen: unknown, y: unknown = year) => api(alex, 'PUT', '/api/stats/challenges', { year: y, challenge, chosen })
    expect((await choose('doorstop', true)).status).toBe(204)
    expect((await choose('doorstop', true)).status).toBe(204) // twice is fine
    expect((await stats()).filter((c) => c.chosen).map((c) => c.id)).toEqual(['doorstop'])
    // Per year, and per person.
    expect((await api<StatsResponse>(alex, 'GET', `/api/stats?year=${year + 1}&tz=0`)).body.challenges.some((c) => c.chosen)).toBe(false)
    expect((await api<StatsResponse>(sam, 'GET', `/api/stats?year=${year}&tz=0`)).body.challenges.some((c) => c.chosen)).toBe(false)
    await choose('doorstop', false)
    expect((await stats()).some((c) => c.chosen)).toBe(false)

    expect((await choose('moon_landing', true)).status).toBe(400)
    expect((await choose('doorstop', 'yes')).status).toBe(400)
    expect((await choose('doorstop', true, 1066)).status).toBe(400)
  })
})
