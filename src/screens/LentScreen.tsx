import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { LoanEntry } from '../../shared/api'
import { useLoans, useReturnLoan } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { Button, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { useToast } from '../components/Toast'
import { formatDate, timeSince } from '../lib/format'

/** Books lent outside the household, as the slips you'd tuck in a library book. */
export default function LentScreen() {
  const loans = useLoans()
  const [welcome, setWelcome] = useState<string | null>(null)
  const active = loans.data?.active ?? []

  return (
    <main className="pb-16">
      <NavBar />
      <h1 className="font-display mx-5 mt-1 text-[40px] leading-none font-[350]">Lent out</h1>
      <p className="mx-5 mt-1.5 text-[14px] text-ink-muted">
        {loans.isPending ? ' ' : active.length === 0 ? 'Nothing right now' : active.length === 1 ? '1 book out' : `${active.length} books out, longest first`}
      </p>

      {loans.isPending ? (
        <PageSpinner />
      ) : loans.isError ? (
        <ErrorNotice message={errorMessage(loans.error)} onRetry={() => void loans.refetch()} />
      ) : (
        <>
          <ul className="mt-5 flex flex-col gap-3.5 px-5">
            {active.map((loan, i) => (
              <Slip key={loan.id} loan={loan} tilt={i % 2 ? 1 : -1.2} delay={i * 80} onReturned={() => setWelcome(loan.title)} />
            ))}
          </ul>
          {welcome && (
            <p key={welcome} className="anim-pop mx-5 mt-3.5 rounded-2xl bg-good/15 px-4 py-3.5 text-[14px] text-good" role="status">
              Welcome back, <em className="font-display">{welcome}</em>
            </p>
          )}
          {active.length === 0 && !welcome && <p className="font-display mx-5 mt-6 text-[20px] text-ink-soft">Nothing out right now.</p>}
          {active.length === 0 && (
            <p className="mx-5 mt-2 text-[14px] text-ink-muted">To lend a book, open it and choose Lend it to someone.</p>
          )}
        </>
      )}
    </main>
  )
}

function Slip({ loan, tilt, delay, onReturned }: { loan: LoanEntry; tilt: number; delay: number; onReturned: () => void }) {
  const { me, nameOf } = useMe()
  const toast = useToast()
  const giveBack = useReturnLoan(loan.editionId)
  const since = timeSince(loan.lentAt)
  const owner = loan.ownerUserId === null ? 'Ours' : loan.ownerUserId === me.id ? 'Your copy' : `${nameOf(loan.ownerUserId)}’s copy`

  return (
    <li className="anim-slip" style={{ animationDelay: `${delay}ms` }}>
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
              onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
            })
          }
        >
          Returned
        </Button>
      </div>
    </li>
  )
}
