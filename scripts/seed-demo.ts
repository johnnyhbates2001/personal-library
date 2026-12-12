/**
 * Fills a separate DEMO household with realistic data so every feature can be tried
 * without touching anyone's real shelf. Two demo people share it ("Johnny" and "Magi").
 *
 *   node --experimental-strip-types scripts/seed-demo.ts --local  --url http://localhost:5173
 *   node --experimental-strip-types scripts/seed-demo.ts --remote --url https://folio.<you>.workers.dev
 *
 * If the accounts already exist, add --accounts-exist (with FOLIO_PASSWORD set). Without
 * Wrangler access, --sql-out <file> writes the SQL to a file to run another way.
 *
 * The password comes from FOLIO_PASSWORD, or one is made up and printed.
 * Books are added through the app's own import (matched on Open Library by title and
 * author), and everything else through the API, so the data is exactly what the app
 * would have made. Only timestamps the API can't backdate are set with SQL afterwards,
 * and only on rows in the demo household.
 *
 * Remove it all with scripts/remove-demo.ts.
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { hashPassword } from '../worker/lib/password.ts'
import { executeSql, fail, sql } from './lib/accounts.ts'

export const DEMO_HOUSEHOLD = '0de30000-0000-4000-8000-000000000001'
export const DEMO_JOHNNY = '0de30000-0000-4000-8000-000000000002'
export const DEMO_MAGI = '0de30000-0000-4000-8000-000000000003'
const JOHNNY_LOGIN = 'demo.johnny'
const MAGI_LOGIN = 'demo.magi'

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    local: { type: 'boolean', default: false },
    remote: { type: 'boolean', default: false },
    url: { type: 'string' },
    // The demo accounts were already made (sign in with FOLIO_PASSWORD).
    'accounts-exist': { type: 'boolean', default: false },
    // Write the SQL to this file instead of running it with Wrangler, to run another way.
    'sql-out': { type: 'string' },
  },
})
if (values.local === values.remote) fail('Add --local or --remote.')
if (values['accounts-exist'] && process.env.FOLIO_PASSWORD === undefined) fail('With --accounts-exist, set FOLIO_PASSWORD to the demo password.')
const where = values.local ? '--local' : '--remote'
const runSql = (statements: string) => {
  if (values['sql-out']) {
    appendFileSync(values['sql-out'], statements)
    console.log(`    (SQL written to ${values['sql-out']}; run it against the database)`)
  } else executeSql(statements, where)
}
const base = (values.url ?? '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) fail('Give --url, the address the app is served at.')

const DAY = 86_400_000
const at = (day: string, hour = 21) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00Z`)
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const today = ymd(Date.now())
const daysAgo = (n: number) => ymd(Date.now() - n * DAY)

// ─── 1. Accounts ──────────────────────────────────────────────────────────────

const password = process.env.FOLIO_PASSWORD ?? `demo-${randomBytes(6).toString('hex')}`
if (!values['accounts-exist']) {
  console.log(`\n  Creating the demo household in the ${where === '--remote' ? 'production' : 'local'} database…`)
  const now = Date.now()
  let accountSql = `INSERT INTO households (id, name, created_at) VALUES (${sql(DEMO_HOUSEHOLD)}, 'Demo Library', ${now});\n`
  for (const [id, login, name] of [
    [DEMO_JOHNNY, JOHNNY_LOGIN, 'Johnny'],
    [DEMO_MAGI, MAGI_LOGIN, 'Magi'],
  ]) {
    const h = await hashPassword(password)
    accountSql += `INSERT INTO users (id, household_id, username, display_name, password_hash, password_salt, password_iterations, created_at, updated_at)
  VALUES (${sql(id)}, ${sql(DEMO_HOUSEHOLD)}, ${sql(login)}, ${sql(name)}, ${sql(h.hash)}, ${sql(h.salt)}, ${h.iterations}, ${now}, ${now});\n`
  }
  runSql(accountSql)
}

// ─── API client ───────────────────────────────────────────────────────────────

class Client {
  cookie = ''
  name: string
  constructor(name: string) {
    this.name = name
  }
  async call<T = any>(method: string, path: string, body?: unknown, { tolerate = false } = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: this.cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const setCookie = res.headers.get('set-cookie')
      if (setCookie) this.cookie = setCookie.split(';')[0]!
      const text = await res.text()
      if (res.ok) return (text ? JSON.parse(text) : null) as T
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)))
        continue
      }
      const message = `${this.name} ${method} ${path} → ${res.status} ${text.slice(0, 300)}`
      if (tolerate) {
        console.warn(`    ! ${message}`)
        return null as T
      }
      throw new Error(message)
    }
  }
}

const johnny = new Client('Johnny')
const magi = new Client('Magi')
await johnny.call('POST', '/api/auth/login', { username: JOHNNY_LOGIN, password })
await magi.call('POST', '/api/auth/login', { username: MAGI_LOGIN, password })

// ─── 2. Books, through the import ─────────────────────────────────────────────

type Status = 'read' | 'reading' | 'to-read' | 'paused' | 'did_not_finish'
interface Seed {
  title: string
  authors: string
  status: Status
  owned?: boolean
  rating?: number
  finished?: string
  /** Days the read took (for its start date). */
  took?: number
  readCount?: number
}

