/**
 * Series from Wikidata. Books there carry "part of the series" (P179) with a "series
 * ordinal" (P1545), and an "Open Library ID" (P648), which is how Folio's works are
 * matched. One SPARQL query covers many works at once. Free, no key.
 */
import { asArray, asRecord, getJson, type ProviderContext } from './http'
import { cleanText } from './normalise'

const ENDPOINT = 'https://query.wikidata.org/sparql'
const OL_WORK = /^OL\d+W$/
const QID = /^Q\d+$/

export interface WorkSeries {
  qid: string
  name: string
  /** "1", "0.5"; null when Wikidata gives no place in the series. */
  number: string | null
}

export interface SeriesMember {
  /** The Wikidata item ("Q190192"). */
  item: string
  /** Wikidata's Open Library work, if it has one (not always the one Folio uses). */
  olWorkId: string | null
  position: string | null
  title: string
  author: string | null
}

/** "J. R. R. Tolkien" and "J.R.R. Tolkien" agree: compare surnames. */
export function surname(name: string | null | undefined): string {
  const words = (name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !['jr', 'sr', 'ii', 'iii'].includes(w))
  return words[words.length - 1] ?? ''
}

const literal = (text: string) => JSON.stringify(text)

/**
 * Series by exact title and author, for works whose Open Library id Wikidata
 * doesn't know (common: Open Library has many duplicate works). Tries the full title
 * and the part before a colon.
 */
export async function seriesForTitles(items: { key: string; title: string; author: string | null }[], ctx: ProviderContext): Promise<Map<string, WorkSeries>> {
  const found = new Map<string, WorkSeries>()
  const wanted = new Map<string, { key: string; author: string }[]>()
  for (const item of items) {
    const author = surname(item.author)
    if (!author) continue
    for (const t of new Set([item.title.trim(), item.title.split(':')[0]!.trim()])) {
      if (t.length < 2 || t.length > 200) continue
      wanted.set(t, [...(wanted.get(t) ?? []), { key: item.key, author }])
    }
  }
  if (!wanted.size) return found
  const values = [...wanted.keys()].flatMap((t) => [`${literal(t)}@en`, `${literal(t)}@mul`]).join(' ')
  const rows = await sparql(
    `SELECT ?t ?series ?ord ?en ?mul ?an WHERE {
       VALUES ?t { ${values} }
       ?work rdfs:label ?t ; p:P179 ?st ; wdt:P50 ?author .
       ?st ps:P179 ?series .
       OPTIONAL { ?st pq:P1545 ?ord }
       OPTIONAL { ?series rdfs:label ?en FILTER(LANG(?en) = "en") }
       OPTIONAL { ?series rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
       OPTIONAL { ?author rdfs:label ?an FILTER(LANG(?an) IN ("en", "mul")) }
     }`,
    ctx,
  )
  for (const row of rows) {
    const qid = qidOf(row.series?.value)
    const name = label(row, 'en', 'mul')
    const title = row.t?.value
    if (!title || !QID.test(qid) || !name) continue
    const number = cleanOrdinal(row.ord?.value)
    // Unnumbered "series" are mostly publisher lines ("classic") or wider universes.
    if (number === null) continue
    for (const want of wanted.get(title) ?? []) {
      // Same title, different book: the author has to match too.
      if (surname(row.an?.value) !== want.author) continue
      const current = found.get(want.key)
      if (!current || (current.number === null && number !== null)) found.set(want.key, { qid, name, number })
    }
  }
  return found
}

type Binding = Record<string, { value: string } | undefined>

async function sparql(query: string, ctx: ProviderContext): Promise<Binding[]> {
  const url = `${ENDPOINT}?format=json&query=${encodeURIComponent(query)}`
  const data = asRecord(await getJson(url, ctx, 9000))
  return asArray(asRecord(data?.results)?.bindings) as Binding[]
}

