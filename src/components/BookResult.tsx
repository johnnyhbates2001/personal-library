import { useRef, useState, type MouseEvent } from 'react'
import type { LookupResponse, OwnerChoice } from '../../shared/api'
import { useAddToLibrary, useAddToWishlist, useBorrowing, useLenders, useMoveToLibrary, useSetStatus } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from './BookCover'
import { OwnerPicker } from './OwnerPicker'
import { Button, TextField } from './ui'
import { editionLine, formatIsbn, localDay } from '../lib/format'
import { flyToTab, popElement, shakeElement } from '../lib/motion'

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
  onScanAnother,
}: {
  result: LookupResponse
  onDone: (outcome: ResultOutcome) => void
  prefer?: 'library' | 'wishlist'
  /** Where new copies go (shelf mode in the scanner). */
  location?: string | null
  /** In the scanner: put this one back and keep scanning. */
  onScanAnother?: () => void
}) {
  const { me, others, nameOf } = useMe()
  const { edition, presence } = result
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const [error, setError] = useState<string | null>(null)
  const addToLibrary = useAddToLibrary()
  const addToWishlist = useAddToWishlist()
  const moveToLibrary = useMoveToLibrary()
  const markRead = useSetStatus(edition.id, me.id)
  const borrow = useBorrowing()
  // "I've borrowed it": who from and when it's due, right here.
  const [borrowing, setBorrowing] = useState(false)
  const [lender, setLender] = useState('')
  const [due, setDue] = useState('')
  const lenders = useLenders(borrowing)
  const busy = addToLibrary.isPending || addToWishlist.isPending || moveToLibrary.isPending || markRead.isPending || borrow.isPending

  const coverRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const fail = (e: unknown) => {
    setError(errorMessage(e))
    shakeElement(actionsRef.current)
  }
  /**
   * Finished: a book that went somewhere flies to its tab (the tab hops later if the tab bar
   * isn't on screen, as in the scanner) and the button that did it gives a little pop.
   */
  const done = (kind: ResultOutcome['kind'], button?: Element | null) => {
    if (kind !== 'view') {
      popElement(button)
      flyToTab(coverRef.current?.querySelector('[data-cover]'), kind)
    }
    onDone({ kind, editionId: edition.id, title: edition.title })
  }
  // The pressed button, kept for the pop once the request comes back.
  const pressed = (e: MouseEvent<HTMLElement>) => e.currentTarget

  const owned = presence.copies.length > 0
  const iOwnIt = presence.copies.some((c) => c.ownerUserId === me.id || c.ownerUserId === null)
  const othersWishing = presence.wishlistUserIds.filter((id) => id !== me.id)
  const details = editionLine(edition)

  const kicker = owned
    ? iOwnIt
      ? { text: 'On your shelf', tone: 'text-good' }
      : { text: 'Already in the household', tone: 'text-sky' }
    : presence.myWishlistItemId
      ? { text: 'On your wishlist', tone: 'text-accent' }
      : { text: others.length > 0 ? 'New to the household' : 'New to your library', tone: 'text-good' }

  const message = owned
    ? iOwnIt
      ? presence.copies.some((c) => c.ownerUserId === null)
        ? 'This is already on your shared shelf.'
        : 'You already own this book.'
      : `${presence.copies.map((c) => nameOf(c.ownerUserId)).join(' and ')} already ${presence.copies.length > 1 ? 'have' : 'has'} this book.`
    : presence.myWishlistItemId
      ? 'This is on your wishlist. Did you buy it?'
      : null

  const addToLibraryButton = (primary: boolean) => (
    <Button
      key="library"
      size={primary ? 'lg' : 'md'}
      variant={primary ? 'primary' : 'secondary'}
      className={primary ? 'w-full' : 'flex-1 !px-3 !text-[14px] whitespace-nowrap'}
      disabled={busy}
      busy={addToLibrary.isPending}
      onClick={(e) => {
        const button = pressed(e)
        addToLibrary.mutate(
          { editionId: edition.id, owner, location },
          {
            onSuccess: () => done('library', button),
            onError: (err) => {
              if (err instanceof ApiError && err.code === 'already_owned') {
                setError('Someone just added this book.')
                shakeElement(actionsRef.current)
              } else fail(err)
            },
          },
        )
      }}
    >
      Add to library
    </Button>
  )
  const addToWishlistButton = (primary: boolean) => (
    <Button
      key="wishlist"
      size={primary ? 'lg' : 'md'}
      variant={primary ? 'primary' : 'secondary'}
      className={primary ? 'w-full' : 'flex-1 !px-3 !text-[14px] whitespace-nowrap'}
      disabled={busy}
      busy={addToWishlist.isPending}
      onClick={(e) => {
        const button = pressed(e)
        addToWishlist.mutate(edition.id, { onSuccess: () => done('wishlist', button), onError: fail })
      }}
    >
      Add to wishlist
    </Button>
  )

  return (
    <div className="pb-2">
      <div className="flex gap-3.5">
        <div ref={coverRef} className="w-[70px] shrink-0">
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} eager />
        </div>
        <div className="min-w-0 flex-1">
          <p className={`eyebrow ${kicker.tone}`}>{kicker.text}</p>
          <h3 className="font-display mt-1 text-[22px] leading-[1.15]">{edition.title}</h3>
          {edition.authors && <p className="mt-1 text-[14px] text-ink-soft">{edition.authors}</p>}
          {(details || edition.isbn13) && <p className="mt-1 text-[12px] text-ink-faint">{[details, edition.isbn13 && formatIsbn(edition.isbn13)].filter(Boolean).join(' · ')}</p>}
        </div>
      </div>

      {message && <p className="font-display mt-4 text-[18px] leading-[1.35]">{message}</p>}

      {othersWishing.length > 0 && !owned && (
        <p className="mt-4 rounded-[14px] bg-accent-tint px-4 py-3 text-[14px]">
          This is on {othersWishing.map(nameOf).join(' and ')}’s wishlist{presence.myWishlistItemId ? ' too' : ''}.
        </p>
      )}

      <div ref={actionsRef} className="mt-4 space-y-2">
        {owned ? (
          <>
            <Button size="lg" className="w-full" onClick={() => done('view')}>
              View book
            </Button>
            {!iOwnIt && (
              <Button
                variant="secondary"
                size="md"
                className="w-full"
                busy={addToLibrary.isPending}
                onClick={(e) => {
                  const button = pressed(e)
                  addToLibrary.mutate({ editionId: edition.id, owner: 'me', allowAnotherCopy: true, location }, { onSuccess: () => done('library', button), onError: fail })
                }}
              >
                I have my own copy
              </Button>
            )}
          </>
        ) : presence.myWishlistItemId ? (
          <>
            <div className="pb-2">
              <OwnerPicker value={owner} onChange={setOwner} />
            </div>
            <Button
              size="lg"
              className="w-full"
              busy={moveToLibrary.isPending}
              onClick={(e) => {
                const button = pressed(e)
                moveToLibrary.mutate({ itemId: presence.myWishlistItemId!, owner, location }, { onSuccess: () => done('library', button), onError: fail })
              }}
            >
              Move to library
            </Button>
          </>
        ) : borrowing ? (
          <form
            className="anim-fade space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (!lender.trim()) return
              borrow.mutate({ kind: 'borrow', editionId: edition.id, borrow: { lender: lender.trim(), dueOn: due || null } }, { onSuccess: () => done('view'), onError: fail })
            }}
          >
            <TextField label="Borrowed from" value={lender} onChange={(e) => setLender(e.target.value)} maxLength={80} autoComplete="off" placeholder="e.g. the library, or a friend" autoFocus required />
            {!!lenders.data?.lenders.length && (
              <div aria-label="Borrowed from before" role="group" className="flex flex-wrap gap-1.5">
                {lenders.data.lenders.slice(0, 5).map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={l === lender.trim()}
                    onClick={() => setLender(l)}
                    className={`tap h-[38px] rounded-full border px-3.5 text-[14px] ${l === lender.trim() ? 'border-ink bg-ink text-paper' : 'border-line-strong'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            <TextField label="Due back · optional" type="date" value={due} min={localDay()} max="2099-12-31" onChange={(e) => setDue(e.target.value)} />
            <Button type="submit" size="lg" className="w-full" disabled={!lender.trim()} busy={borrow.isPending}>
              Borrowed it
            </Button>
            <button type="button" onClick={() => setBorrowing(false)} className="tap flex h-11 w-full items-center justify-center text-[14px] text-ink-muted">
              Back
            </button>
          </form>
        ) : (
          <>
            {others.length > 0 && prefer === 'library' && (
              <div className="pb-2">
                <OwnerPicker value={owner} onChange={setOwner} />
              </div>
            )}
            {prefer === 'library' ? addToLibraryButton(true) : addToWishlistButton(true)}
            <div className="flex gap-2">
              {prefer === 'library' ? addToWishlistButton(false) : addToLibraryButton(false)}
              {/* Borrowed or from the library: it goes in your reading history, not on the shelf. */}
              <Button
                variant="secondary"
                size="md"
                className="flex-[1.25] !px-3 !text-[14px] whitespace-nowrap"
                disabled={busy}
                busy={markRead.isPending}
                onClick={() => markRead.mutate('read', { onSuccess: () => done('view'), onError: fail })}
              >
                I’ve read it, not owned
              </Button>
            </div>
            <Button variant="ghost" size="md" className="w-full !text-[14px]" disabled={busy} onClick={() => setBorrowing(true)}>
              I’ve borrowed it
            </Button>
          </>
        )}
        {onScanAnother && (
          <button type="button" onClick={onScanAnother} className="tap flex h-11 w-full items-center justify-center text-[14px] text-ink-muted">
            Scan another book
          </button>
        )}
        {error && (
          <p className="anim-fade pt-1 text-center text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
