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

/** "paused": put down for now, still started. "did_not_finish": given up (finishedAt is when). */
export type ReadingStatus = 'unread' | 'reading' | 'read' | 'paused' | 'did_not_finish'
export const READING_STATUSES: readonly ReadingStatus[] = ['unread', 'reading', 'read', 'paused', 'did_not_finish']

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
  /** The series it belongs to ("Mistborn"), and its place in it ("1", "2.5"). */
  series: string | null
  seriesNumber: string | null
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
  'series',
  'seriesNumber',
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
  /** Set while the copy is lent to someone outside the household. */
  loan: CopyLoan | null
  /** Where it lives at home, e.g. "Living room · shelf 2". */
  location: string | null
  /** The bookcase shelf it stands on, if it's been put on one (location then names it). */
  shelfId: string | null
  /** Signed, a first edition, sentimental…: null for an ordinary copy. */
  special: SpecialCopy | null
}

export const SPECIAL_TAGS = ['signed', 'first_edition', 'special_edition', 'sentimental', 'gift'] as const
export type SpecialTag = (typeof SPECIAL_TAGS)[number]
export const SPECIAL_TAG_LABEL: Record<SpecialTag, string> = {
  signed: 'Signed',
  first_edition: 'First edition',
  special_edition: 'Special edition',
  sentimental: 'Sentimental',
  gift: 'A gift',
}

export interface SpecialCopy {
  tags: SpecialTag[]
  /** e.g. "Signed at Hay Festival, 2019". */
  note: string | null
}

export interface CopyLoan {
  id: string
  borrower: string
  lentAt: number
  lentByUserId: string | null
  note: string | null
}

export interface ReaderState {
  userId: string
  status: ReadingStatus
  startedAt: number | null
  finishedAt: number | null
  /** 1–5 stars, or null when not rated. */
  rating: number | null
  /** The page you're on, while reading (optional). */
  progressPage: number | null
}

export const MAX_RATING = 5

// ─── Library ─────────────────────────────────────────────────────────────────────

export type LibrarySort = 'added' | 'title' | 'author' | 'series' | 'rating' | 'year'
export type OwnerFilter = 'all' | 'mine' | 'ours' | 'lent' | `member:${string}`
/** A reading status of yours, or a household one: "nobody has read or started it",
 *  "someone else has read it and you haven't". */
export type StatusFilter = 'all' | ReadingStatus | 'unread_by_all' | 'read_by_others'
export const HOUSEHOLD_STATUS_FILTERS = ['unread_by_all', 'read_by_others'] as const

/** One tile in the library grid: an edition the household owns, however many copies. */
export interface LibraryBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  isbn13: string | null
  addedAt: number
  copies: (Pick<Copy, 'id' | 'ownerUserId' | 'location'> & { lentTo: string | null; special: boolean })[]
  pageCount: number | null
  series: string | null
  seriesNumber: string | null
  /** When the book was first published, if known. */
  year: number | null
  /** Your star rating, if you've rated it. */
  myRating: number | null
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
  /** How fast you usually read, while you're reading this book (null until Folio knows). */
  myPace: ReadingPace | null
  /** The household's tags on this book, A to Z. */
  tags: string[]
  /** Your reading sessions of this book, most recent day first. */
  mySessions: ReadingSession[]
  /** Notes and quotes from everyone in the household, oldest first. Only the writer can change one. */
  notes: BookNote[]
  /** The book's authors, in order, for their author pages. */
  authorLinks: { id: string; name: string }[]
  /** Your earlier finished reads of this book, most recent first (the current one is in `readers`). */
  pastReads: PastRead[]
  /** The household's borrowings of this book: open ones first, then the last few given back. */
  borrowings: Borrowing[]
  /** Suggestions of this book between you and a housemate that are still open. */
  suggestions: BookSuggestion[]
}

/** A book borrowed from a library or a friend, by one person. */
export interface Borrowing {
  id: string
  userId: string
  lender: string
  borrowedAt: number
  /** YYYY-MM-DD, or null when there's no due date. */
  dueOn: string | null
  returnedAt: number | null
  note: string | null
}

