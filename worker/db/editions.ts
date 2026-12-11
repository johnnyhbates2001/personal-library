import type { EditableEditionFields, EditableField, Edition } from '../../shared/api'
import { newId } from '../lib/ids'
import { authorSortKey, joinAuthors, type NormalisedAuthor, type NormalisedEdition } from '../providers/normalise'

export interface EditionRow {
  id: string
  work_id: string | null
  isbn_13: string | null
  isbn_10: string | null
  title: string
  subtitle: string | null
  authors_text: string | null
  author_sort: string | null
  publisher: string | null
  published_date: string | null
  page_count: number | null
  description: string | null
  language: string | null
  edition_name: string | null
  physical_format: string | null
  cover_url: string | null
  series_name: string | null
  series_number: string | null
  ol_edition_id: string | null
  google_volume_id: string | null
  source: Edition['source']
  work_ol_id: string | null
}

/** Household corrections. NULL = not corrected; '' (or 0) = cleared. */
export interface OverrideColumns {
  o_title: string | null
  o_subtitle: string | null
  o_authors_text: string | null
  o_publisher: string | null
  o_published_date: string | null
  o_page_count: number | null
  o_description: string | null
  o_language: string | null
  o_edition_name: string | null
  o_cover_url: string | null
  o_series_name: string | null
  o_series_number: string | null
}

/** Maps API field names to their columns. */
export const FIELD_COLUMNS: Record<EditableField, { column: string; override: keyof OverrideColumns }> = {
  title: { column: 'title', override: 'o_title' },
  subtitle: { column: 'subtitle', override: 'o_subtitle' },
  authors: { column: 'authors_text', override: 'o_authors_text' },
  publisher: { column: 'publisher', override: 'o_publisher' },
  publishedDate: { column: 'published_date', override: 'o_published_date' },
  pageCount: { column: 'page_count', override: 'o_page_count' },
  description: { column: 'description', override: 'o_description' },
  language: { column: 'language', override: 'o_language' },
  editionName: { column: 'edition_name', override: 'o_edition_name' },
  coverUrl: { column: 'cover_url', override: 'o_cover_url' },
  series: { column: 'series_name', override: 'o_series_name' },
  seriesNumber: { column: 'series_number', override: 'o_series_number' },
}

/**
 * SQL for one display column with the household's correction applied, for use in
 * list queries. Assumes the aliases `e` (editions) and `o` (overrides).
 */
export function effective(column: string): string {
  const cleared = column === 'page_count' ? '0' : "''"
  return `(CASE WHEN o.${column} IS NULL THEN e.${column} ELSE NULLIF(o.${column}, ${cleared}) END)`
}

/** A year (as a number) from a free-text date like "1991", "2020-09-29" or "April 2, 2013". */
const yearIn = (text: string) => `(CASE WHEN substr(${text}, 1, 4) GLOB '[0-9][0-9][0-9][0-9]' THEN CAST(substr(${text}, 1, 4) AS INTEGER)
  WHEN substr(${text}, -4) GLOB '[0-9][0-9][0-9][0-9]' THEN CAST(substr(${text}, -4) AS INTEGER) END)`

/** When the book was first published: the household's corrected date if there is
 *  one, else Open Library's first publication year for the work, else this edition's
 *  date. Assumes the aliases `e` and `o`. */
export const YEAR_SQL = `COALESCE(${yearIn("NULLIF(o.published_date, '')")}, (SELECT yw.first_publish_year FROM works yw WHERE yw.id = e.work_id), ${yearIn('e.published_date')})`

/** Page count for stats and progress: the edition's, else Open Library's typical
 *  count for the work. Assumes the alias `e` (and `o`, as for effective()). */
export const PAGES_SQL = `COALESCE(${effective('page_count')}, (SELECT pw.page_count_median FROM works pw WHERE pw.id = e.work_id))`

