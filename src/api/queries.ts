import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type {
  AddToLibraryResponse,
  AddPastReadRequest,
  BulkEditRequest,
  BulkEditResponse,
  AuthorResponse,
  CountriesResponse,
  CountryBasis,
  ChallengeId,
  DnaResponse,
  LogSessionRequest,
  LocationsResponse,
  PickLength,
  PickResponse,
  RecommendationsResponse,
  SpecialCopy,
  RecommendedBook,
  BookDetail,
  BorrowRequest,
  SuggestionsResponse,
  EditableEditionFields,
  EditionCandidate,
  LibraryPage,
  LibrarySort,
  LendRequest,
  LoansResponse,
  SeriesResponse,
  ShelvesResponse,
  StatsResponse,
  LookupResponse,
  ManualBookRequest,
  OwnerChoice,
  OwnerFilter,
  ReadingStatus,
  RelatedResponse,
  StatusFilter,
  TagResponse,
  TagsResponse,
  UpNextResponse,
  WishlistResponse,
  WorkDetail,
  WorkSearchResult,
} from '../../shared/api'
import type { ImportRequest, ImportResponse } from '../../shared/importCsv'
import { api } from './client'
import { localDay } from '../lib/format'

export const keys = {
  me: ['me'] as const,
  library: ['library'] as const,
  libraryList: (filters: LibraryFilters) => ['library', 'list', filters] as const,
  book: (editionId: string) => ['book', editionId] as const,
  upNext: ['upNext'] as const,
  wishlist: ['wishlist'] as const,
  search: (by: string, q: string) => ['search', by, q] as const,
  workEditions: (workId: string) => ['workEditions', workId] as const,
  work: (workId: string) => ['work', workId] as const,
  recommendations: ['recommendations'] as const,
  newReleaseCount: ['newReleaseCount'] as const,
  loans: ['loans'] as const,
  series: (editionId: string) => ['series', editionId] as const,
  stats: (year: number | null) => ['stats', year] as const,
  locations: ['locations'] as const,
  countries: (scope: string, basis: CountryBasis) => ['countries', scope, basis] as const,
  tags: ['tags'] as const,
  shelves: ['shelves'] as const,
  tag: (name: string) => ['tags', name.toLowerCase()] as const,
  lenders: ['lenders'] as const,
  suggestions: ['suggestions'] as const,
}

// ─── Library ─────────────────────────────────────────────────────────────────────

export interface LibraryFilters {
  q: string
  owner: OwnerFilter
  status: StatusFilter
  sort: LibrarySort
  /** A place, NO_LOCATION for copies with none, or null for anywhere. */
  location: string | null
  /** Only books with a special copy. */
  special: boolean
  /** Only books with this tag. */
  tag: string | null
}

const PAGE_SIZE = 60

export function useLibrary(filters: LibraryFilters) {
  return useInfiniteQuery({
    queryKey: keys.libraryList(filters),
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ offset: String(pageParam), limit: String(PAGE_SIZE), sort: filters.sort, owner: filters.owner, status: filters.status })
      if (filters.q.trim()) params.set('q', filters.q.trim())
      if (filters.location) params.set('location', filters.location)
      if (filters.special) params.set('special', '1')
      if (filters.tag) params.set('tag', filters.tag)
      return api.get<LibraryPage>(`/library?${params}`)
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset,
    placeholderData: keepPreviousData,
  })
}

export function useBook(editionId: string) {
  return useQuery({ queryKey: keys.book(editionId), queryFn: () => api.get<BookDetail>(`/library/books/${editionId}`) })
}

/** Everything that might show a book after it changes. */
function invalidateBooks(qc: QueryClient, editionId?: string) {
  void qc.invalidateQueries({ queryKey: keys.library })
  void qc.invalidateQueries({ queryKey: keys.upNext })
  void qc.invalidateQueries({ queryKey: keys.wishlist })
  if (editionId) void qc.invalidateQueries({ queryKey: keys.book(editionId) })
  void qc.invalidateQueries({ queryKey: ['series'] })
  // Ratings, statuses and lists shape recommendations and stats.
  void qc.invalidateQueries({ queryKey: keys.recommendations })
  void qc.invalidateQueries({ queryKey: ['stats'] })
  void qc.invalidateQueries({ queryKey: ['dna'] })
  void qc.invalidateQueries({ queryKey: keys.loans })
  void qc.invalidateQueries({ queryKey: keys.shelves })
  void qc.invalidateQueries({ queryKey: ['author'] })
  void qc.invalidateQueries({ queryKey: ['suggestions'] })
  void qc.invalidateQueries({ queryKey: ['tidy'] })
}

