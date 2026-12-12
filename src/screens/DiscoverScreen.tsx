import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { useNewPicks } from '../lib/badges'
import { DUR, EASE, flipSnapshot, flyToTab, popElement, reducedMotion, shakeElement } from '../lib/motion'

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
  // Seeing Discover counts as seeing the new picks: the Wishlist tab's dot clears.
  const { unseen, markSeen } = useNewPicks()
  useEffect(() => {
    if (data && unseen) markSeen()
  }, [data, unseen, markSeen])
  // A dismissed or wanted pick steps out, then the ones below glide up into its place.
  const picksRef = useRef<HTMLUListElement>(null)
  const pendingFlip = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    pendingFlip.current?.()
    pendingFlip.current = null
  }, [data?.picks])
  const beforePickLeaves = () => {
    pendingFlip.current = flipSnapshot(picksRef.current)
  }
  const refreshFailed = (e: unknown, button?: HTMLElement) => {
    toast.show(errorMessage(e), { tone: 'error' })
    shakeElement(button)
  }

  const refreshButton = (
    <IconButton
      label="Refresh picks"
      className="text-accent"
      disabled={refresh.isPending}
      onClick={(ev) => {
        const button = ev.currentTarget
        refresh.mutate(undefined, { onError: (e) => refreshFailed(e, button) })
      }}
    >
      {refresh.isPending ? (
        <span key="busy" className="anim-fade inline-flex">
          <Spinner className="size-5" />
        </span>
      ) : (
        <RefreshIcon />
      )}
    </IconButton>
  )

  return (
    <main className="pb-16">
      <NavBar title="Discover" subtitle={data?.refreshing ? 'Finding new picks…' : data?.generatedAt ? updatedAgo(data.generatedAt) : 'Books picked for you'} right={refreshButton} />

      <FromHousemates />

      {recs.isPending ? (
        <DiscoverSkeleton label="Looking through your shelf for ideas" />
      ) : recs.isError && !data ? (
        <ErrorNotice message={errorMessage(recs.error)} onRetry={() => void recs.refetch()} />
      ) : data ? (
        // Each group rises in turn as the picks arrive.
        <div className="stagger">
          <div style={{ ['--i' as string]: 0 }}>
            <NextInSeries books={data.nextInSeries ?? []} />
          </div>
          <div style={{ ['--i' as string]: 1 }}>
            <NewReleases books={data.newReleases ?? []} />
          </div>
          <div style={{ ['--i' as string]: 2 }}>
            <TogetherSection groups={data.together ?? []} />
          </div>
          <div style={{ ['--i' as string]: 3 }}>
            <HouseholdSection picks={data.fromHousehold} />
          </div>

          <section className="mt-6" style={{ ['--i' as string]: 4 }}>
            <h2 className="font-display px-5 text-[22px]">Picked for you</h2>
            {!data.personalised && data.picks.length > 0 && (
              <p className="anim-fade mx-5 mt-2 rounded-xl bg-accent-tint px-4 py-3 text-[14px]">
                Mark books as read and give them stars, and these picks will follow your taste. For now, here’s what readers love this week.
              </p>
            )}
            {data.picks.length > 0 ? (
              <ul ref={picksRef} className="stagger mt-3 space-y-3 px-5">
                {data.picks.map((pick, i) => (
                  <PickRow key={pick.workId} pick={pick} index={i} onBeforeLeave={beforePickLeaves} />
                ))}
              </ul>
            ) : data.refreshing ? (
              <PickRowsSkeleton rows={3} label="Finding new picks" />
            ) : data.generatedAt === null ? (
              <ErrorNotice message="Couldn’t reach Open Library for ideas just now. Try again in a little while." onRetry={() => refresh.mutate(undefined, { onError: (e) => refreshFailed(e) })} />
            ) : (
              <EmptyState icon={<SparkleIcon />} title="That’s everything for now" message="Rate a few more books, and new picks will appear here." />
            )}
          </section>

          <p className="mt-8 px-8 text-center text-[13px] text-ink-faint" style={{ ['--i' as string]: 5 }}>
            Picks use your ratings, what you’ve read and your wishlist (and, for books you’d both like, your housemate’s), with book details from Open Library.
          </p>
        </div>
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

/** The shape of Discover while it thinks: a row of covers, then a few recommendation cards. */
function DiscoverSkeleton({ label }: { label: string }) {
  return (
    <div className="anim-fade pt-2" role="status" aria-label={label} style={{ animationDelay: '120ms' }}>
      <div className="skeleton mx-5 h-5 w-1/2 rounded" />
      <div className="mt-3 flex gap-4 overflow-hidden px-5 pt-1 pb-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="w-[100px] shrink-0 space-y-1.5">
            <div className="skeleton aspect-[2/3] rounded-[4px_8px_8px_4px]" />
            <div className="skeleton h-3 w-2/3 rounded" />
            <div className="skeleton h-3.5 w-11/12 rounded" />
          </div>
        ))}
      </div>
      <div className="skeleton mx-5 mt-6 h-5 w-2/5 rounded" />
      <PickRowsSkeleton rows={3} />
    </div>
  )
}