const qidOf = (uri: string | undefined) => uri?.split('/').pop() ?? ''
/** Wikidata ordinals are free text: keep plain numbers ("1", "2.5") only. */
const cleanOrdinal = (value: string | undefined) => (value && /^\d{1,4}(\.\d{1,2})?$/.test(value.trim()) ? value.trim() : null)
const label = (b: Binding, ...keys: string[]) => keys.map((k) => cleanText(b[k]?.value, 200)).find(Boolean) ?? null

/** The series each work belongs to. Works Wikidata doesn't know are left out. */
export async function seriesForWorks(olWorkIds: string[], ctx: ProviderContext): Promise<Map<string, WorkSeries>> {
  const ids = olWorkIds.filter((id) => OL_WORK.test(id))
  const found = new Map<string, WorkSeries>()
  if (!ids.length) return found
  const rows = await sparql(
    `SELECT ?ol ?series ?ord ?en ?mul WHERE {
       VALUES ?ol { ${ids.map((id) => `"${id}"`).join(' ')} }
       ?work wdt:P648 ?ol ; p:P179 ?st .
       ?st ps:P179 ?series .
       OPTIONAL { ?st pq:P1545 ?ord }
       OPTIONAL { ?series rdfs:label ?en FILTER(LANG(?en) = "en") }
       OPTIONAL { ?series rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
     }`,
    ctx,
  )
  for (const row of rows) {
    const ol = row.ol?.value
    const qid = qidOf(row.series?.value)
    const name = label(row, 'en', 'mul')
    if (!ol || !QID.test(qid) || !name) continue
    const number = cleanOrdinal(row.ord?.value)
    // Unnumbered "series" are mostly publisher lines ("classic") or wider universes.
    if (number === null) continue
    const current = found.get(ol)
    // A book can be in a series and a wider universe ("Mistborn" and "Cosmere"): the
    // one that numbers it is the one people mean.
    if (!current || (current.number === null && number !== null)) found.set(ol, { qid, name, number })
  }
  return found
}

/** Every book Wikidata lists in a series, with its Open Library work. */
export async function seriesMembers(qid: string, ctx: ProviderContext): Promise<{ name: string | null; members: SeriesMember[] }> {
  if (!QID.test(qid)) return { name: null, members: [] }
  const rows = await sparql(
    `SELECT ?work ?ol ?ord ?en ?mul ?sen ?smul ?an WHERE {
       ?work p:P179 ?st . ?st ps:P179 wd:${qid} .
       OPTIONAL { ?work wdt:P648 ?ol FILTER(STRENDS(?ol, "W")) }
       OPTIONAL { ?work wdt:P50 ?author . ?author rdfs:label ?an FILTER(LANG(?an) IN ("en", "mul")) }
       OPTIONAL { ?st pq:P1545 ?ord }
       OPTIONAL { ?work rdfs:label ?en FILTER(LANG(?en) = "en") }
       OPTIONAL { ?work rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
       OPTIONAL { wd:${qid} rdfs:label ?sen FILTER(LANG(?sen) = "en") }
       OPTIONAL { wd:${qid} rdfs:label ?smul FILTER(LANG(?smul) = "mul") }
     } LIMIT 300`,
    ctx,
  )
  // One entry per Wikidata item (it may list several Open Library works for it).
  const byWork = new Map<string, SeriesMember>()
  let name: string | null = null
  for (const row of rows) {
    name ??= label(row, 'sen', 'smul')
    const item = qidOf(row.work?.value)
    const title = label(row, 'en', 'mul')
    if (!item || !title || /^Q\d+$/.test(title)) continue
    const ol = row.ol?.value && OL_WORK.test(row.ol.value) ? row.ol.value : null
    const position = cleanOrdinal(row.ord?.value)
    const current = byWork.get(item)
    if (!current) byWork.set(item, { item, olWorkId: ol, position, title, author: label(row, 'an') })
    else {
      if (current.position === null && position !== null) current.position = position
      current.olWorkId ??= ol
      current.author ??= label(row, 'an')
    }
  }
  // One entry per place in the series (Wikidata sometimes has two works for one book).
  const seen = new Set<string>()
  const members = [...byWork.values()].filter((m) => {
    if (m.position === null) return true
    if (seen.has(m.position)) return false
    seen.add(m.position)
    return true
  })
  return { name, members }
}