export interface BorrowRequest {
  lender: string
  dueOn?: string | null
  note?: string | null
}

/** "You'd like this": a book a housemate suggests, with a line of their own. */
export interface BookSuggestion {
  id: string
  fromUserId: string
  toUserId: string
  message: string | null
  createdAt: number
}

/** A suggestion as it shows in Discover, with the book. */
export interface SuggestionCard extends BookSuggestion {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  /** The household owns a copy (so it can go in Up Next); otherwise it can be wishlisted. */
  owned: boolean
  onMyWishlist: boolean
  inMyUpNext: boolean
  myStatus: ReadingStatus
}

export interface SuggestionsResponse {
  /** For you, newest first. */
  received: SuggestionCard[]
}

/** One earlier time you read a book: its own dates and the rating you gave it then. */
export interface PastRead {
  id: string
  startedAt: number | null
  finishedAt: number | null
  rating: number | null
}

export interface AddPastReadRequest {
  startedAt?: number | null
  finishedAt?: number | null
  rating?: number | null
}

export type NoteKind = 'note' | 'quote'
export const MAX_NOTE_LENGTH = 2000

export interface BookNote {
  id: string
  userId: string
  kind: NoteKind
  body: string
  /** The page a quote is on, if given. */
  page: number | null
  createdAt: number
  updatedAt: number
}

/**
 * Your usual reading speed, in pages a day (counting days you didn't read). From
 * your reading sessions over the last four weeks when there are enough of them,
 * else from recent books with start and finish dates.
 */
export interface ReadingPace {
  pagesPerDay: number
  basis: 'sessions' | 'books'
  /** How many sessions or books it's based on. */
  count: number
}

/** A day you read a book: where you started and stopped, and for how long. */
export interface ReadingSession {
  id: string
  /** The day in the reader's time zone, as YYYY-MM-DD. */
  day: string
  /** Null when Folio doesn't know where you began that day. */
  startPage: number | null
  endPage: number
  /** Pages read that day, when the start is known. */
  pages: number | null
  minutes: number | null
}

/** Log (or correct) the session for one day. Your current page follows the latest session. */
export interface LogSessionRequest {
  day: string
  startPage?: number | null
  endPage: number
  minutes?: number | null
}

/** Today in the reader's time zone (YYYY-MM-DD), sent with page and status changes
 *  so they can be recorded as a reading session. */
export interface TodayField {
  today?: string
}

/** Who owns a copy, from the point of view of the person asking. */
export type OwnerChoice = 'me' | 'ours' | `member:${string}`

export interface AddToLibraryRequest {
  editionId: string
  owner: OwnerChoice
  /** Add even if the household already has a copy owned by someone else. */
  allowAnotherCopy?: boolean
  /** Where the copy will live. */
  location?: string | null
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

/** A book (an Open Library work), before choosing an edition. */
export interface WorkDetail {
  openLibraryWorkId: string
  title: string
  authors: string | null
  description: string | null
  firstPublishYear: number | null
  coverUrl: string | null
  subjects: string[]
  /** Someone in the household owns an edition of it. */
  owned: boolean
  /** It's on your wishlist, as this book or as one of its editions. */
  onMyWishlist: boolean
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
  progressPage: number | null
  pageCount: number | null
}

export interface UpNextResponse {
  mine: UpNextEntry[]
  others: { member: Member; entries: UpNextEntry[] }[]
  /** Books you've paused, most recently put down first: waiting to be picked up again. */
  paused: PausedBook[]
  /** Books you've borrowed and not given back yet, soonest due first. */
  borrowed: BorrowedBook[]
}

export interface BorrowedBook {
  borrowingId: string
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  lender: string
  borrowedAt: number
  dueOn: string | null
  status: ReadingStatus
  progressPage: number | null
  pageCount: number | null
}

export interface PausedBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  progressPage: number | null
  pageCount: number | null
  /** When you paused it. */
  pausedAt: number
}

// ─── Wishlist ────────────────────────────────────────────────────────────────────

