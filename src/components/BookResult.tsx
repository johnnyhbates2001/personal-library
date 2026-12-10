import { useState } from 'react'
import type { LookupResponse, OwnerChoice } from '../../shared/api'
import { useAddToLibrary, useAddToWishlist, useMoveToLibrary, useSetStatus } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from './BookCover'
import { OwnerPicker } from './OwnerPicker'
import { Button } from './ui'
import { BagIcon, LibraryIcon, WishlistIcon } from './icons'
import { editionLine } from '../lib/format'

export type ResultOutcome = { kind: 'library' | 'wishlist' | 'view'; editionId: string; title: string }

/**
 * What we found for a scan, search pick or manual entry, with the right next step:
 * add it, add it to the wishlist, or (for duplicates) say where it already is.
 */
export function BookResult({
  result,
  onDone,
  prefer = 'library',
  location = null,
}: {
  result: LookupResponse
  onDone: (outcome: ResultOutcome) => void
  prefer?: 'library' | 'wishlist'
  /** Where new copies go (shelf mode in the scanner). */
  location?: string | null
}) {
  const { me, others, nameOf } = useMe()
  const { edition, presence } = result
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const [error, setError] = useState<string | null>(null)
  const addToLibrary = useAddToLibrary()
  const addToWishlist = useAddToWishlist()
  const moveToLibrary = useMoveToLibrary()
  const markRead = useSetStatus(edition.id, me.id)
  const busy = addToLibrary.isPending || addToWishlist.isPending || moveToLibrary.isPending || markRead.isPending

  const fail = (e: unknown) => setError(errorMessage(e))
  const done = (kind: ResultOutcome['kind']) => onDone({ kind, editionId: edition.id, title: edition.title })

  const owned = presence.copies.length > 0
  const iOwnIt = presence.copies.some((c) => c.ownerUserId === me.id || c.ownerUserId === null)
  const othersWishing = presence.wishlistUserIds.filter((id) => id !== me.id)
  const details = editionLine(edition)

  return (
    <div className="pb-2">
      <div className="flex gap-4">
        <div className="w-[88px] shrink-0">
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} eager />
        </div>
        <div className="min-w-0 flex-1 py-1">
          <h3 className="font-display text-[21px] leading-tight font-medium">{edition.title}</h3>
          {edition.authors && <p className="mt-1 text-[15px] font-medium text-ink-muted">{edition.authors}</p>}
          {details && <p className="mt-1.5 text-[13px] text-ink-faint">{details}</p>}
          {edition.isbn13 && <p className="mt-0.5 font-mono text-[12px] text-ink-faint">ISBN {edition.isbn13}</p>}
        </div>
      </div>

      {othersWishing.length > 0 && !owned && (
        <p className="mt-4 rounded-xl bg-accent-tint px-4 py-3 text-[14px]">
          This is on {othersWishing.map(nameOf).join(' and ')}’s wishlist{presence.myWishlistItemId ? ' too' : ''}.
        </p>
      )}

      <div className="mt-5 space-y-2.5">
        {owned ? (
          <>
            <p className="rounded-xl bg-sunken px-4 py-3 text-[15px]">
              {iOwnIt
                ? presence.copies.some((c) => c.ownerUserId === null)
                  ? 'This is already on your shared shelf.'
                  : 'You already own this book.'
                : `${presence.copies.map((c) => nameOf(c.ownerUserId)).join(' and ')} already ${presence.copies.length > 1 ? 'have' : 'has'} this book.`}
            </p>
            <Button size="lg" className="w-full" icon={<LibraryIcon />} onClick={() => done('view')}>
              View book
            </Button>
            {!iOwnIt && (
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                busy={addToLibrary.isPending}
                onClick={() =>
                  addToLibrary.mutate({ editionId: edition.id, owner: 'me', allowAnotherCopy: true, location }, { onSuccess: () => done('library'), onError: fail })
                }
              >
                I have my own copy
              </Button>
            )}
          </>
        ) : presence.myWishlistItemId ? (
          <>
            <p className="rounded-xl bg-sunken px-4 py-3 text-[15px]">This is on your wishlist. Did you buy it?</p>
            <OwnerPicker value={owner} onChange={setOwner} />
            <Button
              size="lg"
              className="w-full"
              icon={<BagIcon />}
              busy={moveToLibrary.isPending}
              onClick={() => moveToLibrary.mutate({ itemId: presence.myWishlistItemId!, owner, location }, { onSuccess: () => done('library'), onError: fail })}
            >
              Move to library
            </Button>
          </>
        ) : (
          <>
            {others.length > 0 && prefer === 'library' && <OwnerPicker value={owner} onChange={setOwner} />}
            {(() => {
              const library = (
                <Button
                  key="library"
                  size="lg"
                  variant={prefer === 'library' ? 'primary' : 'secondary'}
                  className="w-full"
                  icon={<LibraryIcon />}
                  disabled={busy}
                  busy={addToLibrary.isPending}
                  onClick={() =>
                    addToLibrary.mutate(
                      { editionId: edition.id, owner, location },
                      {
                        onSuccess: () => done('library'),
                        onError: (e) => (e instanceof ApiError && e.code === 'already_owned' ? setError('Someone just added this book.') : fail(e)),
                      },
                    )
                  }
                >
                  Add to library
                </Button>
              )
              const wishlist = (
                <Button
                  key="wishlist"
                  size="lg"
                  variant={prefer === 'wishlist' ? 'primary' : 'secondary'}
                  className="w-full"
                  icon={<WishlistIcon />}
                  disabled={busy}
                  busy={addToWishlist.isPending}
                  onClick={() => addToWishlist.mutate(edition.id, { onSuccess: () => done('wishlist'), onError: fail })}
                >
                  Add to wishlist
                </Button>
              )
              return prefer === 'library' ? [library, wishlist] : [wishlist, library]
            })()}
            {/* Borrowed or from the library: it goes in your reading history, not on the shelf. */}
            <Button variant="ghost" className="w-full" disabled={busy} busy={markRead.isPending} onClick={() => markRead.mutate('read', { onSuccess: () => done('view'), onError: fail })}>
              I’ve read it, but don’t own it
            </Button>
          </>
        )}
        {error && (
          <p className="pt-1 text-center text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