// ─── Where authors are from ──────────────────────────────────────────────────────

export interface AuthorCountry {
  /** ISO 3166-1 numeric, e.g. "826" (as world maps key countries). */
  code: string
  name: string
}

interface PersonFacts {
  citizenships: Map<string, string>
  born: Map<string, string>
}

/** One country per author: their citizenship (the one matching where they were born,
 *  if they have several), else the country they were born in. */
function chooseCountry(facts: PersonFacts): AuthorCountry | null {
  const [first] = facts.citizenships
  for (const [code, name] of facts.citizenships) if (facts.born.has(code)) return { code, name }
  if (first) return { code: first[0], name: first[1] }
  const [born] = facts.born
  return born ? { code: born[0], name: born[1] } : null
}

const COUNTRY_FACTS = `
  OPTIONAL { ?person wdt:P27 ?c . ?c wdt:P299 ?cIso . OPTIONAL { ?c rdfs:label ?cName FILTER(LANG(?cName) = "en") } }
  OPTIONAL { ?person wdt:P19/wdt:P17 ?b . ?b wdt:P299 ?bIso . OPTIONAL { ?b rdfs:label ?bName FILTER(LANG(?bName) = "en") } }`

function collect(rows: Binding[], keyOf: (row: Binding) => string | null): Map<string, PersonFacts> {
  const people = new Map<string, PersonFacts>()
  for (const row of rows) {
    const key = keyOf(row)
    if (!key) continue
    const facts = people.get(key) ?? { citizenships: new Map(), born: new Map() }
    const iso = (v: string | undefined) => (v && /^\d{3}$/.test(v) ? v : null)
    const c = iso(row.cIso?.value)
    const b = iso(row.bIso?.value)
    if (c && row.cName?.value) facts.citizenships.set(c, row.cName.value)
    if (b && row.bName?.value) facts.born.set(b, row.bName.value)
    people.set(key, facts)
  }
  return people
}

/**
 * Countries for authors, keyed by `key`. Matched by Open Library author id, then by
 * exact name among people credited with a work on Wikidata. Authors Wikidata
 * doesn't know are left out.
 */
export async function authorCountries(authors: { key: string; olId: string | null; name: string }[], ctx: ProviderContext): Promise<Map<string, AuthorCountry | null>> {
  const found = new Map<string, AuthorCountry | null>()
  const withId = authors.filter((a) => a.olId && /^OL\d+A$/.test(a.olId))
  if (withId.length) {
    const rows = await sparql(
      `SELECT ?ol ?cIso ?cName ?bIso ?bName WHERE {
         VALUES ?ol { ${withId.map((a) => literal(a.olId!)).join(' ')} }
         ?person wdt:P648 ?ol .
         ${COUNTRY_FACTS}
       }`,
      ctx,
    )
    const people = collect(rows, (row) => row.ol?.value ?? null)
    for (const a of withId) {
      const facts = people.get(a.olId!)
      if (facts) found.set(a.key, chooseCountry(facts))
    }
  }
  const byName = authors.filter((a) => !found.has(a.key) && a.name.length >= 3 && a.name.length <= 120)
  if (byName.length) {
    const names = [...new Set(byName.map((a) => a.name.trim()))]
    const rows = await sparql(
      `SELECT ?name ?person ?cIso ?cName ?bIso ?bName WHERE {
         VALUES ?name { ${names.flatMap((n) => [`${literal(n)}@en`, `${literal(n)}@mul`]).join(' ')} }
         ?person rdfs:label ?name ; wdt:P31 wd:Q5 .
         FILTER EXISTS { ?work wdt:P50 ?person }
         ${COUNTRY_FACTS}
       }`,
      ctx,
    )
    // Two different people with the same name: too ambiguous to guess.
    const people = collect(rows, (row) => (row.name?.value && row.person?.value ? `${row.name.value.toLowerCase()}|${row.person.value}` : null))
    const byLabel = new Map<string, PersonFacts[]>()
    for (const [k, facts] of people) {
      const label = k.split('|')[0]!
      byLabel.set(label, [...(byLabel.get(label) ?? []), facts])
    }
    for (const a of byName) {
      const matches = byLabel.get(a.name.trim().toLowerCase())
      if (matches?.length === 1) found.set(a.key, chooseCountry(matches[0]!))
    }
  }
  return found
}