export interface WishlistEntry {
  id: string
  addedAt: number
  edition: Edition
  /** True once someone in the household owns a copy (of any edition, for anyEdition). */
  inLibrary: boolean
  /** Wished for as a book, not this edition: any edition will do. */
  anyEdition: boolean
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

/** A book you and a housemate would both enjoy: on the shelf, or not in Folio yet. */
export interface TogetherPick {
  /** On the household shelf, unread by both of you. */
  editionId: string | null
  /** Otherwise an Open Library work (opens the page about the book). */
  workId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  /** What you both like about it, e.g. "You both like Ursula K. Le Guin". */
  reason: string
}

/** A recent book by an author you like. */
export interface NewReleaseBook {
  workId: string
  openLibraryEditionId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  /** The year it was first published (this year or last; occasionally next). */
  year: number
  /** e.g. "New from Ursula K. Le Guin". */
  reason: string
  /** Not shown to you before this. */
  isNew: boolean
}

export interface RecommendationsResponse {
  picks: RecommendedBook[]
  /** Recent books by authors you like, newest first. */
  newReleases: NewReleaseBook[]
  fromHousehold: HouseholdPick[]
  /** For you and each housemate: books you'd both like (empty until you've both rated or read some). */
  together: { memberId: string; books: TogetherPick[] }[]
  /** When the picks were last worked out (ms), or null if never. */
  generatedAt: number | null
  /** False until you've rated or read something: picks are then just popular books. */
  personalised: boolean
  /** New picks are being worked out in the background; ask again shortly. */
  refreshing: boolean
  /** The next book in series you've been reading. */
  nextInSeries: SeriesBook[]
}

// ─── Series ──────────────────────────────────────────────────────────────────────

/** One book of a series: in Folio (editionId) or only on Open Library (workId). */
export interface SeriesBook {
  series: string
  /** Its place in the series ("1", "2.5"), when known. */
  position: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  /** Set when the book is in Folio for this household (on the shelf or in someone's history). */
  editionId: string | null
  /** The Open Library work, to choose an edition of a book not in Folio. */
  workId: string | null
  /** An Open Library edition to add in one tap. */
  openLibraryEditionId: string | null
  owned: boolean
  myStatus: ReadingStatus
  onMyWishlist: boolean
}

export interface SeriesResponse {
  name: string
  books: SeriesBook[]
}

// ─── Lending ─────────────────────────────────────────────────────────────────────

export interface LendRequest {
  borrower: string
  /** When it was lent (ms); defaults to now. */
  lentAt?: number
  note?: string | null
}

export interface LoanEntry extends CopyLoan {
  copyId: string
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  ownerUserId: string | null
}

export interface LoansResponse {
  /** Copies out on loan right now, longest-out first. */
  active: LoanEntry[]
  /** Names lent to before, most recent first, for quick entry. */
  borrowers: string[]
}

// ─── Reading stats ───────────────────────────────────────────────────────────────

export interface StatsBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  /** When it was finished (ms), if known. */
  finishedAt: number | null
  rating: number | null
  pageCount: number | null
  /** Whether the household owns a copy (otherwise it's reading history only). */
  owned: boolean
  /** You'd read it before: this is a second (or later) read. */
  reread: boolean
}

export interface StatsResponse {
  year: number
  /** Years with finished books, newest first (always includes this year). */
  years: number[]
  goal: number | null
  booksRead: number
  pagesRead: number
  /** Books finished this year whose page count is unknown (pagesRead leaves them out). */
  booksWithoutPages: number
  averageRating: number | null
  /** How many books got 1, 2, 3, 4 and 5 stars. */
  ratings: [number, number, number, number, number]
  /** Books finished in each month, January first. */
  byMonth: number[]
  topAuthors: { name: string; count: number }[]
  topSubjects: { name: string; count: number }[]
  highlights: {
    longest: StatsBook | null
    shortest: StatsBook | null
    favourite: StatsBook | null
    first: StatsBook | null
    latest: StatsBook | null
  }
  /** Finished this year, most recent first. */
  books: StatsBook[]
  /** Read, but with no date (often from an import): counted in allTime only. */
  undated: StatsBook[]
  allTime: { booksRead: number; pagesRead: number }
  /** Your housemates' totals for the same year (their reading is visible to you). */
  household: { memberId: string; booksRead: number; pagesRead: number }[]
  /** Days in the year you read, started or finished a book, in date order. */
  activity: ActivityDay[]
  /** Your reading sessions in the year, added up. */
  sessions: { days: number; pages: number; minutes: number }
  /** The household's shelf as it is now (not tied to the year, except addedInYear). */
  library: LibraryGlance
  /** How the shelf grew: books first added each year, and the shelf's size at the end of it. Oldest first. */
  growth: { year: number; added: number; total: number }[]
  /** Your reading year by year, oldest first: how your tastes have changed. */
  tastes: TasteYear[]
  /** Every challenge, with your progress in the year and whether you chose it. */
  challenges: ChallengeProgress[]
  /** Books you finished around today's date in earlier years, closest first. Added in 1.15. */
  onThisDay: OnThisDay[]
}

