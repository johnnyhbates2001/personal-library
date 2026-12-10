/**
 * Reading stats and "Year in Books" for one person. Everything is worked out from
 * their reading states (status "read" plus finish date) in one query; even a few
 * thousand books is quick to summarise in the Worker.
 */
import type { ActivityDay, LibraryGlance, StatsBook, StatsResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective, PAGES_SQL } from '../db/editions'
import { badRequest } from '../lib/http'
import { normaliseSubjects } from '../recommend/engine'

interface Row {
  user_id: string
  edition_id: string
  title: string
  authors: string | null
  cover_url: string | null
  page_count: number | null
  status: 'read' | 'reading'
  started_at: number | null
  finished_at: number | null
  rating: number | null
  subjects: string | null
  owned: number
}

/** The calendar year, month and day of a timestamp in the person's time zone. */
function localDate(ms: number, tzOffsetMinutes: number) {
  const d = new Date(ms - tzOffsetMinutes * 60_000)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), iso: d.toISOString().slice(0, 10) }
}

const toBook = (r: Row): StatsBook => ({
  editionId: r.edition_id,
  title: r.title,
  authors: r.authors,
  coverUrl: r.cover_url,
  finishedAt: r.finished_at,
  rating: r.rating,
  pageCount: r.page_count,
  owned: !!r.owned,
})

function top(counts: Map<string, number>, n: number) {
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([name, count]) => ({ name, count }))
}

export async function getStats(env: Env, user: SessionUser, year: number, tzOffsetMinutes: number): Promise<StatsResponse> {
  const { results: states } = await env.DB.prepare(
    `SELECT r.user_id, r.edition_id, r.status, r.started_at, r.finished_at, r.rating,
       ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       ${PAGES_SQL} AS page_count, w.subjects,
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS owned
     FROM reading_states r
     JOIN users u ON u.id = r.user_id AND u.household_id = ?1
     JOIN editions e ON e.id = r.edition_id
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
     WHERE r.status IN ('read', 'reading')`,
  )
    .bind(user.householdId)
    .all<Row>()
  const results = states.filter((r) => r.status === 'read')

  const mine = results.filter((r) => r.user_id === user.id)
  const thisYear = localDate(Date.now(), tzOffsetMinutes).year
  const years = new Set<number>([thisYear])
  for (const r of mine) if (r.finished_at !== null) years.add(localDate(r.finished_at, tzOffsetMinutes).year)

  const inYear = (r: Row) => r.finished_at !== null && localDate(r.finished_at, tzOffsetMinutes).year === year
  const books = mine.filter(inYear).sort((a, b) => b.finished_at! - a.finished_at!)

  const byMonth = Array.from({ length: 12 }, () => 0)
  const ratings: StatsResponse['ratings'] = [0, 0, 0, 0, 0]
  const authors = new Map<string, number>()
  const subjects = new Map<string, number>()
  let pages = 0
  let withoutPages = 0
  for (const r of books) {
    byMonth[localDate(r.finished_at!, tzOffsetMinutes).month]!++
    if (r.rating) ratings[r.rating - 1]++
    if (r.page_count) pages += r.page_count
    else withoutPages++
    for (const name of (r.authors ?? '').split(',').map((a) => a.trim()).filter(Boolean).slice(0, 3)) {
      authors.set(name, (authors.get(name) ?? 0) + 1)
    }
    let raw: string[] = []
    try {
      raw = r.subjects ? (JSON.parse(r.subjects) as string[]) : []
    } catch {
      raw = []
    }
    for (const s of normaliseSubjects(raw, 12)) subjects.set(s, (subjects.get(s) ?? 0) + 1)
  }
  const rated = books.filter((r) => r.rating)
  const withPages = books.filter((r) => r.page_count)
  const byPages = [...withPages].sort((a, b) => a.page_count! - b.page_count!)
  // Favourite: the highest-rated, most recently finished.
  const favourite = [...rated].sort((a, b) => b.rating! - a.rating! || b.finished_at! - a.finished_at!)[0]

  const household = new Map<string, { booksRead: number; pagesRead: number }>()
  for (const r of results) {
    if (r.user_id === user.id || !inYear(r)) continue
    const t = household.get(r.user_id) ?? { booksRead: 0, pagesRead: 0 }
    t.booksRead++
    t.pagesRead += r.page_count ?? 0
    household.set(r.user_id, t)
  }

  // The reading calendar: days you started or finished something this year.
  const days = new Map<string, ActivityDay>()
  const dayOf = (iso: string) => {
    let d = days.get(iso)
    if (!d) days.set(iso, (d = { date: iso, finished: [], started: [] }))
    return d
  }
  for (const r of states) {
    if (r.user_id !== user.id) continue
    const book = { editionId: r.edition_id, title: r.title }
    for (const [at, list] of [
      [r.started_at, 'started'],
      [r.status === 'read' ? r.finished_at : null, 'finished'],
    ] as const) {
      if (at === null) continue
      const d = localDate(at, tzOffsetMinutes)
      if (d.year === year) dayOf(d.iso)[list].push(book)
    }
  }

  const goal = await env.DB.prepare('SELECT target FROM reading_goals WHERE user_id = ? AND year = ?').bind(user.id, year).first<{ target: number }>()
  const library = await libraryGlance(env, user, year, tzOffsetMinutes)

  return {
    year,
    years: [...years].sort((a, b) => b - a),
    goal: goal?.target ?? null,
    booksRead: books.length,
    pagesRead: pages,
    booksWithoutPages: withoutPages,
    averageRating: rated.length ? Math.round((rated.reduce((s, r) => s + r.rating!, 0) / rated.length) * 10) / 10 : null,
    ratings,
    byMonth,
    topAuthors: top(authors, 5),
    topSubjects: top(subjects, 6),
    highlights: {
      longest: byPages.length ? toBook(byPages[byPages.length - 1]!) : null,
      shortest: byPages.length > 1 ? toBook(byPages[0]!) : null,
      favourite: favourite ? toBook(favourite) : null,
      first: books.length ? toBook(books[books.length - 1]!) : null,
      latest: books.length ? toBook(books[0]!) : null,
    },
    books: books.map(toBook),
    undated: mine.filter((r) => r.finished_at === null).map(toBook),
    allTime: { booksRead: mine.length, pagesRead: mine.reduce((s, r) => s + (r.page_count ?? 0), 0) },
    household: [...household].map(([memberId, t]) => ({ memberId, ...t })),
    activity: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    library,
  }
}