export const EDITION_SELECT = `
  SELECT e.*, w.ol_work_id AS work_ol_id,
    o.title AS o_title, o.subtitle AS o_subtitle, o.authors_text AS o_authors_text,
    o.publisher AS o_publisher, o.published_date AS o_published_date, o.page_count AS o_page_count,
    o.description AS o_description, o.language AS o_language, o.edition_name AS o_edition_name,
    o.cover_url AS o_cover_url, o.series_name AS o_series_name, o.series_number AS o_series_number
  FROM editions e
  LEFT JOIN works w ON w.id = e.work_id
  LEFT JOIN household_edition_overrides o ON o.household_id = ?1 AND o.edition_id = e.id`

function originalFields(row: EditionRow): EditableEditionFields {
  return {
    title: row.title,
    subtitle: row.subtitle,
    authors: row.authors_text,
    publisher: row.publisher,
    publishedDate: row.published_date,
    pageCount: row.page_count,
    description: row.description,
    language: row.language,
    editionName: row.edition_name,
    coverUrl: row.cover_url,
    series: row.series_name,
    seriesNumber: row.series_number,
  }
}

export function toEditionView(row: EditionRow & Partial<OverrideColumns>): {
  edition: Edition
  original: EditableEditionFields
  correctedFields: EditableField[]
} {
  const original = originalFields(row)
  const fields = { ...original } as Record<EditableField, string | number | null>
  const correctedFields: EditableField[] = []
  for (const [field, { override }] of Object.entries(FIELD_COLUMNS) as [EditableField, (typeof FIELD_COLUMNS)[EditableField]][]) {
    const value = row[override]
    if (value === null || value === undefined) continue
    correctedFields.push(field)
    fields[field] = value === '' || value === 0 ? null : value
  }
  const edition: Edition = {
    ...(fields as unknown as EditableEditionFields),
    title: (fields.title as string | null) ?? row.title,
    id: row.id,
    isbn13: row.isbn_13,
    isbn10: row.isbn_10,
    physicalFormat: row.physical_format,
    source: row.source,
    openLibraryEditionId: row.ol_edition_id,
    openLibraryWorkId: row.work_ol_id,
    googleVolumeId: row.google_volume_id,
  }
  return { edition, original, correctedFields }
}

export async function getEditionForHousehold(db: D1Database, householdId: string, editionId: string) {
  const row = await db
    .prepare(`${EDITION_SELECT} WHERE e.id = ?2`)
    .bind(householdId, editionId)
    .first<EditionRow & OverrideColumns>()
  return row ? toEditionView(row) : null
}

export async function findEditionIdBy(
  db: D1Database,
  ids: { isbn13?: string | null; openLibraryEditionId?: string | null; googleVolumeId?: string | null },
): Promise<string | null> {
  const row = await db
    .prepare('SELECT id FROM editions WHERE isbn_13 = ?1 OR ol_edition_id = ?2 OR google_volume_id = ?3 LIMIT 1')
    .bind(ids.isbn13 ?? null, ids.openLibraryEditionId ?? null, ids.googleVolumeId ?? null)
    .first<{ id: string }>()
  return row?.id ?? null
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
}

export interface NewEditionInput extends Omit<NormalisedEdition, 'source'> {
  source: Edition['source']
  createdByUserId?: string | null
}

/**
 * Stores an edition with its work and authors in one atomic batch, reusing any rows
 * that already exist. If the same edition is already stored (same ISBN-13, Open
 * Library id or Google id), returns that one instead. That also covers two people
 * scanning the same new book at the same moment.
 */