export function useSetStatus(editionId: string, myId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (status: ReadingStatus) => api.put<BookDetail>(`/library/books/${editionId}/status`, { status, today: localDay() }),
    // Change the screen immediately; roll back if the server says no.
    onMutate: async (status) => {
      await qc.cancelQueries({ queryKey: keys.book(editionId) })
      const previous = qc.getQueryData<BookDetail>(keys.book(editionId))
      if (previous) {
        const others = previous.readers.filter((r) => r.userId !== myId)
        const mine = previous.readers.find((r) => r.userId === myId)
        qc.setQueryData<BookDetail>(keys.book(editionId), {
          ...previous,
          readers: [...others, { userId: myId, status, startedAt: mine?.startedAt ?? null, finishedAt: mine?.finishedAt ?? null, rating: mine?.rating ?? null, progressPage: status === 'reading' ? (mine?.progressPage ?? null) : null }],
          upNextUserIds: status === 'read' ? previous.upNextUserIds.filter((id) => id !== myId) : previous.upNextUserIds,
        })
      }
      return { previous }
    },
    onError: (_error, _status, context) => {
      if (context?.previous) qc.setQueryData(keys.book(editionId), context.previous)
    },
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
    onSettled: () => invalidateBooks(qc),
  })
}

export function useSetRating(editionId: string, myId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (rating: number | null) => api.put<BookDetail>(`/library/books/${editionId}/rating`, { rating }),
    onMutate: async (rating) => {
      await qc.cancelQueries({ queryKey: keys.book(editionId) })
      const previous = qc.getQueryData<BookDetail>(keys.book(editionId))
      if (previous) {
        const mine = previous.readers.find((r) => r.userId === myId)
        qc.setQueryData<BookDetail>(keys.book(editionId), {
          ...previous,
          readers: [
            ...previous.readers.filter((r) => r.userId !== myId),
            { userId: myId, status: mine?.status ?? 'unread', startedAt: mine?.startedAt ?? null, finishedAt: mine?.finishedAt ?? null, rating, progressPage: mine?.progressPage ?? null },
          ],
        })
      }
      return { previous }
    },
    onError: (_error, _rating, context) => {
      if (context?.previous) qc.setQueryData(keys.book(editionId), context.previous)
    },
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.recommendations })
      void qc.invalidateQueries({ queryKey: ['stats'] })
    },
  })
}

export function useSetProgress(editionId: string, myId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (page: number | null) => api.put<BookDetail>(`/library/books/${editionId}/progress`, { page, today: localDay() }),
    onMutate: async (page) => {
      await qc.cancelQueries({ queryKey: keys.book(editionId) })
      const previous = qc.getQueryData<BookDetail>(keys.book(editionId))
      if (previous) {
        const mine = previous.readers.find((r) => r.userId === myId)
        qc.setQueryData<BookDetail>(keys.book(editionId), {
          ...previous,
          readers: [
            ...previous.readers.filter((r) => r.userId !== myId),
            {
              userId: myId,
              status: mine?.status === 'unread' || !mine ? (page === null ? 'unread' : 'reading') : mine.status,
              startedAt: mine?.startedAt ?? null,
              finishedAt: mine?.finishedAt ?? null,
              rating: mine?.rating ?? null,
              progressPage: page,
            },
          ],
        })
      }
      return { previous }
    },
    onError: (_e, _page, context) => {
      if (context?.previous) qc.setQueryData(keys.book(editionId), context.previous)
    },
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.upNext })
      void qc.invalidateQueries({ queryKey: keys.library })
      // Moving your page records today's reading session.
      void qc.invalidateQueries({ queryKey: ['stats'] })
    },
  })
}