const r = (title: string, authors: string, finished: string, rating: number, took = 14, owned = true): Seed => ({ title, authors, status: 'read', finished, rating, took, owned })

const JOHNNY_BOOKS: Seed[] = [
  { ...r('Pride and Prejudice', 'Jane Austen', '2024-12-10', 5, 12), readCount: 3 },
  r('Jane Eyre', 'Charlotte Brontë', '2025-02-14', 4, 20),
  r('Frankenstein', 'Mary Shelley', '2025-10-31', 4, 9),
  r('The Count of Monte Cristo', 'Alexandre Dumas', '2026-03-20', 5, 48),
  r('One Hundred Years of Solitude', 'Gabriel García Márquez', '2026-01-25', 5, 21),
  r('Norwegian Wood', 'Haruki Murakami', '2025-12-12', 4, 10),
  r('Convenience Store Woman', 'Sayaka Murata', '2026-06-10', 3, 4, false),
  r('Never Let Me Go', 'Kazuo Ishiguro', '2026-02-18', 5, 9),
  r('Half of a Yellow Sun', 'Chimamanda Ngozi Adichie', '2026-04-22', 5, 16),
  r('Things Fall Apart', 'Chinua Achebe', '2024-08-15', 4, 7),
  r('The Name of the Wind', 'Patrick Rothfuss', '2025-05-05', 5, 25),
  r('Mistborn', 'Brandon Sanderson', '2026-07-14', 4, 17),
  r('A Little Life', 'Hanya Yanagihara', '2026-08-30', 5, 35),
  r('Normal People', 'Sally Rooney', '2026-05-12', 3, 6, false),
  r('Circe', 'Madeline Miller', '2026-09-15', 5, 11),
  r('The Song of Achilles', 'Madeline Miller', '2024-12-14', 5, 8),
  r('The Seven Husbands of Evelyn Hugo', 'Taylor Jenkins Reid', '2026-10-05', 4, 7, false),
  r('Tomorrow, and Tomorrow, and Tomorrow', 'Gabrielle Zevin', '2026-11-20', 4, 14),
  r('Project Hail Mary', 'Andy Weir', '2026-11-28', 5, 8),
  r('Station Eleven', 'Emily St. John Mandel', '2025-08-08', 4, 10),
  r("The Handmaid's Tale", 'Margaret Atwood', '2025-04-01', 4, 9),
  r('Piranesi', 'Susanna Clarke', daysAgo(2), 5, 6),
  r('The Hobbit', 'J. R. R. Tolkien', '2023-12-11', 5, 10),
  { title: 'Anna Karenina', authors: 'Leo Tolstoy', status: 'did_not_finish', finished: '2025-06-01', owned: true },
  { title: 'The Midnight Library', authors: 'Matt Haig', status: 'did_not_finish', finished: '2026-03-02', rating: 2, owned: false },
  { title: 'Klara and the Sun', authors: 'Kazuo Ishiguro', status: 'reading', owned: true },
  { title: 'The Secret History', authors: 'Donna Tartt', status: 'reading', owned: true },
  { title: "The Wise Man's Fear", authors: 'Patrick Rothfuss', status: 'paused', owned: true },
  { title: 'The Remains of the Day', authors: 'Kazuo Ishiguro', status: 'to-read', owned: true },
  { title: 'Americanah', authors: 'Chimamanda Ngozi Adichie', status: 'to-read', owned: true },
  { title: 'The Well of Ascension', authors: 'Brandon Sanderson', status: 'to-read', owned: true },
  { title: 'Rebecca', authors: 'Daphne du Maurier', status: 'to-read', owned: true },
  { title: 'Dune', authors: 'Frank Herbert', status: 'to-read', owned: true },
  { title: 'Lessons in Chemistry', authors: 'Bonnie Garmus', status: 'to-read' },
  { title: 'Babel', authors: 'R. F. Kuang', status: 'to-read' },
  { title: 'Demon Copperhead', authors: 'Barbara Kingsolver', status: 'to-read' },
]

