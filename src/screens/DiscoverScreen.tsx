import { Link, useNavigate } from 'react-router-dom'
import type { HouseholdPick, NewReleaseBook, RecommendationsResponse, RecommendedBook, SeriesBook, SuggestionCard } from '../../shared/api'
import { useAddToWishlist, useDismissRecommendation, useDismissSuggestion, useRecommendations, useRefreshRecommendations, useSuggestions, useToggleUpNext, useWantRecommendation } from '../api/queries'
import { OwnerDot } from '../components/BookGrid'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Button, EmptyState, ErrorNotice, IconButton, NavBar, Spinner } from '../components/ui'
import { CloseIcon, RefreshIcon, SparkleIcon, StarIcon, WishlistIcon } from '../components/icons'
import { useToast } from '../components/Toast'

function updatedAgo(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 2) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Updated ${hours} hour${hours === 1 ? '' : 's'} ago`
  return 'Updated yesterday'
}

export function DiscoverScreen() {
  const recs = useRecommendations()
  const refresh = useRefreshRecommendations()
  const toast = useToast()
  const data = recs.data

  const refreshButton = (
    <IconButton
      label="Refresh picks"
      className="text-accent"
      disabled={refresh.isPending}
      onClick={() => refresh.mutate(undefined, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
    >
      {refresh.isPending ? <Spinner className="size-5" /> : <RefreshIcon />}
    </IconButton>
  )

  return (
    <main className="pb-16">
      <NavBar right={refreshButton} />
      <header className="px-5 pb-2">
        <h1 className="page-title">Discover</h1>
        <p className="mt-1 text-[15px] text-ink-muted">
          {data?.refreshing ? 'Finding new picks…' : data?.generatedAt ? updatedAgo(data.generatedAt) : 'Books picked for you'}
        </p>
      </header>

      <FromHousemates />

      {recs.isPending ? (
        <div className="flex flex-col items-center gap-3 py-20 text-ink-muted">
          <Spinner />
          <p className="text-[15px]">Looking through your shelf for ideas…</p>
        </div>
      ) : recs.isError && !data ? (
        <ErrorNotice message={errorMessage(recs.error)} onRetry={() => void recs.refetch()} />
      ) : data ? (
        <>
          <NextInSeries books={data.nextInSeries ?? []} />
          <NewReleases books={data.newReleases ?? []} />
          <TogetherSection groups={data.together ?? []} />
          <HouseholdSection picks={data.fromHousehold} />

          <section className="mt-6">
            <h2 className="font-display px-5 text-[22px]">Picked for you</h2>
            {!data.personalised && data.picks.length > 0 && (
              <p className="mx-5 mt-2 rounded-xl bg-accent-tint px-4 py-3 text-[14px]">
                Mark books as read and give them stars, and these picks will follow your taste. For now, here’s what readers love this week.
              </p>
            )}
            {data.picks.length > 0 ? (
              <ul className="mt-3 space-y-3 px-5">
                {data.picks.map((pick) => (
                  <PickRow key={pick.workId} pick={pick} />
                ))}
              </ul>
            ) : data.refreshing ? (
              <div className="flex justify-center py-12 text-ink-muted">
                <Spinner />
              </div>
            ) : data.generatedAt === null ? (
              <ErrorNotice
                message="Couldn’t reach Open Library for ideas just now. Try again in a little while."
                onRetry={() => refresh.mutate(undefined, { onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
              />
            ) : (
              <EmptyState icon={<SparkleIcon />} title="That’s everything for now" message="Rate a few more books, and new picks will appear here." />
            )}
          </section>

          <p className="mt-8 px-8 text-center text-[13px] text-ink-faint">Picks use your ratings, what you’ve read and your wishlist (and, for books you’d both like, your housemate’s), with book details from Open Library.</p>
        </>
      ) : null}
    </main>
  )
}

/** Recent books by authors you like and in series you read, newest first; ones you haven't seen are marked. */
function NewReleases({ books }: { books: NewReleaseBook[] }) {
  if (!books.length) return null
  return (
    <section className="mt-4">
      <h2 className="font-display px-5 text-[22px]">{books.some((b) => b.reason.startsWith('New in ')) ? 'New from authors and series you like' : 'New from authors you like'}</h2>
      <ul className="scroll-x mt-3 flex gap-4 px-5 pt-1 pb-2">
        {books.map((b) => (
          <li key={b.workId} className="w-[100px] shrink-0">
            <Link to={`/add/work/${b.workId}`} className="tap block" aria-label={`${b.title}, ${b.reason}, ${b.year}${b.isNew ? '. New since you last looked' : ''}`}>
              <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
              <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-accent tabular-nums">
                {b.year}
                {b.isNew && <span className="rounded-full bg-brass px-1.5 py-px text-[10px] font-bold tracking-wide text-white uppercase">New</span>}
              </p>
              <p className="font-display line-clamp-2 text-[14px] leading-tight">{b.title}</p>
              <p className="mt-0.5 line-clamp-2 text-[12px] leading-tight text-ink-muted">{b.reason.startsWith('New in ') ? b.reason.slice(7) : b.authors}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NextInSeries({ books }: { books: SeriesBook[] }) {
  if (!books.length) return null
  return (
    <section className="mt-4">
      <h2 className="font-display px-5 text-[22px]">Next in your series</h2>
      <ul className="scroll-x mt-3 flex gap-4 px-5 pt-1 pb-2">
        {books.map((b) => {
          const to = b.editionId ? `/book/${b.editionId}` : b.workId ? `/add/work/${b.workId}` : `/add?q=${encodeURIComponent(b.title)}`
          const where = b.owned ? 'On your shelf' : b.onMyWishlist ? 'On your wishlist' : b.editionId ? 'In your household' : null
          return (
            <li key={b.editionId ?? b.workId ?? b.title} className="w-[100px] shrink-0">
              <Link to={to} className="tap block" aria-label={`${b.title}, book ${b.position} of ${b.series}${where ? `. ${where}` : ''}`}>
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                <p className="mt-1.5 text-[12px] font-semibold text-accent">Book {b.position}</p>
                <p className="font-display line-clamp-2 text-[14px] leading-tight">{b.title}</p>
                <p className="mt-0.5 truncate text-[12px] text-ink-muted">{where ?? b.series}</p>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Books you and a housemate would both like: from the shelf first, then new ones. */
function TogetherSection({ groups }: { groups: RecommendationsResponse['together'] }) {
  const { nameOf } = useMe()
  return (
    <>
      {groups.map(({ memberId, books }) => (
        <section key={memberId} className="mt-4">
          <h2 className="font-display px-5 text-[22px]">For you and {nameOf(memberId)}</h2>
          <p className="px-5 text-[14px] text-ink-muted">Books you’d both enjoy, from what you’ve each read and rated.</p>
          <ul className="scroll-x mt-3 flex gap-4 px-5 pt-1 pb-2">
            {books.map((b) => (
              <li key={b.editionId ?? b.workId} className="w-[132px] shrink-0">
                <Link to={b.editionId ? `/book/${b.editionId}` : `/add/work/${b.workId}`} className="tap block">
                  <div className="w-[100px]">
                    <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                  </div>
                  {b.editionId && <p className="mt-1.5 text-[12px] font-semibold text-accent">On your shelf</p>}
                  <p className={`font-display line-clamp-2 text-[14px] leading-tight ${b.editionId ? '' : 'mt-1.5'}`}>{b.title}</p>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink-muted">{b.reason}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function HouseholdSection({ picks }: { picks: HouseholdPick[] }) {
  const { nameOf } = useMe()
  if (!picks.length) return null
  // One row per housemate (there's normally just the one).
  const byMember = new Map<string, HouseholdPick[]>()
  for (const p of picks) byMember.set(p.memberId, [...(byMember.get(p.memberId) ?? []), p])
  return (
    <>
      {[...byMember].map(([memberId, books]) => (
        <section key={memberId} className="mt-4">
          <h2 className="font-display px-5 text-[22px]">{nameOf(memberId)} loved these</h2>
          <p className="px-5 text-[14px] text-ink-muted">Already on your shelf, and you haven’t read them yet.</p>
          <ul className="scroll-x mt-3 flex gap-4 px-5 pt-1 pb-2">
            {books.map((b) => (
              <li key={b.editionId} className="w-[100px] shrink-0">
                <Link to={`/book/${b.editionId}`} className="tap block">
                  <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                  <p className="font-display mt-1.5 line-clamp-2 text-[14px] leading-tight">{b.title}</p>
                  <span className="mt-0.5 flex text-brass" role="img" aria-label={`${nameOf(memberId)} gave it ${b.rating} stars`}>
                    {Array.from({ length: b.rating }, (_, i) => (
                      <StarIcon key={i} filled className="size-3" />
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function PickRow({ pick }: { pick: RecommendedBook }) {
  const navigate = useNavigate()
  const toast = useToast()
  const want = useWantRecommendation()
  const dismiss = useDismissRecommendation()
  const workLink = `/add/work/${pick.workId}`

  const addToWishlist = () => {
    // Without a known edition, let them choose one.
    if (!pick.openLibraryEditionId) return navigate(workLink)
    want.mutate(pick, {
      onSuccess: () => toast.show(`Added ${pick.title} to your wishlist`, { action: { label: 'View', onClick: () => navigate('/wishlist') } }),
      onError: (e) => {
        const known = e instanceof ApiError && (e.code === 'already_owned' || e.code === 'already_on_wishlist')
        toast.show(known ? errorMessage(e) : 'Couldn’t add that one. Try choosing an edition instead.', { tone: 'error' })
      },
    })
  }

  return (
    <li className="anim-fade flex gap-3.5 rounded-[20px] bg-surface p-3">
      <Link to={workLink} className="tap w-[68px] shrink-0 self-start" aria-label={`Choose an edition of ${pick.title}`}>
        <BookCover title={pick.title} authors={pick.authors} coverUrl={pick.coverUrl} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link to={workLink} className="min-w-0">
          <p className="font-display line-clamp-2 text-[17px] leading-tight">{pick.title}</p>
          <p className="mt-0.5 truncate text-[14px] text-ink-muted">
            {[pick.authors, pick.year].filter(Boolean).join(' · ')}
          </p>
        </Link>
        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-snug text-accent">
          <SparkleIcon className="mt-px size-3.5 shrink-0" />
          <span>{pick.reason}</span>
        </p>
        {pick.badge && (
          <span className="mt-1.5 self-start rounded-full bg-brass/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-brass uppercase">
            {pick.badge === 'bestseller' ? 'Bestseller' : 'Trending'}
          </span>
        )}
        <div className="mt-auto flex items-center gap-1 pt-2">
          <Button variant="secondary" className="min-h-10 flex-1 !px-3 text-[14px]" icon={<WishlistIcon className="size-4" />} busy={want.isPending} onClick={addToWishlist}>
            Want to read
          </Button>
          <IconButton
            label={`Not for me: ${pick.title}`}
            className="text-ink-faint"
            onClick={() =>
              dismiss.mutate(pick.workId, {
                onSuccess: () => toast.show('Got it, we won’t suggest that again'),
                onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
              })
            }
          >
            <CloseIcon className="size-5" />
          </IconButton>
        </div>
      </div>
    </li>
  )
}

export default DiscoverScreen

/** "You'd like this": books a housemate suggested, with their message. */
function FromHousemates() {
  const suggestions = useSuggestions()
  const received = suggestions.data?.received ?? []
  if (!received.length) return null
  return (
    <section aria-label="Suggested for you" className="mt-3 space-y-3 px-5">
      {received.map((s) => (
        <SuggestionRow key={s.id} card={s} />
      ))}
    </section>
  )
}

function SuggestionRow({ card }: { card: SuggestionCard }) {
  const { nameOf } = useMe()
  const toast = useToast()
  const dismiss = useDismissSuggestion()
  const upNext = useToggleUpNext()
  const wishlist = useAddToWishlist()
  const from = nameOf(card.fromUserId)
  const busy = dismiss.isPending || upNext.isPending || wishlist.isPending
  const fail = (e: unknown) => toast.show(errorMessage(e), { tone: 'error' })
  // Taking it up (Up Next or the wishlist) answers the suggestion, so it leaves Discover.
  const accept = (done: string) => dismiss.mutate({ suggestionId: card.id, editionId: card.editionId }, { onSuccess: () => toast.show(done), onError: fail })
  const action = card.owned
    ? card.inMyUpNext
      ? null
      : { label: 'Add to Up Next', run: () => upNext.mutate({ editionId: card.editionId, add: true }, { onSuccess: () => accept('Added to Up Next'), onError: fail }) }
    : card.onMyWishlist
      ? null
      : { label: 'Add to wishlist', run: () => wishlist.mutate(card.editionId, { onSuccess: () => accept('Added to your wishlist'), onError: fail }) }

  return (
    <article className="anim-rise rounded-[22px] border border-accent/40 bg-gradient-to-br from-accent-tint to-surface p-4">
      <div className="flex items-center gap-2">
        <OwnerDot userId={card.fromUserId} size="sm" />
        <p className="eyebrow">From {from}</p>
      </div>
      <Link to={`/book/${card.editionId}`} className="tap mt-3 flex gap-3.5">
        <span className="w-[64px] shrink-0">
          <BookCover title={card.title} authors={card.authors} coverUrl={card.coverUrl} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-display block text-[19px] leading-tight">{card.title}</span>
          {card.authors && <span className="mt-0.5 block text-[13px] text-ink-muted">{card.authors}</span>}
          <span className={`font-display mt-2 block text-[16px] leading-snug ${card.message ? 'italic' : 'text-ink-soft'}`}>
            {card.message ? `“${card.message}”` : `${from} thinks you’d like this.`}
          </span>
        </span>
      </Link>
      <div className="mt-3.5 flex gap-2">
        {action && (
          <Button size="sm" className="flex-1" disabled={busy} busy={upNext.isPending || wishlist.isPending} onClick={action.run}>
            {action.label}
          </Button>
        )}
        <Button variant="secondary" size="sm" className={action ? '' : 'flex-1'} disabled={busy} onClick={() => accept('Suggestion dismissed')}>
          {action ? 'Not for me' : 'Dismiss'}
        </Button>
      </div>
    </article>
  )
}