/** The rest of a book's series. Only asked for when the book has one. */
export function useSetReadingDates(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (dates: { startedAt?: number | null; finishedAt?: number | null }) => api.put<BookDetail>(`/library/books/${editionId}/dates`, dates),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: ['stats'] })
    },
  })
}

/** Log a reading session (or correct one: `replaces` moves it to another day). */
export function useLogSession(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: LogSessionRequest & { replaces?: string }) => api.post<BookDetail>(`/library/books/${editionId}/sessions`, input),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

export function useDeleteSession(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sessionId: string) => api.delete<BookDetail>(`/sessions/${sessionId}`),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

/** Books like this one. Asks Open Library (cached), so only once it's wanted. */
export function useRelated(editionId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['related', editionId] as const,
    queryFn: () => api.get<RelatedResponse>(`/library/books/${editionId}/related`),
    enabled,
    staleTime: 60 * 60_000,
  })
}

export function useSeries(editionId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.series(editionId),
    queryFn: () => api.get<SeriesResponse>(`/library/books/${editionId}/series`),
    enabled,
    staleTime: 5 * 60_000,
  })
}

export function useUpdateBook(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<EditableEditionFields>) => api.patch<BookDetail>(`/library/books/${editionId}`, changes),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

export function useAddToLibrary() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { editionId: string; owner: OwnerChoice; allowAnotherCopy?: boolean; location?: string | null }) => api.post<AddToLibraryResponse>('/library', input),
    onSuccess: (result) => {
      qc.setQueryData(keys.book(result.book.edition.id), result.book)
      invalidateBooks(qc)
      void qc.invalidateQueries({ queryKey: keys.locations })
    },
  })
}

export function useRemoveCopy(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (copyId: string) => api.delete<{ ok: true }>(`/library/copies/${copyId}`),
    onSuccess: () => invalidateBooks(qc, editionId),
  })
}

export function useChangeOwner(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, owner }: { copyId: string; owner: OwnerChoice }) => api.patch<BookDetail>(`/library/copies/${copyId}`, { owner }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

// ─── Up Next ─────────────────────────────────────────────────────────────────────

export function useUpNext() {
  return useQuery({ queryKey: keys.upNext, queryFn: () => api.get<UpNextResponse>('/up-next') })
}

export function useToggleUpNext() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ editionId, add }: { editionId: string; add: boolean }) =>
      add ? api.post<UpNextResponse>('/up-next', { editionId }) : api.delete<UpNextResponse>(`/up-next/${editionId}`),
    onSuccess: (data, { editionId }) => {
      qc.setQueryData(keys.upNext, data)
      void qc.invalidateQueries({ queryKey: keys.book(editionId) })
      void qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

export function useReorderUpNext() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (editionIds: string[]) => api.put<UpNextResponse>('/up-next/order', { editionIds }),
    onMutate: async (editionIds) => {
      await qc.cancelQueries({ queryKey: keys.upNext })
      const previous = qc.getQueryData<UpNextResponse>(keys.upNext)
      if (previous) {
        const byId = new Map(previous.mine.map((e) => [e.editionId, e]))
        qc.setQueryData<UpNextResponse>(keys.upNext, {
          ...previous,
          mine: editionIds.map((id, i) => ({ ...byId.get(id)!, position: i + 1 })),
        })
      }
      return { previous }
    },
    onError: (_e, _ids, context) => {
      if (context?.previous) qc.setQueryData(keys.upNext, context.previous)
      void qc.invalidateQueries({ queryKey: keys.upNext })
    },
    onSuccess: (data) => qc.setQueryData(keys.upNext, data),
  })
}

// ─── Wishlist ────────────────────────────────────────────────────────────────────

export function useWishlist() {
  return useQuery({ queryKey: keys.wishlist, queryFn: () => api.get<WishlistResponse>('/wishlist') })
}

export function useAddToWishlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (editionId: string) => api.post<WishlistResponse>('/wishlist', { editionId }),
    onSuccess: (data) => qc.setQueryData(keys.wishlist, data),
  })
}

export function useRemoveFromWishlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (itemId: string) => api.delete<WishlistResponse>(`/wishlist/${itemId}`),
    onSuccess: (data) => qc.setQueryData(keys.wishlist, data),
  })
}

