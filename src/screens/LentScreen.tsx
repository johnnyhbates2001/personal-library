import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { LoanEntry } from '../../shared/api'
import { useLoans, useReturnLoan } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { Button, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatDate, timeSince } from '../lib/format'
import { DUR, EASE, flipSnapshot, reducedMotion, shakeElement } from '../lib/motion'

/** Books lent outside the household, as the slips you'd tuck in a library book. */
export default function LentScreen() {
  const loans = useLoans()
  const toast = useToast()
  // Slips handed back here go at once, before the list comes back from the server.
  const [returned, setReturned] = useState<ReadonlySet<string>>(new Set())
  const active = useMemo(() => loans.data?.active.filter((l) => !returned.has(l.id)), [loans.data, returned])
  const { ref, shown = [] } = useGlide(active, (list) => list.map((l) => l.id))

  return (
    <main className="pb-16">
      <NavBar
        title="Lent out"
        subtitle={!active ? undefined : active.length === 0 ? 'Nothing right now' : active.length === 1 ? '1 book out' : `${active.length} books out, longest first`}
      />

      {loans.isPending ? (
        <PageSpinner rows={3} />
      ) : loans.isError ? (
        <ErrorNotice message={errorMessage(loans.error)} onRetry={() => void loans.refetch()} />
      ) : (
        <>
          <ul ref={ref} className="mt-3 flex flex-col gap-3.5 px-5">
            {shown.map((loan, i) => (
              <Slip
                key={loan.id}
                loan={loan}
                tilt={i % 2 ? 1 : -1.2}
                index={i}
                onReturned={() => {
                  setReturned((s) => new Set(s).add(loan.id))
                  toast.show(`Welcome back, ${loan.title}`)
                }}
              />
            ))}
          </ul>
          {shown.length === 0 && (
            <div className="anim-rise">
              <p className="font-display mx-5 mt-6 text-[20px] text-ink-soft">Nothing out right now.</p>
              <p className="mx-5 mt-2 text-[14px] text-ink-muted">To lend a book, open it and choose Lend it to someone.</p>
            </div>
          )}
        </>
      )}
    </main>
  )
}

/**
 * Shows a list as it changes: items that went fade out first, then the rest glide up
 * into their places (see flipSnapshot). Each item carries data-flip with its key.
 * Undefined is still loading: the first list arrives with the page's own entrance.
 */
function useGlide<T>(data: T[] | undefined, keysOf: (d: T[]) => string[]) {
  const ref = useRef<HTMLUListElement>(null)
  const [shown, setShown] = useState(data)
  const play = useRef<(() => void) | null>(null)
  // The first list (after loading) simply arrives.
  if (!shown && data) setShown(data)
  useEffect(() => {
    if (data === shown) return
    if (!shown || !data) return
    const swap = () => {
      play.current = flipSnapshot(ref.current)
      setShown(data)
    }
    const next = new Set(keysOf(data))
    const gone = new Set(keysOf(shown).filter((k) => !next.has(k)))
    const leaving = gone.size && ref.current && !reducedMotion() ? [...ref.current.querySelectorAll<HTMLElement>('[data-flip]')].filter((el) => gone.has(el.dataset.flip!)) : []
    if (!leaving.length) return swap()
    const anims = leaving.map((el) => {
      el.style.pointerEvents = 'none'
      return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: DUR.short, easing: EASE.exit, fill: 'forwards' })
    })
    const t = setTimeout(swap, DUR.short)
    return () => {
      clearTimeout(t)
      anims.forEach((a) => a.cancel())
      leaving.forEach((el) => (el.style.pointerEvents = ''))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])
  useLayoutEffect(() => {
    play.current?.()
    play.current = null
  }, [shown])
  return { ref, shown: shown ?? data }
}

function Slip({ loan, tilt, index, onReturned }: { loan: LoanEntry; tilt: number; index: number; onReturned: () => void }) {
  const { me, nameOf } = useMe()
  const toast = useToast()
  const slip = useRef<HTMLLIElement>(null)
  const giveBack = useReturnLoan(loan.editionId)
  const since = timeSince(loan.lentAt)
  const owner = loan.ownerUserId === null ? 'Ours' : loan.ownerUserId === me.id ? 'Your copy' : `${nameOf(loan.ownerUserId)}’s copy`

  return (
    // The slips are tucked in one after another, as a list staggers.
    <li ref={slip} data-flip={loan.id} className="anim-slip" style={{ animationDelay: `${Math.min(index, 10) * 38}ms` }}>
      <div className="rounded-lg bg-[#e9dfcb] px-[18px] py-4 text-[#2a2119] shadow-[0_20px_34px_-16px_rgb(0_0_0/0.9)]" style={{ transform: `rotate(${tilt}deg)` }}>
        <p className="text-[9px] tracking-[0.2em] uppercase opacity-70">
          Out since {formatDate(loan.lentAt)}
          {since !== 'today' && ` · ${since}`}
        </p>
        <p className="font-display mt-1.5 text-[24px] leading-[1.1]">{loan.borrower}</p>
        <Link to={`/book/${loan.editionId}`} className="mt-1 block text-[15px] text-[#3a2e24]">
          has <em className="font-display">{loan.title}</em>
        </Link>
        <p className="mt-2 border-t border-[rgb(58_46_36/0.25)] pt-2 text-[13px] text-[#5a4b3d]">
          {owner}
          {loan.note && <span className="font-display italic"> · “{loan.note}”</span>}
        </p>
        <Button
          size="md"
          className="mt-3 !bg-[#14110f] !px-[18px] !text-[14px] !text-[#f2ebe1]"
          busy={giveBack.isPending}
          onClick={() =>
            giveBack.mutate(loan.id, {
              onSuccess: onReturned,
              onError: (e) => {
                shakeElement(slip.current)
                toast.show(errorMessage(e), { tone: 'error' })
              },
            })
          }
        >
          Returned
        </Button>
      </div>
    </li>
  )
}
