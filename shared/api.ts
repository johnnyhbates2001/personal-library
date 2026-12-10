/**
 * The JSON contract between the Worker (/api) and the app. Shared so the two can't
 * drift apart. Timestamps are milliseconds since the epoch.
 */

// ─── Errors ──────────────────────────────────────────────────────────────────────

export type ApiErrorCode =
  | 'invalid_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'already_owned'
  | 'already_on_wishlist'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'internal'

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: Record<string, unknown> }
}

// ─── Accounts ────────────────────────────────────────────────────────────────────

export interface Member {
  id: string
  username: string
  displayName: string
}

export interface MeResponse {
  user: Member
  household: { id: string; name: string; members: Member[] }
  appVersion: string
}

// ─── Books ───────────────────────────────────────────────────────────────────────

export type ReadingStatus = 'unread' | 'reading' | 'read'
export const READING_STATUSES: readonly ReadingStatus[] = ['unread', 'reading', 'read']

/** The book details a household can correct. `null` means unknown. */
export interface EditableEditionFields {
  title: string
  subtitle: string | null
  authors: string | null
  publisher: string | null
  publishedDate: string | null
  pageCount: number | null
  description: string | null
  language: string | null
  editionName: string | null
  coverUrl: string | null
}

export const EDITABLE_FIELDS = [
  'title',
  'subtitle',
  'authors',
  'publisher',
  'publishedDate',
  'pageCount',
  'description',
  'language',
  'editionName',
  'coverUrl',
] as const satisfies readonly (keyof EditableEditionFields)[]

export type EditableField = (typeof EDITABLE_FIELDS)[number]

/** A specific edition: what's printed on the copy you hold. */
export interface Edition extends EditableEditionFields {
  id: string
  isbn13: string | null
  isbn10: string | null
  physicalFormat: string | null
  source: 'openlibrary' | 'google' | 'manual'
  openLibraryEditionId: string | null
  openLibraryWorkId: string | null
  googleVolumeId: string | null
}

/** One physical copy on the household shelf. `ownerUserId` null = "Ours". */
export interface Copy {
  id: string
  ownerUserId: string | null
  addedByUserId: string | null
  addedAt: number
}

export interface ReaderState {
  userId: string
  status: ReadingStatus
  startedAt: number | null
  finishedAt: number | null
  /** 1–5 stars, or null when not rated. */
  rating: number | null
}

export const MAX_RATING = 5

// ─── Library ─────────────────────────────────────────────────────────────────────

export type LibrarySort = 'added' | 'title' | 'author'
export type OwnerFilter = 'all' | 'mine' | 'ours' | `member:${string}`
export type StatusFilter = 'all' | ReadingStatus

/** One tile in the library grid: an edition the household owns, however many copies. */
export interface LibraryBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  isbn13: string | null
  addedAt: number
  copies: Pick<Copy, 'id' | 'ownerUserId'>[]
  /** Reading status for every household member who has one (absent = unread). */
  readers: Pick<ReaderState, 'userId' | 'status'>[]
  inMyUpNext: boolean
}

export interface LibraryPage {
  books: LibraryBook[]
  total: number
  nextOffset: number | null
}

export interface BookDetail {
  edition: Edition
  /** The shared record before household corrections, to show what was changed. */
  original: EditableEditionFields
  correctedFields: EditableField[]
  copies: Copy[]
  readers: ReaderState[]
  /** Household members with this book in their Up Next. */
  upNextUserIds: string[]
  /** Household members with this edition on their wishlist. */
  wishlistUserIds: string[]
}

/** Who owns a copy, from the point of view of the person asking. */
export type OwnerChoice = 'me' | 'ours' | `member:${string}`

export interface AddToLibraryRequest {
  editionId: string
  owner: OwnerChoice
  /** Add even if the household already has a copy owned by someone else. */
  allowAnotherCopy?: boolean
}

export interface AddToLibraryResponse {
  copy: Copy
  book: BookDetail
}

// ─── Discovery ───────────────────────────────────────────────────────────────────

/** Where an edition already sits in this household, so scans can warn about duplicates. */
export interface HouseholdPresence {
  copies: Copy[]
  myWishlistItemId: string | null
  wishlistUserIds: string[]
}

export interface LookupResponse {
  edition: Edition
  presence: HouseholdPresence
}

export interface WorkSearchResult {
  openLibraryWorkId: string
  title: string
  authors: string | null
  firstPublishYear: number | null
  coverUrl: string | null
  editionCount: number
}

export interface EditionCandidate {
  openLibraryEditionId: string
  title: string
  subtitle: string | null
  publisher: string | null
  publishedDate: string | null
  pageCount: number | null
  isbn13: string | null
  physicalFormat: string | null
  editionName: string | null
  language: string | null
  coverUrl: string | null
}

export interface ManualBookRequest extends Partial<EditableEditionFields> {
  title: string
  isbn?: string | null
}

// ─── Up Next ─────────────────────────────────────────────────────────────────────

export interface UpNextEntry {
  editionId: string
  position: number
  addedAt: number
  title: string
  authors: string | null
  coverUrl: string | null
  status: ReadingStatus
}

export interface UpNextResponse {
  mine: UpNextEntry[]
  others: { member: Member; entries: UpNextEntry[] }[]
}

// ─── Wishlist ────────────────────────────────────────────────────────────────────

export interface WishlistEntry {
  id: string
  addedAt: number
  edition: Edition
  /** True once someone in the household owns a copy. */
  inLibrary: boolean
}

export interface WishlistResponse {
  mine: WishlistEntry[]
  others: { member: Member; entries: WishlistEntry[] }[]
}

// ─── Recommendations ("Discover") ────────────────────────────────────────────────

/** A book suggested from Open Library: not in Folio yet. */
export interface RecommendedBook {
  /** Open Library work id (e.g. "OL27482W"): opens the edition chooser. */
  workId: string
  /** An Open Library edition to add in one tap, when Open Library names one. */
  openLibraryEditionId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  year: number | null
  /** Why it was picked, e.g. "Because you loved The Hobbit". */
  reason: string
  badge: 'trending' | 'bestseller' | null
}

/** A book on the household shelf that a housemate rated highly and you haven't read. */
export interface HouseholdPick {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  memberId: string
  rating: number
}

export interface RecommendationsResponse {
  picks: RecommendedBook[]
  fromHousehold: HouseholdPick[]
  /** When the picks were last worked out (ms), or null if never. */
  generatedAt: number | null
  /** False until you've rated or read something: picks are then just popular books. */
  personalised: boolean
  /** New picks are being worked out in the background; ask again shortly. */
  refreshing: boolean
}