export function useMoveToLibrary() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, owner, allowAnotherCopy, location }: { itemId: string; owner: OwnerChoice; allowAnotherCopy?: boolean; location?: string | null }) =>
      api.post<AddToLibraryResponse>(`/wishlist/${itemId}/move-to-library`, { owner, allowAnotherCopy, location }),
    onSuccess: (result) => {
      qc.setQueryData(keys.book(result.book.edition.id), result.book)
      invalidateBooks(qc)
    },
  })
}

// ─── Discovery ───────────────────────────────────────────────────────────────────

export function lookupIsbn(isbn: string) {
  return api.get<LookupResponse>(`/books/isbn/${encodeURIComponent(isbn)}`)
}

/** A typical edition of a book, for adding it without choosing an edition. */
export function importTypicalEdition(workId: string) {
  return api.post<LookupResponse>(`/books/works/${workId}/typical`)
}

export function importOpenLibraryEdition(olEditionId: string) {
  return api.post<LookupResponse>(`/books/openlibrary/${olEditionId}`)
}

export function createManualBook(input: ManualBookRequest) {
  return api.post<LookupResponse>('/books/manual', input)
}

export type SearchBy = 'any' | 'title' | 'author'

export function useSearch(q: string, by: SearchBy) {
  const query = q.trim()
  return useQuery({
    queryKey: keys.search(by, query.toLowerCase()),
    queryFn: () => api.get<{ results: WorkSearchResult[] }>(`/books/search?${new URLSearchParams({ q: query, by })}`).then((r) => r.results),
    enabled: query.length >= 2,
    staleTime: 10 * 60 * 1000,
    meta: { persist: false },
    placeholderData: keepPreviousData,
  })
}

export function useWorkEditions(workId: string) {
  return useQuery({
    queryKey: keys.workEditions(workId),
    queryFn: () => api.get<{ editions: EditionCandidate[] }>(`/books/works/${workId}/editions`).then((r) => r.editions),
    staleTime: 30 * 60 * 1000,
    meta: { persist: false },
  })
}

/** A book before choosing an edition. Public details, plus whether you have it. */
export function useWork(workId: string) {
  return useQuery({
    queryKey: keys.work(workId),
    queryFn: () => api.get<WorkDetail>(`/books/works/${workId}`),
    staleTime: 5 * 60 * 1000,
  })
}

/** Wishlist a book in any edition, without choosing one. */
export function useWishlistWork() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (workId: string) => api.post<WishlistResponse>('/wishlist/works', { workId }),
    onSuccess: (data, workId) => {
      qc.setQueryData(keys.wishlist, data)
      void qc.invalidateQueries({ queryKey: keys.work(workId) })
      void qc.invalidateQueries({ queryKey: ['author'] })
      void qc.invalidateQueries({ queryKey: ['series'] })
    },
  })
}

/** "I have it" or "I've read it" without choosing an edition: a typical edition is
 *  brought in and added to the shelf, or marked read. Resolves to its edition id. */
export function useWorkWithoutEdition() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ workId, action }: { workId: string; action: 'own' | 'read' }) => {
      const { edition } = await importTypicalEdition(workId)
      if (action === 'own') await api.post<AddToLibraryResponse>('/library', { editionId: edition.id, owner: 'me' })
      else await api.put<BookDetail>(`/library/books/${edition.id}/status`, { status: 'read' })
      return edition.id
    },
    onSuccess: (editionId, { workId }) => {
      invalidateBooks(qc, editionId)
      void qc.invalidateQueries({ queryKey: keys.work(workId) })
    },
  })
}

// ─── Recommendations ─────────────────────────────────────────────────────────────

export function useRecommendations() {
  const qc = useQueryClient()
  return useQuery({
    queryKey: keys.recommendations,
    queryFn: async () => {
      const recs = await api.get<RecommendationsResponse>('/recommendations')
      // Opening Discover shows the new releases, so they're no longer news.
      qc.setQueryData(keys.newReleaseCount, { count: 0 })
      return recs
    },
    staleTime: 5 * 60_000,
    // New picks are being worked out on the server: look again shortly.
    refetchInterval: (query) => (query.state.data?.refreshing ? 4000 : false),
  })
}