const MAGI_BOOKS: Seed[] = [
  r('Dune', 'Frank Herbert', '2025-09-01', 5, 20, false),
  r('The Hobbit', 'J. R. R. Tolkien', '2024-03-03', 4, 8, false),
  r('Project Hail Mary', 'Andy Weir', '2026-02-10', 5, 7, false),
  r('The Martian', 'Andy Weir', '2025-01-20', 4, 9),
  r('Mistborn', 'Brandon Sanderson', '2025-11-01', 5, 14, false),
  r('The Well of Ascension', 'Brandon Sanderson', '2025-12-10', 4, 18, false),
  r('Sapiens', 'Yuval Noah Harari', '2024-06-06', 4, 25),
  r('Educated', 'Tara Westover', '2026-01-12', 5, 8),
  r('The Road', 'Cormac McCarthy', '2026-04-04', 3, 5),
  r('A Wizard of Earthsea', 'Ursula K. Le Guin', '2026-07-07', 4, 6),
  r('Children of Time', 'Adrian Tchaikovsky', '2026-09-09', 4, 15),
  r('Circe', 'Madeline Miller', '2026-10-20', 4, 10, false),
  { title: 'Neuromancer', authors: 'William Gibson', status: 'did_not_finish', finished: '2026-05-20', owned: true },
  { title: 'Foundation', authors: 'Isaac Asimov', status: 'reading', owned: true },
  { title: 'Shōgun', authors: 'James Clavell', status: 'paused', owned: true },
  { title: 'The Left Hand of Darkness', authors: 'Ursula K. Le Guin', status: 'to-read', owned: true },
  { title: 'Thinking, Fast and Slow', authors: 'Daniel Kahneman', status: 'to-read' },
  { title: 'Recursion', authors: 'Blake Crouch', status: 'to-read' },
]

// Borrowed (not owned, not wishlisted): read or reading from a library or friend.
const JOHNNY_BORROWED: Seed[] = [
  { title: 'The Thursday Murder Club', authors: 'Richard Osman', status: 'reading' },
  r('The Night Circus', 'Erin Morgenstern', '2026-10-28', 4, 12, false),
]