/** The household's shelf at a glance: size, special copies, length and how much each of you has read. */
async function libraryGlance(env: Env, user: SessionUser, year: number, tzOffsetMinutes: number): Promise<LibraryGlance> {
  const [shelf, members, states] = await env.DB.batch([
    env.DB.prepare(
      `SELECT e.id, ${PAGES_SQL} AS page_count, MIN(li.added_at) AS added_at,
         COUNT(*) AS copies, SUM(li.special_tags IS NOT NULL) AS special
       FROM library_items li
       JOIN editions e ON e.id = li.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id
       WHERE li.household_id = ?1
       GROUP BY e.id`,
    ).bind(user.householdId),
    env.DB.prepare('SELECT id FROM users WHERE household_id = ? ORDER BY id').bind(user.householdId),
    env.DB.prepare(
      `SELECT r.user_id, r.status FROM reading_states r
       JOIN users u ON u.id = r.user_id AND u.household_id = ?1
       WHERE r.status IN ('read', 'reading')
         AND EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = r.edition_id)`,
    ).bind(user.householdId),
  ])
  const books = shelf.results as { id: string; page_count: number | null; added_at: number; copies: number; special: number }[]
  const withPages = books.filter((b) => b.page_count)

  const readers = new Map<string, { memberId: string; read: number; reading: number }>()
  readers.set(user.id, { memberId: user.id, read: 0, reading: 0 })
  for (const m of members.results as { id: string }[]) if (!readers.has(m.id)) readers.set(m.id, { memberId: m.id, read: 0, reading: 0 })
  for (const s of states.results as { user_id: string; status: 'read' | 'reading' }[]) readers.get(s.user_id)![s.status]++

  return {
    books: books.length,
    copies: books.reduce((n, b) => n + b.copies, 0),
    special: books.reduce((n, b) => n + b.special, 0),
    averagePages: withPages.length ? Math.round(withPages.reduce((n, b) => n + b.page_count!, 0) / withPages.length) : null,
    addedInYear: books.filter((b) => localDate(b.added_at, tzOffsetMinutes).year === year).length,
    readers: [...readers.values()],
  }
}

export async function setGoal(env: Env, user: SessionUser, year: number, target: number | null) {
  if (target === null) {
    await env.DB.prepare('DELETE FROM reading_goals WHERE user_id = ? AND year = ?').bind(user.id, year).run()
    return
  }
  if (!Number.isInteger(target) || target < 1 || target > 1000) throw badRequest('A goal is a number of books from 1 to 1000.')
  await env.DB.prepare(
    `INSERT INTO reading_goals (user_id, year, target, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, year) DO UPDATE SET target = excluded.target, updated_at = excluded.updated_at`,
  )
    .bind(user.id, year, target, Date.now())
    .run()
}