/** How many new releases you haven't seen yet: a dot on the Discover button. */
export function useNewReleaseCount() {
  return useQuery({
    queryKey: keys.newReleaseCount,
    queryFn: () => api.get<{ count: number }>('/recommendations/new-count'),
    staleTime: 10 * 60_000,
  })
}

export function useRefreshRecommendations() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<RecommendationsResponse>('/recommendations/refresh'),
    onSuccess: (data) => qc.setQueryData(keys.recommendations, data),
  })
}

function withoutPick(qc: QueryClient, workId: string) {
  const previous = qc.getQueryData<RecommendationsResponse>(keys.recommendations)
  if (previous) qc.setQueryData<RecommendationsResponse>(keys.recommendations, { ...previous, picks: previous.picks.filter((p) => p.workId !== workId) })
  return previous
}

/** "Not for me": never suggested again. */
export function useDismissRecommendation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (workId: string) => api.post(`/recommendations/${workId}/dismiss`),
    onMutate: async (workId) => {
      await qc.cancelQueries({ queryKey: keys.recommendations })
      return { previous: withoutPick(qc, workId) }
    },
    onError: (_e, _id, context) => {
      if (context?.previous) qc.setQueryData(keys.recommendations, context.previous)
    },
  })
}

/** Brings a suggested edition into Folio and puts it on your wishlist. */
export function useWantRecommendation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (pick: RecommendedBook) => {
      if (!pick.openLibraryEditionId) throw new Error('no edition')
      const { edition } = await importOpenLibraryEdition(pick.openLibraryEditionId)
      // Any edition will do: this one just stands for the book.
      return api.post<WishlistResponse>('/wishlist', { editionId: edition.id, anyEdition: true })
    },
    onMutate: async (pick) => {
      await qc.cancelQueries({ queryKey: keys.recommendations })
      return { previous: withoutPick(qc, pick.workId) }
    },
    onError: (_e, _pick, context) => {
      if (context?.previous) qc.setQueryData(keys.recommendations, context.previous)
    },
    onSuccess: (data) => qc.setQueryData(keys.wishlist, data),
  })
}

// ─── Lending ─────────────────────────────────────────────────────────────────────

export function useLoans() {
  return useQuery({ queryKey: keys.loans, queryFn: () => api.get<LoansResponse>('/loans') })
}

export function useLendCopy(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, ...body }: LendRequest & { copyId: string }) => api.post<BookDetail>(`/library/copies/${copyId}/loans`, body),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.library })
      void qc.invalidateQueries({ queryKey: keys.loans })
    },
  })
}

export function useReturnLoan(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (loanId: string) => api.post<BookDetail>(`/loans/${loanId}/return`),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.library })
      void qc.invalidateQueries({ queryKey: keys.loans })
    },
  })
}

// ─── Stats ───────────────────────────────────────────────────────────────────────

/** null = this year. */
export function useStats(year: number | null) {
  return useQuery({
    queryKey: keys.stats(year),
    queryFn: () => {
      const params = new URLSearchParams({ tz: String(new Date().getTimezoneOffset()) })
      if (year !== null) params.set('year', String(year))
      return api.get<StatsResponse>(`/stats?${params}`)
    },
    placeholderData: keepPreviousData,
  })
}

export function useSetChallenge() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { year: number; challenge: ChallengeId; chosen: boolean }) => api.put('/stats/challenges', input),
    onSettled: () => qc.invalidateQueries({ queryKey: ['stats'] }),
  })
}

export function useSetGoal() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { year: number; target: number | null }) => api.put('/stats/goal', input),
    onSettled: () => qc.invalidateQueries({ queryKey: ['stats'] }),
  })
}

// ─── Import ──────────────────────────────────────────────────────────────────────

export function importBatch(request: ImportRequest) {
  return api.post<ImportResponse>('/import', request)
}

/** After an import, everything may have changed. */
export function useRefreshAfterImport() {
  const qc = useQueryClient()
  return () => invalidateBooks(qc)
}

// ─── Where's that book ───────────────────────────────────────────────────────────

export function useLocations() {
  return useQuery({ queryKey: keys.locations, queryFn: () => api.get<LocationsResponse>('/locations') })
}