/** "A year ago today you finished…" */
export interface OnThisDay {
  book: StatsBook
  yearsAgo: number
  /** Days between that date and today's date (0 = the same day; negative = a few days later in the year). */
  daysOff: number
}

/** Optional yearly challenges. Progress counts books finished in the year. */
export const CHALLENGES = {
  new_authors: { title: 'New voices', description: 'Read 5 books by authors you hadn’t read before', target: 5 },
  countries: { title: 'Passport stamps', description: 'Read authors from 5 different countries', target: 5 },
  from_the_shelf: { title: 'Shelf rescue', description: 'Finish 5 books that were on the shelf before the year began', target: 5 },
  before_1900: { title: 'Old friend', description: 'Read a book first published before 1900', target: 1 },
  doorstop: { title: 'Doorstop', description: 'Finish a book over 600 pages', target: 1 },
  housemate_pick: { title: 'Their favourite', description: 'Read a book your housemate gave 4 or 5 stars', target: 1 },
} as const
export type ChallengeId = keyof typeof CHALLENGES
export const CHALLENGE_IDS = Object.keys(CHALLENGES) as ChallengeId[]

export interface ChallengeProgress {
  id: ChallengeId
  /** You chose it for this year. */
  chosen: boolean
  progress: number
  target: number
  /** The books that count, in the order you finished them. */
  books: { editionId: string; title: string; authors: string | null; coverUrl: string | null }[]
}

export interface ActivityDay {
  /** The day in the reader's time zone, as YYYY-MM-DD. */
  date: string
  finished: { editionId: string; title: string }[]
  started: { editionId: string; title: string }[]
  /** Reading sessions that day. */
  read: { editionId: string; title: string; pages: number | null; minutes: number | null }[]
}

export interface TasteYear {
  year: number
  booksRead: number
  /** Most-read subjects that year, up to four. */
  topSubjects: string[]
  /** The author you read most that year, when you read more than one of their books. */
  topAuthor: string | null
  averageRating: number | null
  averagePages: number | null
}

export interface LibraryGlance {
  /** Different books on the shelf, and the copies of them (two people can each own one). */
  books: number
  copies: number
  /** Copies marked signed, first edition, sentimental and so on. */
  special: number
  /** Average length of the books on the shelf with a known page count. */
  averagePages: number | null
  /** Books first added to the shelf during the stats year. */
  addedInYear: number
  /** For each person in the household, you first: how much of the shelf they've read. */
  readers: { memberId: string; read: number; reading: number }[]
}

// ─── Locations ───────────────────────────────────────────────────────────────────

export interface LocationsResponse {
  /** Places the household has used, with how many copies are there, most used first. */
  locations: { name: string; count: number }[]
  /** Copies with no place recorded. */
  unplaced: number
}

// ─── Authors ─────────────────────────────────────────────────────────────────────

/** A book by the author that the household has (owned, wished for or read). */
export interface AuthorBook {
  editionId: string
  title: string
  coverUrl: string | null
  year: number | null
  owned: boolean
  myStatus: ReadingStatus
  /** Household members who've read it. */
  readBy: string[]
  onMyWishlist: boolean
}

/** One of the author's other books on Open Library, not in the household. */
export interface AuthorWork {
  workId: string
  title: string
  year: number | null
  coverUrl: string | null
  onMyWishlist: boolean
}