// ─── Where stories are set ───────────────────────────────────────────────────────

export interface StorySetting {
  /** ISO 3166-1 numeric country code. */
  code: string
  /** The country's English name. */
  name: string
  /** The place as Wikidata names it ("London"), or the country itself. */
  place: string
}

/** Each place's country: the place itself when it's a country, else its country (P17). */
const SETTING_FACTS = `
  ?work wdt:P840 ?place .
  ?place wdt:P17? ?c . ?c wdt:P299 ?iso .
  OPTIONAL { ?c rdfs:label ?cName FILTER(LANG(?cName) = "en") }
  OPTIONAL { ?place rdfs:label ?pName FILTER(LANG(?pName) IN ("en", "mul")) }`

function addSetting(found: Map<string, StorySetting[]>, key: string, row: Binding) {
  const code = row.iso?.value
  const name = cleanText(row.cName?.value, 120)
  if (!code || !/^\d{3}$/.test(code) || !name) return
  const place = cleanText(row.pName?.value, 120) ?? name
  if (/^Q\d+$/.test(place)) return
  const list = found.get(key) ?? []
  if (!list.some((s) => s.code === code && s.place === place)) list.push({ code, name, place })
  found.set(key, list)
}

/**
 * Where each work's story is set (Wikidata's "narrative location"), matched by Open
 * Library work id, then by exact title and author surname for the rest. Fictional
 * places with no country are left out. Works with no known setting aren't in the map.
 */
export async function storySettings(items: { key: string; olWorkId: string; title: string; author: string | null }[], ctx: ProviderContext): Promise<Map<string, StorySetting[]>> {
  const found = new Map<string, StorySetting[]>()
  const withId = items.filter((i) => OL_WORK.test(i.olWorkId))
  if (withId.length) {
    const keysByOl = new Map(withId.map((i) => [i.olWorkId, i.key]))
    const rows = await sparql(
      `SELECT ?ol ?iso ?cName ?pName WHERE {
         VALUES ?ol { ${withId.map((i) => `"${i.olWorkId}"`).join(' ')} }
         ?work wdt:P648 ?ol .
         ${SETTING_FACTS}
       }`,
      ctx,
    )
    for (const row of rows) {
      const key = keysByOl.get(row.ol?.value ?? '')
      if (key) addSetting(found, key, row)
    }
  }

  const wanted = new Map<string, { key: string; author: string }[]>()
  for (const item of items) {
    if (found.has(item.key)) continue
    const author = surname(item.author)
    const title = item.title.split(':')[0]!.trim()
    if (!author || title.length < 2 || title.length > 200) continue
    wanted.set(title, [...(wanted.get(title) ?? []), { key: item.key, author }])
  }
  if (wanted.size) {
    const values = [...wanted.keys()].flatMap((t) => [`${literal(t)}@en`, `${literal(t)}@mul`]).join(' ')
    const rows = await sparql(
      `SELECT ?t ?an ?iso ?cName ?pName WHERE {
         VALUES ?t { ${values} }
         ?work rdfs:label ?t ; wdt:P50 ?author .
         ?author rdfs:label ?an FILTER(LANG(?an) IN ("en", "mul"))
         ${SETTING_FACTS}
       }`,
      ctx,
    )
    for (const row of rows) {
      for (const want of wanted.get(row.t?.value ?? '') ?? []) {
        if (surname(row.an?.value) === want.author) addSetting(found, want.key, row)
      }
    }
  }
  return found
}
