import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { OwnerChoice, WishlistEntry } from '../../shared/api'
import { useMoveToLibrary, useRecommendations, useRemoveFromWishlist, useWishlist } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { OwnerPicker } from '../components/OwnerPicker'
import { Button, EmptyState, ErrorNotice, IconButton, PageHeader, PageSpinner, Sheet } from '../components/ui'
import { BagIcon, CheckIcon, ChevronRightIcon, PlusIcon, SparkleIcon, WishlistIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { editionLine } from '../lib/format'
import { BuyLinks } from '../components/BuyLinks'

export function WishlistScreen() {
  const wishlist = useWishlist()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [buying, setBuying] = useState<WishlistEntry | null>(null)
  const mine = wishlist.data?.mine ?? []

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Wishlist"
        subtitle={mine.length ? (mine.length === 1 ? 'One book to look out for' : `${mine.length} books to look out for`) : undefined}
        actions={
          <>
            {mine.length > 0 && (
              <button type="button" className="min-h-11 px-3 text-[17px] font-semibold text-accent" onClick={() => setEditing((v) => !v)}>
                {editing ? 'Done' : 'Edit'}
              </button>
            )}
            <IconButton label="Add to wishlist" className="text-accent" onClick={() => navigate('/add?for=wishlist')}>
              <PlusIcon />
            </IconButton>
          </>
        }
      />
      {wishlist.isPending ? (
        <PageSpinner />
      ) : wishlist.isError && !wishlist.data ? (
        <ErrorNotice message={errorMessage(wishlist.error)} onRetry={() => void wishlist.refetch()} />
      ) : (
        <>
          {mine.length === 0 ? (
            <EmptyState
              icon={<WishlistIcon />}
              title="Found something interesting?"
              message="Save it here for later."
              action={<Button onClick={() => navigate('/add?for=wishlist')}>Find a book</Button>}
            />
          ) : (
            <ul className="space-y-3 px-5">
              {mine.map((entry) => (
                <WishlistRow key={entry.id} entry={entry} editing={editing} onBuy={() => setBuying(entry)} />
              ))}
            </ul>
          )}

          <ForYouStrip />

          {wishlist.data?.others.map(({ member, entries }) => (
            <section key={member.id} className="mt-10">
              <h2 className="font-display px-5 text-[22px] font-medium">{member.displayName}’s wishlist</h2>
              <p className="px-5 text-[14px] text-ink-muted">{entries.length ? 'Gift ideas, perhaps.' : 'Nothing on it yet.'}</p>
              {entries.length > 0 && (
                <ul className="scroll-x mt-3 flex gap-4 px-5 pb-2">
                  {entries.map((entry) => (
                    <li key={entry.id} className="w-[92px] shrink-0">
                      <Link to={`/book/${entry.edition.id}`} className="tap block">
                        <div className="relative">
                          <BookCover title={entry.edition.title} authors={entry.edition.authors} coverUrl={entry.edition.coverUrl} />
                          {entry.inLibrary && (
                            <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent" title="Already on your shelf">
                              <CheckIcon className="size-3.5" strokeWidth={2.6} />
                            </span>
                          )}
                        </div>
                        <p className="font-display mt-1.5 line-clamp-2 text-[14px] leading-tight">{entry.edition.title}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
      {buying && <BuySheet entry={buying} onClose={() => setBuying(null)} />}
    </main>
  )
}

/** A taste of Discover: the top few picks, with a way through to all of them. */
function ForYouStrip() {
  const recs = useRecommendations()
  const picks = recs.data?.picks.slice(0, 8) ?? []
  if (!picks.length) return null
  return (
    <section className="mt-10">
      <div className="flex items-end justify-between px-5">
        <div>
          <h2 className="font-display flex items-center gap-2 text-[22px] font-medium">
            For you <SparkleIcon className="size-5 text-accent" />
          </h2>
          <p className="text-[14px] text-ink-muted">Picked from what you’ve read and loved.</p>
        </div>
        <Link to="/discover" className="tap -mr-2 flex min-h-11 items-center gap-0.5 px-2 text-[15px] font-semibold text-accent">
          See all <ChevronRightIcon className="size-4" />
        </Link>
      </div>
      <ul className="scroll-x mt-3 flex gap-4 px-5 pb-2">
        {picks.map((pick) => (
          <li key={pick.workId} className="w-[92px] shrink-0">
            <Link to={`/add/work/${pick.workId}`} className="tap block">
              <BookCover title={pick.title} authors={pick.authors} coverUrl={pick.coverUrl} />
              <p className="font-display mt-1.5 line-clamp-2 text-[14px] leading-tight">{pick.title}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function WishlistRow({ entry, editing, onBuy }: { entry: WishlistEntry; editing: boolean; onBuy: () => void }) {
  const remove = useRemoveFromWishlist()
  const toast = useToast()
  const { edition } = entry
  const details = entry.anyEdition ? 'Any edition' : editionLine(edition)
  return (
    <li className="anim-fade rounded-2xl bg-surface p-3 shadow-card">
      <div className="flex items-center gap-3.5">
        <Link to={`/book/${edition.id}`} className="flex min-w-0 flex-1 items-center gap-3.5">
          <div className="w-[56px] shrink-0">
            <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display line-clamp-2 text-[17px] leading-tight font-medium">{edition.title}</p>
            {edition.authors && <p className="truncate text-[14px] text-ink-muted">{edition.authors}</p>}
            {details && <p className="mt-0.5 truncate text-[12.5px] text-ink-faint">{details}</p>}
          </div>
        </Link>
      {editing ? (
        <button
          type="button"
          className="tap min-h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold text-danger"
          onClick={() => remove.mutate(entry.id, { onSuccess: () => toast.show('Removed from wishlist'), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
        >
          Remove
        </button>
      ) : (
        <button type="button" onClick={onBuy} className="tap flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-accent-tint px-3.5 text-[14px] font-semibold text-accent">
          <BagIcon className="size-4.5" />
          Bought it
        </button>
      )}
      </div>
      {!editing && !entry.inLibrary && (
        <div className="mt-2.5 border-t border-line pt-2.5">
          <BuyLinks compact book={{ title: edition.title, authors: edition.authors, isbn13: entry.anyEdition ? null : edition.isbn13 }} />
        </div>
      )}
    </li>
  )
}

function BuySheet({ entry, onClose }: { entry: WishlistEntry; onClose: () => void }) {
  const move = useMoveToLibrary()
  const toast = useToast()
  const navigate = useNavigate()
  const { others } = useMe()
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const [duplicate, setDuplicate] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buy = (allowAnotherCopy = false) =>
    move.mutate(
      { itemId: entry.id, owner, allowAnotherCopy },
      {
        onSuccess: (result) => {
          onClose()
          toast.show(`${entry.edition.title} is in your library`, { action: { label: 'View', onClick: () => navigate(`/book/${result.book.edition.id}`) } })
        },
        onError: (e) => {
          if (e instanceof ApiError && e.code === 'already_owned' && !allowAnotherCopy) setDuplicate(true)
          else setError(errorMessage(e))
        },
      },
    )

  return (
    <Sheet open onClose={onClose} title="Add to your library">
      <div className="space-y-4 pt-1 pb-3">
        <p className="text-[15px] text-ink-muted">
          <span className="font-display font-medium text-ink">{entry.edition.title}</span> will join your library as unread and leave your wishlist.
        </p>
        {entry.anyEdition && (
          <div className="rounded-xl bg-sunken px-4 py-3 text-[15px]">
            <p>Which edition did you get?</p>
            <div className="mt-2 flex flex-wrap gap-x-4">
              <Link to="/scan" onClick={onClose} className="min-h-11 content-center font-semibold text-accent">
                Scan its barcode
              </Link>
              {entry.edition.openLibraryWorkId && (
                <Link to={`/add/work/${entry.edition.openLibraryWorkId}`} onClick={onClose} className="min-h-11 content-center font-semibold text-accent">
                  Choose from the list
                </Link>
              )}
            </div>
            <p className="mt-1 text-[13px] text-ink-muted">It leaves your wishlist when you add it. Or just add the edition shown:</p>
          </div>
        )}
        {others.length > 0 && <OwnerPicker value={owner} onChange={setOwner} />}
        {duplicate ? (
          <>
            <p className="rounded-xl bg-sunken px-4 py-3 text-[15px]">Someone in your household already owns this book. Add a second copy?</p>
            <Button size="lg" className="w-full" busy={move.isPending} onClick={() => buy(true)}>
              Yes, add another copy
            </Button>
          </>
        ) : (
          <Button size="lg" className="w-full" icon={<BagIcon />} busy={move.isPending} onClick={() => buy()}>
            Add to library
          </Button>
        )}
        {error && (
          <p className="text-center text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}