export function useSetLocation(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, location }: { copyId: string; location: string | null }) => api.put<BookDetail>(`/library/copies/${copyId}/location`, { location }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.library })
      void qc.invalidateQueries({ queryKey: keys.locations })
      void qc.invalidateQueries({ queryKey: keys.shelves })
    },
  })
}

export function useSetSpecial(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, ...body }: { copyId: string } & SpecialCopy) => api.put<BookDetail>(`/library/copies/${copyId}/special`, body),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

// ─── Tags and collections ───────────────────────────────────────────────────────

export function useTags() {
  return useQuery({ queryKey: keys.tags, queryFn: () => api.get<TagsResponse>('/tags') })
}

export function useTag(name: string) {
  return useQuery({ queryKey: keys.tag(name), queryFn: () => api.get<TagResponse>(`/tags/${encodeURIComponent(name)}`) })
}

export function useSetBookTags(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (tags: string[]) => api.put<BookDetail>(`/library/books/${editionId}/tags`, { tags }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      void qc.invalidateQueries({ queryKey: keys.tags })
      void qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

/** Renames (or merges) a tag on every book, or with name null deletes it. */
export function useEditTag(name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (next: string | null) =>
      next === null ? api.delete<void>(`/tags/${encodeURIComponent(name)}`).then(() => null) : api.patch<TagResponse>(`/tags/${encodeURIComponent(name)}`, { name: next }),
    onSuccess: () => {
      // Every book page might show the old name.
      void qc.invalidateQueries({ queryKey: ['book'] })
      void qc.invalidateQueries({ queryKey: keys.tags })
      void qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

// ─── Pick our next read ──────────────────────────────────────────────────────────

export interface PickFilters {
  who: 'me' | 'both'
  length: PickLength
  location: string | null
}

/** A random pick each call, so it isn't a cached query. */
export function pickNextRead(filters: PickFilters, exclude: string[]) {
  const params = new URLSearchParams({ who: filters.who, length: filters.length })
  if (filters.location) params.set('location', filters.location)
  if (exclude.length) params.set('exclude', exclude.slice(-100).join(','))
  return api.get<PickResponse>(`/library/pick?${params}`)
}

// ─── Around the world ────────────────────────────────────────────────────────────

/** scope: 'me', 'member:<id>' or 'shelf'. */
export function useCountries(scope: string, basis: CountryBasis) {
  return useQuery({
    queryKey: keys.countries(scope, basis),
    queryFn: () => api.get<CountriesResponse>(`/countries?scope=${encodeURIComponent(scope)}&by=${basis}`),
    placeholderData: keepPreviousData,
  })
}

export function useDna() {
  return useQuery({ queryKey: ['dna'] as const, queryFn: () => api.get<DnaResponse>('/dna') })
}

// ─── Bookshelves ─────────────────────────────────────────────────────────────────

export function useShelves() {
  return useQuery({ queryKey: keys.shelves, queryFn: () => api.get<ShelvesResponse>('/shelves') })
}

/** After shelves change, places everywhere else change with them. */
function invalidateShelves(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: keys.shelves })
  void qc.invalidateQueries({ queryKey: keys.library })
  void qc.invalidateQueries({ queryKey: keys.locations })
  void qc.invalidateQueries({ queryKey: ['book'] })
}

export type ShelfChange =
  | { kind: 'create-room'; name: string }
  | { kind: 'rename-room'; roomId: string; name: string }
  | { kind: 'delete-room'; roomId: string }
  | { kind: 'create-bookcase'; roomId: string; name: string; shelves: number }
  | { kind: 'update-bookcase'; bookcaseId: string; name?: string; roomId?: string }
  | { kind: 'delete-bookcase'; bookcaseId: string }
  | { kind: 'add-shelf'; bookcaseId: string }
  | { kind: 'delete-shelf'; shelfId: string }
  | { kind: 'convert-place'; place: string; shelfId: string | null }

/** Rooms, bookcases and shelves: one mutation for all their edits. Returns the new id, if any. */
export function useEditShelves() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (change: ShelfChange): Promise<string | null> => {
      switch (change.kind) {
        case 'create-room':
          return (await api.post<{ id: string }>('/shelves/rooms', { name: change.name })).id
        case 'rename-room':
          await api.patch(`/shelves/rooms/${change.roomId}`, { name: change.name })
          return null
        case 'delete-room':
          await api.delete(`/shelves/rooms/${change.roomId}`)
          return null
        case 'create-bookcase':
          return (await api.post<{ id: string }>('/shelves/bookcases', { roomId: change.roomId, name: change.name, shelves: change.shelves })).id
        case 'update-bookcase':
          await api.patch(`/shelves/bookcases/${change.bookcaseId}`, { name: change.name, roomId: change.roomId })
          return null
        case 'delete-bookcase':
          await api.delete(`/shelves/bookcases/${change.bookcaseId}`)
          return null
        case 'add-shelf':
          return (await api.post<{ id: string }>(`/shelves/bookcases/${change.bookcaseId}/shelves`, {})).id
        case 'delete-shelf':
          await api.delete(`/shelves/${change.shelfId}`)
          return null
        case 'convert-place':
          return (await api.post<{ shelfId: string }>('/shelves/convert', { place: change.place, shelfId: change.shelfId })).shelfId
      }
    },
    onSettled: () => invalidateShelves(qc),
  })
}

