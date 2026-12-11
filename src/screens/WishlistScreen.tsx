import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { OwnerChoice, WishlistEntry } from '../../shared/api'
import { useMoveToLibrary, useRecommendations, useRemoveFromWishlist, useWishlist } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { OwnerPicker } from '../components/OwnerPicker'
import { Button, EmptyState, ErrorNotice, PageHeader, PageSpinner, Sheet } from '../components/ui'
import { OwnerDot } from '../components/BookGrid'
import { surname } from '../lib/spine'
import { BagIcon, PlusIcon, WishlistIcon } from '../components/icons'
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
        lamp={false}
        subtitle={mine.length ? (mine.length === 1 ? '1 book to look out for' : `${mine.length} books to look out for`) : undefined}
        actions={
          <>
            {mine.length > 0 && (
              <button type="button" className="tap min-h-11 rounded-full bg-raised px-4 text-[15px] font-medium" onClick={() => setEditing((v) => !v)}>
                {editing ? 'Done' : 'Edit'}
              </button>
            )}
            <button type="button" className="tap flex min-h-11 items-center gap-1.5 rounded-full bg-raised pr-4 pl-3 text-[15px]" onClick={() => navigate('/add?for=wishlist')}>
              <PlusIcon className="size-[18px]" strokeWidth={2} />
              Add
            </button>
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
            <ul className="mt-5 space-y-2.5 px-5">
              {mine.map((entry) => (
                <WishlistRow key={entry.id} entry={entry} editing={editing} onBuy={() => setBuying(entry)} />
              ))}
            </ul>
          )}

          <ForYouStrip />

          {wishlist.data?.others.map(({ member, entries }) => (
            <section key={member.id} aria-labelledby={`wl-${member.id}`} className="mx-5 mt-[30px]">
              <div className="flex items-center gap-2.5">
                <OwnerDot userId={member.id} size="md" />
                <div>
                  <h2 id={`wl-${member.id}`} className="font-display text-[20px] leading-tight">
                    {member.displayName}’s wishlist
                  </h2>
                  <p className="text-[13px] text-ink-muted">{entries.length ? 'Gift ideas, perhaps.' : 'Nothing on it yet.'}</p>
                </div>
              </div>
              {entries.length > 0 && (
                <ul className="mt-3 border-t border-line">
                  {entries.map((entry) => (
                    <li key={entry.id} className="border-b border-line">
                      <Link to={`/book/${entry.edition.id}`} className="tap flex min-h-12 items-center justify-between gap-2.5 py-3 text-[15px]">
                        <span className="min-w-0 truncate">
                          {entry.edition.title}
                          {entry.edition.authors && <span className="text-ink-muted"> · {surname(entry.edition.authors) ?? entry.edition.authors}</span>}
                        </span>
                        <span className={`shrink-0 text-[12px] ${entry.inLibrary ? 'text-good' : 'text-ink-muted'}`}>
                          {entry.inLibrary ? 'On the shelf' : entry.anyEdition ? 'Any edition' : 'This edition'}
                        </span>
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
    <section aria-labelledby="fy-h" className="mt-[30px]">
      <div className="flex items-baseline justify-between px-5">
        <h2 id="fy-h" className="font-display text-[21px]">
          For you
        </h2>
        <Link to="/discover" className="tap -my-3 flex min-h-11 items-center text-[14px] text-accent">
          See all
        </Link>
      </div>
      <p className="mx-5 mt-1 text-[13px] text-ink-muted">Picked from what you’ve read and loved</p>
      <ul className="scroll-x flex gap-3 px-5 pt-3.5 pb-1">
        {picks.map((pick) => (
          <li key={pick.workId} className="w-[118px] shrink-0">
            <Link to={`/add/work/${pick.workId}`} className="tap block">
              <BookCover title={pick.title} authors={pick.authors} coverUrl={pick.coverUrl} />
              <p className="font-display mt-2 line-clamp-2 text-[15px] leading-[1.2]">{pick.title}</p>
              <p className="mt-0.5 line-clamp-2 text-[12px] text-ink-muted italic">{pick.reason}</p>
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
  const [shops, setShops] = useState(false)
  const { edition } = entry
  const details = entry.anyEdition ? 'Any edition' : editionLine(edition)
  return (
    <li className="anim-rise rounded-[20px] bg-surface p-3.5">
      <div className="flex gap-3.5">
        <Link to={`/book/${edition.id}`} className="w-[58px] shrink-0" aria-label={edition.title}>
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link to={`/book/${edition.id}`} className="font-display line-clamp-2 block text-[18px] leading-[1.15]">
            {edition.title}
          </Link>
          <p className="mt-[3px] truncate text-[13px] text-ink-muted">{[edition.authors, details].filter(Boolean).join(' · ')}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {editing ? (
              <Button
                size="sm"
                variant="ghost"
                className="bg-danger-tint !font-normal !text-danger"
                onClick={() => remove.mutate(entry.id, { onSuccess: () => toast.show('Removed from wishlist'), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
              >
                Remove
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={onBuy}>
                  Bought it
                </Button>
                {!entry.inLibrary && (
                  <Button size="sm" variant="secondary" className="!font-normal" aria-expanded={shops} onClick={() => setShops((v) => !v)}>
                    Where to buy
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {shops && !editing && <BuyLinks compact book={{ title: edition.title, authors: edition.authors, isbn13: entry.anyEdition ? null : edition.isbn13 }} />}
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
    <Sheet open onClose={onClose} title="Bought it">
      <div className="space-y-4 pt-1 pb-3">
        <div className="flex items-center gap-3.5">
          <div className="w-14 shrink-0">
            <BookCover title={entry.edition.title} authors={entry.edition.authors} coverUrl={entry.edition.coverUrl} />
          </div>
          <p className="text-[14px] leading-[1.45] text-ink-soft">
            <em className="font-display text-ink">{entry.edition.title}</em> will join your library as unread and leave your wishlist.
          </p>
        </div>
        {entry.anyEdition && (
          <div className="rounded-2xl bg-raised px-4 py-3 text-[15px]">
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
            <p className="rounded-2xl bg-raised px-4 py-3 text-[15px]">Someone in your household already owns this book. Add a second copy?</p>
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