export interface AuthorResponse {
  id: string
  name: string
  country: { code: string; name: string } | null
  books: AuthorBook[]
  /** Null when the author isn't linked to Open Library, or it couldn't be reached. */
  works: AuthorWork[] | null
}

// ─── Tidy up ─────────────────────────────────────────────────────────────────────

export interface TidyBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
}

/** Gaps to fill in on the shelf. `total` can be more than the books listed (up to 100). */
export interface TidyResponse {
  /** Typed in by hand and not linked to Open Library yet (no series, subjects or author pages). */
  notLinked: { total: number; books: TidyBook[] }
  noCover: { total: number; books: TidyBook[] }
  noPages: { total: number; books: TidyBook[] }
  noCountry: { total: number; books: (TidyBook & { authorsWithoutCountry: { id: string; name: string }[] })[] }
  /** Books the household owns in more than one edition, grouped by book. */
  twoEditions: { workTitle: string; books: TidyBook[] }[]
}

// ─── Bookshelves ─────────────────────────────────────────────────────────────────

/** Room and bookcase names are kept short so a shelf's full label fits a place (80 characters). */
export const SHELF_NAME_MAX = 30

/** One copy standing on a shelf, drawn as a spine: `copies` holds just that copy. */
export interface ShelvedBook extends LibraryBook {
  copyId: string
}

export interface ShelfRow {
  id: string
  /** 1 is the top shelf. */
  number: number
  /** "Living room · Tall bookcase · Shelf 2": also the copies' place. */
  label: string
  books: ShelvedBook[]
}

export interface Bookcase {
  id: string
  roomId: string
  name: string
  shelves: ShelfRow[]
}

export interface Room {
  id: string
  name: string
  bookcases: Bookcase[]
}

export interface ShelvesResponse {
  rooms: Room[]
  /** Places typed as text and not yet turned into shelves, with how many copies. */
  places: { name: string; count: number }[]
  /** Copies on no shelf (whether or not they have a typed place). */
  unshelved: number
}

/** A shelf as the shelf picker shows it. */
export interface ShelfChoice {
  id: string
  label: string
  count: number
}

// ─── More like this ──────────────────────────────────────────────────────────────

/** A book like the one you're looking at: in the household (editionId) or only on Open Library (workId). */
export interface RelatedBook {
  editionId: string | null
  workId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  /** e.g. "Also by Ursula K. Le Guin", "Also about dragons and magic". */
  reason: string
  /** Whether the household has a copy. */
  owned: boolean
  /** Your status, for books in the household you've touched. */
  myStatus: ReadingStatus | null
}

export interface RelatedResponse {
  /** From the household's books, best match first. */
  onShelf: RelatedBook[]
  /** From Open Library, leaving out what the household already has. */
  elsewhere: RelatedBook[]
}

// ─── Tags ────────────────────────────────────────────────────────────────────────

export const MAX_TAG_LENGTH = 40
export const MAX_TAGS_PER_BOOK = 12

export interface TagSummary {
  name: string
  /** Books with this tag. */
  count: number
  /** Up to three covers, most recently tagged first. */
  covers: string[]
}

export interface TagsResponse {
  /** Every tag the household uses, A to Z. */
  tags: TagSummary[]
}

/** A book in a collection: on the shelf, or only in someone's reading history. */
export interface TaggedBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  /** Whether the household has a copy. */
  owned: boolean
  /** Your status ("unread" when you have none). */
  myStatus: ReadingStatus
  taggedAt: number
}

export interface TagResponse {
  name: string
  /** Most recently tagged first. */
  books: TaggedBook[]
}

/** "No place recorded", as a library location filter. */
export const NO_LOCATION = '__none__'

// ─── Pick our next read ──────────────────────────────────────────────────────────

export type PickLength = 'any' | 'short' | 'medium' | 'long'

export interface PickedBook {
  editionId: string
  title: string
  authors: string | null
  coverUrl: string | null
  pageCount: number | null
  series: string | null
  seriesNumber: string | null
  /** Where its copies are (lent copies aren't counted). */
  locations: string[]
  inMyUpNext: boolean
}