/**
 * Everything on one shelf, left to right. Shown at once (optimistically): books
 * listed move here from wherever they were, and books left out come off it.
 */
export function useSetShelfBooks(shelfId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (copyIds: string[]) => api.put(`/shelves/${shelfId}/books`, { copyIds }),
    onMutate: async (copyIds) => {
      await qc.cancelQueries({ queryKey: keys.shelves })
      const previous = qc.getQueryData<ShelvesResponse>(keys.shelves)
      if (previous) {
        const shelves = previous.rooms.flatMap((r) => r.bookcases.flatMap((b) => b.shelves))
        const byCopy = new Map(shelves.flatMap((s) => s.books.map((b) => [b.copyId, b] as const)))
        const books = copyIds.map((id) => byCopy.get(id)).filter((b) => b !== undefined)
        const moved = new Set(copyIds)
        qc.setQueryData<ShelvesResponse>(keys.shelves, {
          ...previous,
          rooms: previous.rooms.map((r) => ({
            ...r,
            bookcases: r.bookcases.map((b) => ({
              ...b,
              shelves: b.shelves.map((s) => (s.id === shelfId ? { ...s, books } : { ...s, books: s.books.filter((x) => !moved.has(x.copyId)) })),
            })),
          })),
        })
      }
      return { previous }
    },
    onError: (_e, _ids, context) => {
      if (context?.previous) qc.setQueryData(keys.shelves, context.previous)
    },
    onSettled: () => invalidateShelves(qc),
  })
}

/** One copy to the end of a shelf, or off its shelf (null). */
export function useShelveCopy() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, shelfId }: { copyId: string; shelfId: string | null }) => api.put(`/library/copies/${copyId}/shelf`, { shelfId }),
    onSettled: () => invalidateShelves(qc),
  })
}

/** Scanning a shelf: the household's copy of this book goes on the end. */
export function useAppendToShelf() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ shelfId, editionId }: { shelfId: string; editionId: string }) => api.post<{ copyId: string; label: string }>(`/shelves/${shelfId}/books`, { editionId }),
    onSettled: () => invalidateShelves(qc),
  })
}

// ─── Notes and quotes ────────────────────────────────────────────────────────────

export type NoteChange =
  | { kind: 'add'; note: { kind: 'note' | 'quote'; body: string; page: number | null } }
  | { kind: 'update'; noteId: string; body: string; page: number | null }
  | { kind: 'delete'; noteId: string }

export function useEditNotes(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (change: NoteChange) =>
      change.kind === 'add'
        ? api.post<BookDetail>(`/library/books/${editionId}/notes`, change.note)
        : change.kind === 'update'
          ? api.patch<BookDetail>(`/notes/${change.noteId}`, { body: change.body, page: change.page })
          : api.delete<BookDetail>(`/notes/${change.noteId}`),
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
  })
}

// ─── Bulk edit ───────────────────────────────────────────────────────────────────