export async function saveEdition(db: D1Database, input: NewEditionInput): Promise<string> {
  const existing = await findEditionIdBy(db, input)
  if (existing) return existing

  const now = Date.now()
  const editionId = newId()
  const statements: D1PreparedStatement[] = []

  if (input.openLibraryWorkId) {
    statements.push(
      db
        .prepare(
          `INSERT INTO works (id, title, ol_work_id, subjects, subjects_fetched_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
           ON CONFLICT (ol_work_id) DO UPDATE SET
             subjects = COALESCE(works.subjects, excluded.subjects),
             subjects_fetched_at = COALESCE(works.subjects_fetched_at, excluded.subjects_fetched_at)`,
        )
        .bind(
          newId(),
          input.workTitle ?? input.title,
          input.openLibraryWorkId,
          input.subjects ? JSON.stringify(input.subjects) : null,
          input.subjects ? now : null,
          now,
        ),
    )
  }

  const authorsText = joinAuthors(input.authors)
  statements.push(
    db
      .prepare(
        `INSERT INTO editions (
          id, work_id, isbn_13, isbn_10, title, subtitle, authors_text, author_sort, publisher,
          published_date, page_count, description, language, edition_name, physical_format,
          cover_url, ol_edition_id, google_volume_id, source, created_by_user_id, fetched_at,
          created_at, updated_at, series_name, series_number
        ) VALUES (
          ?1, (SELECT id FROM works WHERE ol_work_id = ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9,
          ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?22,
          -- The work's series, if Wikidata has already been asked; else what we were given.
          COALESCE((SELECT series_name FROM works WHERE ol_work_id = ?2), ?23),
          CASE WHEN (SELECT series_name FROM works WHERE ol_work_id = ?2) IS NOT NULL
            THEN (SELECT series_number FROM works WHERE ol_work_id = ?2) ELSE ?24 END
        )`,
      )
      .bind(
        editionId,
        input.openLibraryWorkId,
        input.isbn13,
        input.isbn10,
        input.title,
        input.subtitle,
        authorsText,
        authorSortKey(authorsText),
        input.publisher,
        input.publishedDate,
        input.pageCount,
        input.description,
        input.language,
        input.editionName,
        input.physicalFormat,
        input.coverUrl,
        input.openLibraryEditionId,
        input.googleVolumeId,
        input.source,
        input.createdByUserId ?? null,
        input.source === 'manual' ? null : now,
        now,
        input.series ?? null,
        input.series ? (input.seriesNumber ?? null) : null,
      ),
  )

  statements.push(...authorStatements(db, editionId, input.authors, now))

  try {
    await db.batch(statements)
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await findEditionIdBy(db, input)
      if (raced) return raced
    }
    throw error
  }
  return editionId
}

export function authorStatements(db: D1Database, editionId: string, authors: NormalisedAuthor[], now: number): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = []
  const seen = new Set<string>()
  authors.forEach((author, position) => {
    const key = author.openLibraryId ?? author.name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    statements.push(
      db
        .prepare('INSERT INTO authors (id, name, ol_author_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
        .bind(newId(), author.name, author.openLibraryId, now),
    )
    statements.push(
      author.openLibraryId
        ? db
            .prepare(
              `INSERT INTO edition_authors (edition_id, author_id, position)
               SELECT ?, id, ? FROM authors WHERE ol_author_id = ? ON CONFLICT DO NOTHING`,
            )
            .bind(editionId, position, author.openLibraryId)
        : db
            .prepare(
              `INSERT INTO edition_authors (edition_id, author_id, position)
               SELECT ?, id, ? FROM authors WHERE ol_author_id IS NULL AND name = ? COLLATE NOCASE ON CONFLICT DO NOTHING`,
            )
            .bind(editionId, position, author.name),
    )
  })
  return statements
}

// ─── Negative cache ──────────────────────────────────────────────────────────────

const MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000

export async function isRecentMiss(db: D1Database, isbn13: string): Promise<boolean> {
  const row = await db.prepare('SELECT checked_at FROM isbn_misses WHERE isbn_13 = ?').bind(isbn13).first<{ checked_at: number }>()
  return !!row && Date.now() - row.checked_at < MISS_TTL_MS
}

export async function recordMiss(db: D1Database, isbn13: string): Promise<void> {
  await db
    .prepare('INSERT INTO isbn_misses (isbn_13, checked_at) VALUES (?, ?) ON CONFLICT (isbn_13) DO UPDATE SET checked_at = excluded.checked_at')
    .bind(isbn13, Date.now())
    .run()
}

export async function clearMiss(db: D1Database, isbn13: string): Promise<void> {
  await db.prepare('DELETE FROM isbn_misses WHERE isbn_13 = ?').bind(isbn13).run()
}