export interface PickResponse {
  book: PickedBook | null
  /** How many books matched the filters. */
  matches: number
}

// ─── Around the world ────────────────────────────────────────────────────────────

/** Map authors' countries, or where the stories are set. */
export type CountryBasis = 'authors' | 'settings'

export interface CountryBooks {
  /** ISO 3166-1 numeric, e.g. "826". */
  code: string
  name: string
  books: {
    editionId: string
    title: string
    authors: string | null
    coverUrl: string | null
    /** For settings: the places in that country, e.g. "London, Yorkshire". */
    place?: string | null
  }[]
}

/** A book you could read next from a country: on the shelf (unread by you), on your
 *  wishlist, or one of your Discover picks. */
export interface CountryToReadBook {
  editionId: string | null
  /** Open Library work, for Discover picks not yet in Folio. */
  workId: string | null
  title: string
  authors: string | null
  coverUrl: string | null
  source: 'shelf' | 'wishlist' | 'discover'
}

export interface CountryToRead {
  code: string
  name: string
  books: CountryToReadBook[]
}

export interface CountriesResponse {
  basis: CountryBasis
  /** Most books first. A book by authors from two countries counts in both. */
  countries: CountryBooks[]
  /** Books whose authors' countries (or settings) aren't known. */
  unknown: number
  total: number
  /** Only when mapping what you've read: books you could read from each country,
   *  countries you haven't read from yet first. */
  toRead: CountryToRead[]
}

// ─── Literary DNA ────────────────────────────────────────────────────────────────

/** One reader's tastes, from everything they've read. */
export interface ReaderDna {
  memberId: string
  /** Books read (with or without a date). */
  booksRead: number
  /** What the books are about, most common first: share of the books with known subjects (0–1). */
  themes: { name: string; share: number }[]
  /** Short (under 250 pages), medium and long (over 450) books, with the average length. */
  length: { short: number; medium: number; long: number; averagePages: number | null }
  /** Books by when they were first published, oldest bucket first. */
  eras: { label: string; count: number }[]
  /** The middle first-publication year. */
  medianYear: number | null
  /** Books whose subjects say fiction or non-fiction. */
  fiction: { fiction: number; nonfiction: number }
  ratings: { average: number | null; rated: number; /** Share of rated books given 4 or 5 stars. */ generous: number | null }
  authors: { distinct: number; /** Share of books by an author read more than once. */ returning: number | null; favourite: string | null }
  /** Countries the authors come from. */
  countries: number
  /** A few words that sum it up, e.g. "Drawn to long books". */
  traits: string[]
}

export interface DnaComparison {
  memberId: string
  /** How alike your themes are, 0–100. */
  similarity: number
  /** Themes either of you reads a lot of, with each person's share of their books (0–1). */
  themes: { name: string; mine: number; theirs: number }[]
  sharedThemes: string[]
  /** Your top themes they haven't read at all, and theirs you haven't. */
  onlyMine: string[]
  onlyTheirs: string[]
  /** Books you both rated 4 or 5 stars. */
  bothLoved: { editionId: string; title: string; authors: string | null; coverUrl: string | null }[]
}

export interface DnaResponse {
  /** You first, then your housemates. */
  readers: ReaderDna[]
  /** You against each housemate. */
  comparisons: DnaComparison[]
}

// ─── Bulk edit (Library) ─────────────────────────────────────────────────────────

export const MAX_BULK_BOOKS = 200

/** One change to every selected book. Copies you can't change (a housemate's own) are skipped. */
export type BulkAction =
  | { kind: 'place'; location: string | null }
  | { kind: 'shelf'; shelfId: string }
  | { kind: 'addTag'; tag: string }
  | { kind: 'removeTag'; tag: string }
  | { kind: 'owner'; owner: OwnerChoice }
  | { kind: 'markRead' }
  | { kind: 'upNext' }
  | { kind: 'remove' }

export interface BulkEditRequest {
  editionIds: string[]
  action: BulkAction
}

export interface BulkEditResponse {
  /** Books changed. */
  changed: number
  /** Books left as they were, e.g. already read or only a housemate's copy. */
  skipped: number
}