export function useBulkEdit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (request: BulkEditRequest) => api.post<BulkEditResponse>('/library/bulk', request),
    onSettled: () => {
      invalidateBooks(qc)
      void qc.invalidateQueries({ queryKey: ['book'] })
      void qc.invalidateQueries({ queryKey: keys.locations })
      void qc.invalidateQueries({ queryKey: keys.tags })
    },
  })
}

// ─── Linking a hand-entered book ─────────────────────────────────────────────────

export function useLinkBook(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (openLibraryWorkId: string) => api.post<BookDetail>(`/library/books/${editionId}/link`, { openLibraryWorkId }),
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
    onSettled: () => {
      invalidateBooks(qc)
      void qc.invalidateQueries({ queryKey: keys.series(editionId) })
      void qc.invalidateQueries({ queryKey: ['related'] })
    },
  })
}

// ─── Re-reads ────────────────────────────────────────────────────────────────────

export type RereadChange =
  | { kind: 'start' }
  | { kind: 'cancel' }
  | { kind: 'add'; read: AddPastReadRequest }
  | { kind: 'delete'; readId: string }

export function useReread(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (change: RereadChange) =>
      change.kind === 'start'
        ? api.post<BookDetail>(`/library/books/${editionId}/reread`, {})
        : change.kind === 'cancel'
          ? api.delete<BookDetail>(`/library/books/${editionId}/reread`)
          : change.kind === 'add'
            ? api.post<BookDetail>(`/library/books/${editionId}/past-reads`, change.read)
            : api.delete<BookDetail>(`/past-reads/${change.readId}`),
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
    onSettled: () => invalidateBooks(qc),
  })
}

// ─── Authors ─────────────────────────────────────────────────────────────────────

export function useAuthor(authorId: string) {
  return useQuery({ queryKey: ['author', authorId], queryFn: () => api.get<AuthorResponse>(`/authors/${authorId}`), staleTime: 60_000 })
}

// ─── Borrowed books ──────────────────────────────────────────────────────────────

export type BorrowChange =
  | { kind: 'borrow'; editionId: string; borrow: BorrowRequest }
  | { kind: 'edit'; editionId: string; borrowingId: string; borrow: BorrowRequest }
  | { kind: 'return'; editionId: string; borrowingId: string }
  | { kind: 'delete'; editionId: string; borrowingId: string }

export function useBorrowing() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (change: BorrowChange) =>
      change.kind === 'borrow'
        ? api.post<BookDetail>(`/library/books/${change.editionId}/borrowings`, change.borrow)
        : change.kind === 'edit'
          ? api.patch<BookDetail>(`/borrowings/${change.borrowingId}`, change.borrow)
          : change.kind === 'return'
            ? api.post<BookDetail>(`/borrowings/${change.borrowingId}/return`)
            : api.delete<BookDetail>(`/borrowings/${change.borrowingId}`),
    onSuccess: (book, change) => qc.setQueryData(keys.book(change.editionId), book),
    onSettled: () => {
      invalidateBooks(qc)
      void qc.invalidateQueries({ queryKey: keys.lenders })
    },
  })
}

/** Libraries and friends the household has borrowed from, most recent first. */
export function useLenders(enabled: boolean) {
  return useQuery({ queryKey: keys.lenders, queryFn: () => api.get<{ lenders: string[] }>('/borrowings/lenders'), enabled, staleTime: 60_000 })
}

// ─── "You'd like this" ───────────────────────────────────────────────────────────

export function useSuggestions() {
  return useQuery({ queryKey: keys.suggestions, queryFn: () => api.get<SuggestionsResponse>('/suggestions') })
}

export function useSuggestBook(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { toUserId: string; message: string | null }) => api.post<BookDetail>(`/library/books/${editionId}/suggestions`, body),
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.suggestions }),
  })
}

export function useDismissSuggestion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ suggestionId }: { suggestionId: string; editionId: string }) => api.delete<void>(`/suggestions/${suggestionId}`),
    onSettled: (_data, _error, { editionId }) => {
      void qc.invalidateQueries({ queryKey: keys.suggestions })
      void qc.invalidateQueries({ queryKey: keys.book(editionId) })
    },
  })
}