async function importAll(client: Client, books: Seed[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>()
  for (let i = 0; i < books.length; i += 4) {
    const batch = books.slice(i, i + 4)
    const res = await client.call<{ results: { outcome: string; title: string; editionId: string | null; match: string | null }[] }>('POST', '/api/import', {
      addOwned: true,
      books: batch.map((b) => ({
        title: b.title,
        authors: b.authors,
        isbn13: null,
        status: b.status,
        rating: b.rating ?? null,
        finishedAt: b.finished ?? null,
        owned: b.owned === true,
        readCount: b.readCount ?? null,
      })),
    })
    res.results.forEach((x, j) => {
      const book = batch[j]!
      console.log(`    ${client.name}: ${book.title.padEnd(40)} ${x.outcome} (${x.match ?? '—'})`)
      if (x.editionId) ids.set(book.title, x.editionId)
    })
  }
  return ids
}

console.log('\n  Importing books (matched on Open Library; this takes a minute)…')
const J = await importAll(johnny, [...JOHNNY_BOOKS, ...JOHNNY_BORROWED])
const M = await importAll(magi, MAGI_BOOKS)
const id = (map: Map<string, string>, title: string) => {
  const v = map.get(title)
  if (!v) console.warn(`    ! no edition for “${title}”`)
  return v
}

const details = new Map<string, any>()
async function detail(client: Client, editionId: string) {
  const d = await client.call('GET', `/api/library/books/${editionId}`)
  details.set(editionId, d)
  return d
}
const pagesOf = (d: any) => (d?.edition?.pageCount as number | null) ?? 320

// ─── 3. Reading dates, sessions and progress ──────────────────────────────────

console.log('\n  Dates, sessions and progress…')
async function datesFor(client: Client, map: Map<string, string>, books: Seed[]) {
  for (const b of books) {
    const e = map.get(b.title)
    if (!e) continue
    if (b.status === 'read' || b.status === 'did_not_finish') {
      const finished = at(b.finished!)
      const started = finished - (b.took ?? 10) * DAY
      await client.call('PUT', `/api/library/books/${e}/dates`, { startedAt: started, finishedAt: finished }, { tolerate: true })
    }
  }
}
await datesFor(johnny, J, [...JOHNNY_BOOKS, ...JOHNNY_BORROWED])
await datesFor(magi, M, MAGI_BOOKS)

/** A run of sessions ending today (or `endDay`), reaching `toPage`. */
async function sessions(client: Client, editionId: string, opts: { days: number; fromPage: number; toPage: number; endDaysAgo?: number; skipEvery?: number }) {
  const { days, fromPage, toPage, endDaysAgo = 0, skipEvery = 4 } = opts
  const reading: number[] = []
  for (let n = days - 1; n >= 0; n--) if (n % skipEvery !== skipEvery - 1) reading.push(n + endDaysAgo)
  const per = Math.max(1, Math.floor((toPage - fromPage) / reading.length))
  let page = fromPage
  for (const [i, ago] of reading.entries()) {
    const end = i === reading.length - 1 ? toPage : Math.min(toPage, page + per + ((i * 7) % 11) - 5)
    if (end <= page) continue
    await client.call('POST', `/api/library/books/${editionId}/sessions`, { day: daysAgo(ago), startPage: page, endPage: end, minutes: 15 + ((i * 13) % 50) }, { tolerate: true })
    page = end
  }
}

// Currently reading: started a few weeks ago, sessions most days.
for (const [client, map, title, days, share] of [
  [johnny, J, 'Klara and the Sun', 18, 0.62],
  [johnny, J, 'The Secret History', 9, 0.21],
  [johnny, J, 'The Thursday Murder Club', 6, 0.4],
  [magi, M, 'Foundation', 12, 0.55],
] as const) {
  const e = id(map, title)
  if (!e) continue
  await client.call('PUT', `/api/library/books/${e}/dates`, { startedAt: at(daysAgo(days)) }, { tolerate: true })
  const pages = pagesOf(await detail(client, e))
  await sessions(client, e, { days, fromPage: 0, toPage: Math.round(pages * share) })
}

// Paused: started months ago, put down part way.
for (const [client, map, title, startedAgo, page] of [
  [johnny, J, "The Wise Man's Fear", 150, 312],
  [magi, M, 'Shōgun', 90, 240],
] as const) {
  const e = id(map, title)
  if (!e) continue
  await client.call('PUT', `/api/library/books/${e}/dates`, { startedAt: at(daysAgo(startedAgo)) }, { tolerate: true })
  await client.call('PUT', `/api/library/books/${e}/progress`, { page, today }, { tolerate: true })
}

// Sessions behind some recently finished books, for the activity calendar and pace.
for (const [client, map, title, took, endAgo] of [
  [johnny, J, 'Piranesi', 6, 2],
  [johnny, J, 'Project Hail Mary', 8, Math.round((Date.now() - at('2026-11-28')) / DAY)],
  [johnny, J, 'Tomorrow, and Tomorrow, and Tomorrow', 14, Math.round((Date.now() - at('2026-11-20')) / DAY)],
  [magi, M, 'Circe', 10, Math.round((Date.now() - at('2026-10-20')) / DAY)],
] as const) {
  const e = id(map, title)
  if (!e) continue
  const pages = pagesOf(await detail(client, e))
  await sessions(client, e, { days: took, fromPage: 0, toPage: pages, endDaysAgo: endAgo, skipEvery: 5 })
}

// ─── 4. Re-reads ──────────────────────────────────────────────────────────────

console.log('  Re-reads…')
{
  const hobbit = id(J, 'The Hobbit')
  if (hobbit) {
    await johnny.call('POST', `/api/library/books/${hobbit}/past-reads`, { startedAt: at('2015-07-01'), finishedAt: at('2015-07-12'), rating: 4 }, { tolerate: true })
    await johnny.call('POST', `/api/library/books/${hobbit}/past-reads`, { startedAt: at('2019-12-02'), finishedAt: at('2019-12-11'), rating: 5 }, { tolerate: true })
  }
  // Magi is re-reading Mistborn right now.
  const mistborn = id(M, 'Mistborn')
  if (mistborn) {
    await magi.call('POST', `/api/library/books/${mistborn}/reread`, undefined, { tolerate: true })
    await magi.call('PUT', `/api/library/books/${mistborn}/dates`, { startedAt: at(daysAgo(5)) }, { tolerate: true })
    await sessions(magi, mistborn, { days: 5, fromPage: 0, toPage: 140 })
  }
}

// ─── 5. Notes and quotes ──────────────────────────────────────────────────────

console.log('  Notes and quotes…')
const NOTES: [Client, Map<string, string>, string, 'note' | 'quote', string, number?][] = [
  [johnny, J, 'Pride and Prejudice', 'quote', 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.', 1],
  [johnny, J, 'Pride and Prejudice', 'note', 'Third time reading it and Mr Collins is still the funniest character in English literature.'],
  [johnny, J, 'Jane Eyre', 'quote', 'I am no bird; and no net ensnares me: I am a free human being with an independent will.', 253],
  [johnny, J, 'Frankenstein', 'quote', 'Beware; for I am fearless, and therefore powerful.', 172],
  [johnny, J, 'Frankenstein', 'note', 'Read it for Halloween. The creature is far more sympathetic than I remembered.'],
  [johnny, J, 'Klara and the Sun', 'note', 'Loving how Klara describes the Sun. Want to talk about the ending with Magi when I’m done.'],
  [johnny, J, 'Piranesi', 'note', 'One of my favourites this year. The House! Recommend to everyone.'],
  [johnny, J, 'The Count of Monte Cristo', 'note', 'Took six weeks but worth every page. The revenge plot is so satisfying.'],
  [johnny, J, 'The Hobbit', 'quote', 'In a hole in the ground there lived a hobbit.', 1],
  [magi, M, 'Dune', 'note', 'The appendices are worth reading too. Johnny should read this next!'],
  [magi, M, 'The Martian', 'note', 'Laughed out loud several times. Great audiobook too.'],
  [magi, M, 'Foundation', 'note', 'Psychohistory is such a cool idea.'],
]
for (const [client, map, title, kind, body, page] of NOTES) {
  const e = map.get(title)
  if (e) await client.call('POST', `/api/library/books/${e}/notes`, { kind, body, page: page ?? null }, { tolerate: true })
}

// ─── 6. Tags (collections) ────────────────────────────────────────────────────

console.log('  Tags…')
const TAGS: Record<string, string[]> = {
  'Pride and Prejudice': ['Classics', 'Comfort reads', 'Favourites'],
  'Jane Eyre': ['Classics'],
  Frankenstein: ['Classics', 'Spooky season'],
  'The Count of Monte Cristo': ['Classics', 'Doorstops'],
  'Anna Karenina': ['Classics', 'Doorstops'],
  Rebecca: ['Classics', 'Spooky season'],
  'A Little Life': ['Doorstops', 'Book club'],
  Circe: ['Myths retold', 'Favourites', 'Book club'],
  'The Song of Achilles': ['Myths retold', 'Favourites'],
  Piranesi: ['Favourites'],
  'The Secret History': ['Book club', 'Dark academia'],
  Babel: ['Dark academia'],
  'Project Hail Mary': ['Comfort reads'],
  'The Hobbit': ['Comfort reads', 'Classics'],
  'The Name of the Wind': ['Fantasy'],
  "The Wise Man's Fear": ['Fantasy', 'Doorstops'],
  'Mistborn': ['Fantasy'],
  'The Well of Ascension': ['Fantasy'],
  'A Wizard of Earthsea': ['Fantasy'],
}
for (const [title, tags] of Object.entries(TAGS)) {
  const e = J.get(title) ?? M.get(title)
  if (e) await johnny.call('PUT', `/api/library/books/${e}/tags`, { tags }, { tolerate: true })
}

// ─── 7. Copies: who owns them, special ones, a second copy ────────────────────

console.log('  Copies, special copies and a second copy…')
async function copyOf(client: Client, editionId: string | undefined) {
  if (!editionId) return undefined
  const d = await detail(client, editionId)
  return d?.copies?.[0]?.id as string | undefined
}
for (const title of ['The Hobbit', 'Pride and Prejudice', 'Circe', 'Rebecca', 'Dune', 'Mistborn']) {
  const c = await copyOf(johnny, J.get(title) ?? M.get(title))
  if (c) await johnny.call('PATCH', `/api/library/copies/${c}`, { owner: 'ours' }, { tolerate: true })
}
for (const [title, tags, note] of [
  ['The Hobbit', ['first_edition', 'sentimental'], 'Grandad’s copy. His name is inside the cover.'],
  ['Circe', ['signed'], 'Signed at the Waterstones event, 2026.'],
  ['The Name of the Wind', ['gift'], 'Birthday present from Magi.'],
  ['Pride and Prejudice', ['special_edition'], 'The clothbound one with the peacock cover.'],
] as const) {
  const c = await copyOf(johnny, J.get(title))
  if (c) await johnny.call('PUT', `/api/library/copies/${c}/special`, { tags, note }, { tolerate: true })
}
// Magi also has a separate copy of Dune as well as the shared one.
if (J.get('Dune')) await magi.call('POST', '/api/library', { editionId: J.get('Dune'), owner: 'me', allowAnotherCopy: true }, { tolerate: true })

// ─── 8. The virtual bookshelf and typed places ────────────────────────────────

console.log('  Bookshelves…')
const living = (await johnny.call<{ id: string }>('POST', '/api/shelves/rooms', { name: 'Living room' })).id
const bedroom = (await johnny.call<{ id: string }>('POST', '/api/shelves/rooms', { name: 'Bedroom' })).id
const tall = (await johnny.call<{ id: string }>('POST', '/api/shelves/bookcases', { roomId: living, name: 'Tall bookcase', shelves: 4 })).id
const bedside = (await johnny.call<{ id: string }>('POST', '/api/shelves/bookcases', { roomId: bedroom, name: 'Bedside', shelves: 2 })).id
const layout = await johnny.call<{ rooms: { bookcases: { id: string; shelves: { id: string }[] }[] }[] }>('GET', '/api/shelves')
const shelvesOf = (bookcaseId: string) => layout.rooms.flatMap((r) => r.bookcases).find((b) => b.id === bookcaseId)?.shelves.map((s) => s.id) ?? []
const [t1, t2, t3, t4] = shelvesOf(tall)
const [b1, b2] = shelvesOf(bedside)
const SHELVING: [string | undefined, string[]][] = [
  [t1, ['Pride and Prejudice', 'Jane Eyre', 'Frankenstein', 'Rebecca', 'Anna Karenina', 'The Count of Monte Cristo']],
  [t2, ['The Name of the Wind', "The Wise Man's Fear", 'Mistborn', 'The Well of Ascension', 'Dune', 'The Hobbit']],
  [t3, ['Never Let Me Go', 'The Remains of the Day', 'Half of a Yellow Sun', 'Americanah', 'Things Fall Apart', 'One Hundred Years of Solitude']],
  [t4, ['Circe', 'The Song of Achilles', 'A Little Life', 'Norwegian Wood']],
  [b1, ['Klara and the Sun', 'The Secret History', 'Piranesi']],
  [b2, ['Project Hail Mary', 'Tomorrow, and Tomorrow, and Tomorrow']],
]
for (const [shelf, titles] of SHELVING) {
  if (!shelf) continue
  for (const title of titles) {
    const c = await copyOf(johnny, J.get(title))
    if (c) await johnny.call('PUT', `/api/library/copies/${c}/shelf`, { shelfId: shelf }, { tolerate: true })
  }
}
// A few typed places that aren't shelves yet (for "turn into shelves").
for (const [client, map, title, place] of [
  [johnny, J, 'Station Eleven', 'Hallway · box'],
  [johnny, J, "The Handmaid's Tale", 'Hallway · box'],
  [magi, M, 'The Martian', 'Study'],
  [magi, M, 'Sapiens', 'Study'],
  [magi, M, 'Educated', 'Study'],
] as const) {
  const c = await copyOf(client, map.get(title))
  if (c) await client.call('PUT', `/api/library/copies/${c}/location`, { location: place }, { tolerate: true })
}

// ─── 9. Loans (lent out) and borrowings (borrowed in) ─────────────────────────

console.log('  Loans and borrowings…')
{
  const c = await copyOf(johnny, J.get('The Song of Achilles'))
  if (c) await johnny.call('POST', `/api/library/copies/${c}/loans`, { borrower: 'Priya', lentAt: at(daysAgo(23)), note: 'She’s going to love it' }, { tolerate: true })
  const n = await copyOf(johnny, J.get('Never Let Me Go'))
  if (n) await johnny.call('POST', `/api/library/copies/${n}/loans`, { borrower: 'Mum', lentAt: at(daysAgo(70)) }, { tolerate: true })
  const h = await copyOf(johnny, J.get('Station Eleven'))
  if (h) {
    const d = await johnny.call('POST', `/api/library/copies/${h}/loans`, { borrower: 'Tom', lentAt: at('2026-02-01') }, { tolerate: true })
    const loan = d?.copies?.find((x: any) => x.id === h)?.loan?.id
    if (loan) await johnny.call('POST', `/api/loans/${loan}/return`, undefined, { tolerate: true })
  }
}
{
  const t = J.get('The Thursday Murder Club')
  if (t) await johnny.call('POST', `/api/library/books/${t}/borrowings`, { lender: 'Central Library', dueOn: daysAgo(-9), note: 'Renewed once' }, { tolerate: true })
  const nc = J.get('The Night Circus')
  if (nc) {
    const d = await johnny.call('POST', `/api/library/books/${nc}/borrowings`, { lender: 'Hannah' }, { tolerate: true })
    const b = d?.borrowings?.[0]?.id
    if (b) await johnny.call('POST', `/api/borrowings/${b}/return`, undefined, { tolerate: true })
  }
  // Overdue library book for Magi (borrowed for a read not started yet).
  const k = M.get('Thinking, Fast and Slow')
  if (k) await magi.call('POST', `/api/library/books/${k}/borrowings`, { lender: 'Central Library', dueOn: daysAgo(4) }, { tolerate: true })
}

// ─── 10. Up Next, wishlist extras, suggestions ────────────────────────────────

console.log('  Up Next and suggestions…')
const upNextJ = ['Dune', 'The Remains of the Day', 'The Well of Ascension', 'Rebecca', 'Americanah'].map((t) => J.get(t)).filter(Boolean)
for (const e of upNextJ) await johnny.call('POST', '/api/up-next', { editionId: e }, { tolerate: true })
for (const t of ['The Left Hand of Darkness', 'Rebecca']) {
  const e = M.get(t) ?? J.get(t)
  if (e) await magi.call('POST', '/api/up-next', { editionId: e }, { tolerate: true })
}
if (J.get('Dune')) await magi.call('POST', `/api/library/books/${J.get('Dune')}/suggestions`, { toUserId: DEMO_JOHNNY, message: 'You HAVE to read this. Ignore the first 50 pages of politics, it gets so good.' }, { tolerate: true })
if (J.get('Piranesi')) await johnny.call('POST', `/api/library/books/${J.get('Piranesi')}/suggestions`, { toUserId: DEMO_MAGI, message: 'Short, strange and beautiful. Think you’d really like it.' }, { tolerate: true })
if (J.get('Circe')) await magi.call('POST', `/api/library/books/${J.get('Circe')}/suggestions`, { toUserId: DEMO_JOHNNY, message: null }, { tolerate: true })

// ─── 11. Goals and challenges ─────────────────────────────────────────────────

console.log('  Goals and challenges…')
await johnny.call('PUT', '/api/stats/goal', { year: 2026, target: 24 }, { tolerate: true })
await johnny.call('PUT', '/api/stats/goal', { year: 2025, target: 20 }, { tolerate: true })
await magi.call('PUT', '/api/stats/goal', { year: 2026, target: 15 }, { tolerate: true })
for (const c of ['countries', 'doorstop', 'housemate_pick', 'from_the_shelf']) await johnny.call('PUT', '/api/stats/challenges', { year: 2026, challenge: c, chosen: true }, { tolerate: true })
for (const c of ['new_authors', 'before_1900']) await magi.call('PUT', '/api/stats/challenges', { year: 2026, challenge: c, chosen: true }, { tolerate: true })

// ─── 12. Backdate when copies were added (only in the demo household) ─────────

console.log('  Backdating when books joined the shelf…')
{
  // A copy arrives a little before its first read, or on a spread of dates since 2022.
  const firstRead = new Map<string, number>()
  for (const b of [...JOHNNY_BOOKS, ...MAGI_BOOKS]) {
    const e = J.get(b.title) ?? M.get(b.title)
    if (!e || !b.finished) continue
    const start = at(b.finished) - (b.took ?? 10) * DAY
    firstRead.set(e, Math.min(firstRead.get(e) ?? Infinity, start))
  }
  // Earliest read of The Hobbit was 2015 (a past read) and of Pride and Prejudice long ago.
  let stmts = ''
  let k = 0
  for (const e of new Set([...J.values(), ...M.values()])) {
    k++
    const spread = Date.parse('2022-03-01') + ((k * 37) % 48) * 30 * DAY // 2022 → early 2026
    const added = firstRead.has(e) ? firstRead.get(e)! - (20 + (k % 40)) * DAY : Math.min(spread, Date.now() - 45 * DAY)
    stmts += `UPDATE library_items SET added_at = ${added}, updated_at = ${added} WHERE household_id = ${sql(DEMO_HOUSEHOLD)} AND edition_id = ${sql(e)} AND added_at > ${added};\n`
    stmts += `UPDATE wishlist_items SET added_at = ${Date.now() - ((k * 11) % 200) * DAY} WHERE user_id IN (${sql(DEMO_JOHNNY)}, ${sql(DEMO_MAGI)}) AND edition_id = ${sql(e)};\n`
  }
  // Magi's second copy of Dune arrived recently.
  stmts += `UPDATE library_items SET added_at = ${Date.now() - 12 * DAY} WHERE household_id = ${sql(DEMO_HOUSEHOLD)} AND owner_user_id = ${sql(DEMO_MAGI)} AND edition_id = ${sql(J.get('Dune') ?? '')};\n`
  runSql(stmts)
}

// ─── 13. Kick off Discover ────────────────────────────────────────────────────

console.log('  Asking Discover to work out picks…')
await johnny.call('POST', '/api/recommendations/refresh', undefined, { tolerate: true })
await magi.call('POST', '/api/recommendations/refresh', undefined, { tolerate: true })

const stats = await johnny.call('GET', '/api/stats?year=2026', undefined, { tolerate: true })
console.log(`\n  ✓ Done. Johnny has read ${stats?.booksRead ?? '?'} books in 2026 (goal ${stats?.goal ?? '?'}).`)
console.log(`\n  Sign in as “${JOHNNY_LOGIN}” or “${MAGI_LOGIN}” with the password: ${password}`)
console.log('  Remove everything later with: node --experimental-strip-types scripts/remove-demo.ts --remote\n')