/** Cards shaped like PickRow: cover, title, reason and the two buttons. */
function PickRowsSkeleton({ rows, label }: { rows: number; label?: string }) {
  return (
    <div className="anim-fade mt-3 space-y-3 px-5" {...(label ? { role: 'status', 'aria-label': label } : {})}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-3.5 rounded-[20px] bg-surface p-3">
          <div className="skeleton aspect-[2/3] w-[68px] shrink-0 self-start rounded-[4px_8px_8px_4px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
            <div className="skeleton h-4 rounded" style={{ width: `${78 - ((i * 17) % 30)}%` }} />
            <div className="skeleton h-3.5 w-1/2 rounded" />
            <div className="skeleton h-3 w-4/5 rounded" />
            <div className="mt-auto flex gap-1 pt-2">
              <div className="skeleton h-10 flex-1 rounded-[14px]" />
              <div className="skeleton size-10 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function PickRow({ pick, index, onBeforeLeave }: { pick: RecommendedBook; index: number; onBeforeLeave: () => void }) {
  const navigate = useNavigate()
  const toast = useToast()
  const want = useWantRecommendation()
  const dismiss = useDismissRecommendation()
  const workLink = `/add/work/${pick.workId}`
  const rowRef = useRef<HTMLLIElement>(null)
  const coverRef = useRef<HTMLAnchorElement>(null)
  const [leaving, setLeaving] = useState(false)

  /**
   * The row steps out (after `wait`, so a pop can be seen), then the change runs. Both
   * mutations take the pick out of the list straight away, and the rows below glide up.
   */
  const leave = (run: () => void, wait = 0) => {
    if (leaving) return
    setLeaving(true)
    const go = () => {
      onBeforeLeave()
      run()
    }
    if (reducedMotion()) return go()
    setTimeout(() => {
      rowRef.current?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: DUR.short, easing: EASE.exit, fill: 'forwards' })
      setTimeout(go, DUR.short)
    }, wait)
  }
  // Put back (the change failed and the pick returned): visible again.
  const comeBack = () => {
    setLeaving(false)
    rowRef.current?.getAnimations().forEach((a) => a.cancel())
  }

  const addToWishlist = (button: HTMLElement) => {
    // Without a known edition, let them choose one.
    if (!pick.openLibraryEditionId) return navigate(workLink)
    popElement(button)
    flyToTab(coverRef.current?.querySelector('[data-cover]'), 'wishlist')
    leave(
      () =>
        want.mutate(pick, {
          onSuccess: () => toast.show(`Added ${pick.title} to your wishlist`, { action: { label: 'View', onClick: () => navigate('/wishlist') } }),
          onError: (e) => {
            comeBack()
            const known = e instanceof ApiError && (e.code === 'already_owned' || e.code === 'already_on_wishlist')
            toast.show(known ? errorMessage(e) : 'Couldn’t add that one. Try choosing an edition instead.', { tone: 'error' })
          },
        }),
      DUR.base,
    )
  }

  return (
    <li ref={rowRef} data-flip={pick.workId} className="flex gap-3.5 rounded-[20px] bg-surface p-3" style={{ ['--i' as string]: index }}>
      <Link ref={coverRef} to={workLink} className="tap w-[68px] shrink-0 self-start" aria-label={`Choose an edition of ${pick.title}`}>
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
          <Button
            variant="secondary"
            className="min-h-10 flex-1 !px-3 text-[14px]"
            icon={<WishlistIcon className="size-4" />}
            busy={want.isPending}
            disabled={leaving}
            onClick={(e) => addToWishlist(e.currentTarget)}
          >
            Want to read
          </Button>
          <IconButton
            label={`Not for me: ${pick.title}`}
            className="text-ink-faint"
            disabled={leaving}
            onClick={() =>
              leave(() =>
                dismiss.mutate(pick.workId, {
                  onSuccess: () => toast.show('Got it, we won’t suggest that again'),
                  onError: (e) => {
                    comeBack()
                    toast.show(errorMessage(e), { tone: 'error' })
                  },
                }),
              )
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
    <section aria-label="Suggested for you" className="stagger mt-3 space-y-3 px-5">
      {received.map((s, i) => (
        <SuggestionRow key={s.id} card={s} index={i} />
      ))}
    </section>
  )
}

