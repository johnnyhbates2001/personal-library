import { useState, useSyncExternalStore } from 'react'
import { useLoans, useNewReleaseCount, useSuggestions } from '../api/queries'

/** A loan out this long gets a gentle nudge: maybe ask for it back. */
export const LONG_LOAN_MS = 8 * 7 * 24 * 60 * 60 * 1000

/** Loans out longer than LONG_LOAN_MS. */
export function useLongLoans() {
  const loans = useLoans()
  const [now] = useState(() => Date.now())
  return (loans.data?.active ?? []).filter((l) => now - l.lentAt > LONG_LOAN_MS)
}

const SEEN_KEY = 'folio-picks-seen'
const listeners = new Set<() => void>()
const readSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) ?? ''
  } catch {
    return ''
  }
}

/** New picks waiting in Discover: new releases and housemates' suggestions, until you look. */
export function useNewPicks() {
  const releases = useNewReleaseCount().data?.count ?? 0
  const suggested = useSuggestions().data?.received.length ?? 0
  const seen = useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    readSeen,
    () => '',
  )
  const signature = `${releases}:${suggested}`
  return { releases, suggested, unseen: releases + suggested > 0 && seen !== signature, markSeen: () => markPicksSeen(signature) }
}

export function markPicksSeen(signature: string) {
  try {
    localStorage.setItem(SEEN_KEY, signature)
  } catch {
    // Shows again next time.
  }
  listeners.forEach((fn) => fn())
}
