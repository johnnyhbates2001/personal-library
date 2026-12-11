/**
 * Reading stats and "Year in Books" for one person. Everything is worked out from
 * their reading states (status "read" plus finish date) in one query; even a few
 * thousand books is quick to summarise in the Worker.
 */
import { CHALLENGES, CHALLENGE_IDS, type ActivityDay, type ChallengeId, type ChallengeProgress, type LibraryGlance, type OnThisDay, type StatsBook, type StatsResponse, type TasteYear } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective, PAGES_SQL, YEAR_SQL } from '../db/editions'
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
  first_year: number | null
  author_ids: string
  country_codes: string
  shelved_at: number | null
  housemate_loved: number
  /** 1 for an earlier read of a book (re-reads), 0 for the current one. */
  past: number
  /** Set on the second and later reads of the same book. */
  reread?: boolean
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
  reread: !!r.reread,
})

function countAuthorsAndSubjects(r: Row, authors: Map<string, number>, subjects: Map<string, number>) {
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

const average = (values: number[], digits = 0) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10 ** digits) / 10 ** digits : null

/** Your reading year by year: what you read about most, your most-read author, how you rated and how long the books were. */
function tastesByYear(mine: Row[], tzOffsetMinutes: number): TasteYear[] {
  const byYear = new Map<number, Row[]>()
  for (const r of mine) {
    if (r.finished_at === null) continue
    const y = localDate(r.finished_at, tzOffsetMinutes).year
    byYear.set(y, [...(byYear.get(y) ?? []), r])
  }
  return [...byYear]
    .sort((a, b) => a[0] - b[0])
    .map(([year, rows]) => {
      const authors = new Map<string, number>()
      const subjects = new Map<string, number>()
      for (const r of rows) countAuthorsAndSubjects(r, authors, subjects)
      const [author] = top(authors, 1)
      return {
        year,
        booksRead: rows.length,
        topSubjects: top(subjects, 4).filter((s) => s.count > 1 || rows.length < 4).map((s) => s.name),
        topAuthor: author && author.count > 1 ? author.name : null,
        averageRating: average(rows.filter((r) => r.rating).map((r) => r.rating!), 1),
        averagePages: average(rows.filter((r) => r.page_count).map((r) => r.page_count!)),
      }
    })
}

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
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS owned,
       ${YEAR_SQL} AS first_year,
       (SELECT json_group_array(ea.author_id) FROM edition_authors ea WHERE ea.edition_id = e.id) AS author_ids,
       (SELECT json_group_array(a.country_code) FROM edition_authors ea JOIN authors a ON a.id = ea.author_id
          WHERE ea.edition_id = e.id AND a.country_code IS NOT NULL) AS country_codes,
       (SELECT MIN(li.added_at) FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = e.id) AS shelved_at,
       EXISTS (SELECT 1 FROM reading_states h JOIN users hu ON hu.id = h.user_id AND hu.household_id = ?1
          WHERE h.edition_id = e.id AND h.user_id != r.user_id AND h.rating >= 4) AS housemate_loved
     FROM (
       SELECT user_id, edition_id, status, started_at, finished_at, rating, 0 AS past FROM reading_states WHERE status IN ('read', 'reading')
       -- Each earlier read counts too, in the year it was finished.
       UNION ALL SELECT user_id, edition_id, 'read', started_at, finished_at, rating, 1 FROM past_reads
     ) r
     JOIN users u ON u.id = r.user_id AND u.household_id = ?1
     JOIN editions e ON e.id = r.edition_id
     LEFT JOIN works w ON w.id = e.work_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id`,
  )
    .bind(user.householdId)
    .all<Row>()
  const results = states.filter((r) => r.status === 'read')
  markRereads(results)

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
    countAuthorsAndSubjects(r, authors, subjects)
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
    if (!d) days.set(iso, (d = { date: iso, finished: [], started: [], read: [] }))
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

  // Reading sessions are already kept by the reader's own day.
  const titles = new Map(states.filter((r) => r.user_id === user.id).map((r) => [r.edition_id, r.title]))
  const { results: sessions } = await env.DB.prepare(
    `SELECT s.edition_id, s.day, s.start_page, s.end_page, s.minutes, ${effective('title')} AS title
     FROM reading_sessions s
     JOIN editions e ON e.id = s.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = ?2 AND o.edition_id = e.id
     WHERE s.user_id = ?1 AND s.day BETWEEN ?3 AND ?4 ORDER BY s.day`,
  )
    .bind(user.id, user.householdId, `${year}-01-01`, `${year}-12-31`)
    .all<{ edition_id: string; day: string; start_page: number | null; end_page: number; minutes: number | null; title: string }>()
  const sessionTotals = { days: 0, pages: 0, minutes: 0 }
  for (const s of sessions) {
    const pagesRead = s.start_page === null ? null : s.end_page - s.start_page
    dayOf(s.day).read.push({ editionId: s.edition_id, title: titles.get(s.edition_id) ?? s.title, pages: pagesRead, minutes: s.minutes })
    sessionTotals.pages += pagesRead ?? 0
    sessionTotals.minutes += s.minutes ?? 0
  }
  sessionTotals.days = new Set(sessions.map((s) => s.day)).size

  const goal = await env.DB.prepare('SELECT target FROM reading_goals WHERE user_id = ? AND year = ?').bind(user.id, year).first<{ target: number }>()
  const { results: chosen } = await env.DB.prepare('SELECT challenge FROM reading_challenges WHERE user_id = ? AND year = ?')
    .bind(user.id, year)
    .all<{ challenge: string }>()
  const { library, growth } = await libraryGlance(env, user, year, tzOffsetMinutes)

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
    undated: mine.filter((r) => r.finished_at === null && !r.past).map(toBook),
    allTime: { booksRead: mine.length, pagesRead: mine.reduce((s, r) => s + (r.page_count ?? 0), 0) },
    household: [...household].map(([memberId, t]) => ({ memberId, ...t })),
    activity: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    sessions: sessionTotals,
    library,
    growth,
    tastes: tastesByYear(mine, tzOffsetMinutes),
    challenges: challengeProgress(mine, books, year, tzOffsetMinutes, new Set(chosen.map((c) => c.challenge))),
    onThisDay: onThisDay(mine, Date.now(), tzOffsetMinutes),
  }
}

/** How close to today a past date has to be, either way, for "On this day". */
const ON_THIS_DAY_WINDOW = 3

/** Books finished within a few days of today's date in an earlier year: closest day first, then most recent year. */
function onThisDay(mine: Row[], now: number, tzOffsetMinutes: number): OnThisDay[] {
  const today = new Date(now - tzOffsetMinutes * 60_000)
  const year = today.getUTCFullYear()
  const todayUtc = Date.UTC(year, today.getUTCMonth(), today.getUTCDate())
  const found: OnThisDay[] = []
  for (const r of mine) {
    if (r.finished_at === null) continue
    const then = new Date(r.finished_at - tzOffsetMinutes * 60_000)
    // Whole years back, rounded: a book finished last week (across New Year) isn't "a year ago".
    const yearsAgo = Math.round((todayUtc - Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate())) / (365.25 * 86_400_000))
    if (yearsAgo < 1) continue
    // The same month and day this year (or next/last, near New Year), in whole days from today.
    let daysOff = Infinity
    for (const y of [year - 1, year, year + 1]) {
      const d = Math.round((todayUtc - Date.UTC(y, then.getUTCMonth(), then.getUTCDate())) / 86_400_000)
      if (Math.abs(d) < Math.abs(daysOff)) daysOff = d
    }
    if (Math.abs(daysOff) <= ON_THIS_DAY_WINDOW) found.push({ book: toBook(r), yearsAgo, daysOff })
  }
  return found.sort((a, b) => Math.abs(a.daysOff) - Math.abs(b.daysOff) || a.yearsAgo - b.yearsAgo).slice(0, 3)
}

/**
 * Flags the second and later reads of each book by each person. Undated reads come
 * first (they were long ago); then by finish date, with the current read last.
 */
function markRereads(rows: Row[]) {
  const byBook = new Map<string, Row[]>()
  for (const r of rows) {
    const key = `${r.user_id}|${r.edition_id}`
    byBook.set(key, [...(byBook.get(key) ?? []), r])
  }
  for (const reads of byBook.values()) {
    if (reads.length < 2) continue
    reads.sort((a, b) => (a.finished_at ?? -Infinity) - (b.finished_at ?? -Infinity) || b.past - a.past)
    reads.forEach((r, i) => (r.reread = i > 0))
  }
}

const ids = (json: string) => {
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/**
 * Progress on every challenge in the year, from the books finished in it. "New"
 * authors are ones you hadn't finished a book by before (undated reading counts as
 * before), and the first book by each counts; countries count once each.
 */
function challengeProgress(mine: Row[], books: Row[], year: number, tzOffsetMinutes: number, chosen: Set<string>): ChallengeProgress[] {
  const inOrder = [...books].sort((a, b) => a.finished_at! - b.finished_at!)
  const yearStart = Date.UTC(year, 0, 1) + tzOffsetMinutes * 60_000
  const seenAuthors = new Set<string>()
  for (const r of mine) if (r.finished_at === null || r.finished_at < yearStart) for (const a of ids(r.author_ids)) seenAuthors.add(a)

  const qualifying: Record<ChallengeId, Row[]> = { new_authors: [], countries: [], from_the_shelf: [], before_1900: [], doorstop: [], housemate_pick: [] }
  const seenCountries = new Set<string>()
  for (const r of inOrder) {
    const authors = ids(r.author_ids)
    if (authors.length && authors.some((a) => !seenAuthors.has(a))) qualifying.new_authors.push(r)
    for (const a of authors) seenAuthors.add(a)
    const fresh = ids(r.country_codes).filter((c) => !seenCountries.has(c))
    if (fresh.length) qualifying.countries.push(r)
    for (const c of fresh) seenCountries.add(c)
    if (r.shelved_at !== null && r.shelved_at < yearStart) qualifying.from_the_shelf.push(r)
    if (r.first_year !== null && r.first_year < 1900) qualifying.before_1900.push(r)
    if (r.page_count !== null && r.page_count > 600) qualifying.doorstop.push(r)
    if (r.housemate_loved) qualifying.housemate_pick.push(r)
  }
  return CHALLENGE_IDS.map((id) => {
    const list = qualifying[id]
    return {
      id,
      chosen: chosen.has(id),
      // Countries count distinct countries, which can be more than one per book.
      progress: id === 'countries' ? seenCountries.size : list.length,
      target: CHALLENGES[id].target,
      books: list.slice(0, 12).map((r) => ({ editionId: r.edition_id, title: r.title, authors: r.authors, coverUrl: r.cover_url })),
    }
  })
}

export async function setChallenge(env: Env, user: SessionUser, year: number, challenge: ChallengeId, chosen: boolean) {
  if (chosen) {
    await env.DB.prepare('INSERT OR IGNORE INTO reading_challenges (user_id, year, challenge, created_at) VALUES (?, ?, ?, ?)').bind(user.id, year, challenge, Date.now()).run()
  } else {
    await env.DB.prepare('DELETE FROM reading_challenges WHERE user_id = ? AND year = ? AND challenge = ?').bind(user.id, year, challenge).run()
  }
}

/**
 * The household's shelf at a glance: size, special copies, length and how much each
 * of you has read. Also how it grew: books first added each year (a book counts
 * from when its first copy arrived; books given away since aren't counted).
 */
async function libraryGlance(env: Env, user: SessionUser, year: number, tzOffsetMinutes: number): Promise<{ library: LibraryGlance; growth: StatsResponse['growth'] }> {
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

  const addedBy = new Map<number, number>()
  for (const b of books) {
    const y = localDate(b.added_at, tzOffsetMinutes).year
    addedBy.set(y, (addedBy.get(y) ?? 0) + 1)
  }
  const growth: StatsResponse['growth'] = []
  if (addedBy.size) {
    const first = Math.min(...addedBy.keys())
    const last = Math.max(localDate(Date.now(), tzOffsetMinutes).year, ...addedBy.keys())
    let total = 0
    for (let y = first; y <= last; y++) {
      total += addedBy.get(y) ?? 0
      growth.push({ year: y, added: addedBy.get(y) ?? 0, total })
    }
  }

  return {
    library: {
      books: books.length,
      copies: books.reduce((n, b) => n + b.copies, 0),
      special: books.reduce((n, b) => n + b.special, 0),
      averagePages: withPages.length ? Math.round(withPages.reduce((n, b) => n + b.page_count!, 0) / withPages.length) : null,
      addedInYear: addedBy.get(year) ?? 0,
      readers: [...readers.values()],
    },
    growth,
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