function SuggestionRow({ card, index }: { card: SuggestionCard; index: number }) {
  const { nameOf } = useMe()
  const toast = useToast()
  const dismiss = useDismissSuggestion()
  const upNext = useToggleUpNext()
  const wishlist = useAddToWishlist()
  const from = nameOf(card.fromUserId)
  const busy = dismiss.isPending || upNext.isPending || wishlist.isPending
  // The card is found from the pressed button: to shake it, or to fly its cover.
  const fail = (button: HTMLElement) => (e: unknown) => {
    toast.show(errorMessage(e), { tone: 'error' })
    shakeElement(button.closest('article'))
  }
  // Taking it up (Up Next or the wishlist) answers the suggestion, so it leaves Discover.
  const accept = (done: string, button: HTMLElement) =>
    dismiss.mutate({ suggestionId: card.id, editionId: card.editionId }, { onSuccess: () => toast.show(done), onError: fail(button) })
  // It went somewhere: the button pops and the cover flies to that tab.
  const landed = (button: HTMLElement, tab: 'reading' | 'wishlist', done: string) => {
    popElement(button)
    flyToTab(button.closest('article')?.querySelector('[data-cover]'), tab)
    accept(done, button)
  }
  const action = card.owned
    ? card.inMyUpNext
      ? null
      : {
          label: 'Add to Up Next',
          run: (button: HTMLElement) =>
            upNext.mutate({ editionId: card.editionId, add: true }, { onSuccess: () => landed(button, 'reading', 'Added to Up Next'), onError: fail(button) }),
        }
    : card.onMyWishlist
      ? null
      : {
          label: 'Add to wishlist',
          run: (button: HTMLElement) => wishlist.mutate(card.editionId, { onSuccess: () => landed(button, 'wishlist', 'Added to your wishlist'), onError: fail(button) }),
        }

  return (
    <article style={{ ['--i' as string]: index }} className="rounded-[22px] border border-accent/40 bg-gradient-to-br from-accent-tint to-surface p-4">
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
          <Button size="sm" className="flex-1" disabled={busy} busy={upNext.isPending || wishlist.isPending} onClick={(e) => action.run(e.currentTarget)}>
            {action.label}
          </Button>
        )}
        <Button variant="secondary" size="sm" className={action ? '' : 'flex-1'} disabled={busy} onClick={(e) => accept('Suggestion dismissed', e.currentTarget)}>
          {action ? 'Not for me' : 'Dismiss'}
        </Button>
      </div>
    </article>
  )
}
