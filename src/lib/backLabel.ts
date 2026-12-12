import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** What each screen is called on a back button ("‹ Library"). */
export function screenName(pathname: string): string | null {
  if (pathname === '/') return 'Library'
  if (pathname === '/reading') return 'Reading'
  if (pathname === '/wishlist') return 'Wishlist'
  if (pathname === '/explore') return 'Explore'
  if (pathname === '/discover') return 'Discover'
  if (pathname === '/pick') return 'Pick'
  if (pathname === '/stats') return 'Year'
  if (pathname === '/world') return 'World'
  if (pathname === '/dna') return 'DNA'
  if (pathname === '/tags') return 'Collections'
  if (pathname === '/shelves') return 'Bookshelves'
  if (pathname.startsWith('/author/')) return 'Author'
  if (pathname.startsWith('/series/')) return 'Series'
  if (pathname === '/tidy') return 'Tidy up'
  if (pathname === '/restore') return 'Restore'
  if (pathname.startsWith('/shelves/bookcase/')) return 'Bookcase'
  if (pathname.startsWith('/shelves/shelf/')) return 'Shelf'
  if (pathname.startsWith('/tags/')) return decodeURIComponent(pathname.slice(6))
  if (pathname === '/add') return 'Search'
  if (pathname.startsWith('/add/work/')) return 'Editions'
  if (pathname.startsWith('/book/')) return 'Book'
  if (pathname === '/import') return 'Import'
  if (pathname === '/lent') return 'Lent out'
  return null
}

/** Screen names by position in this tab's history (react-router's `idx`). */
const names: (string | null)[] = []

const historyIndex = (): number | null => {
  const idx = (window.history.state as { idx?: number } | null)?.idx
  return typeof idx === 'number' ? idx : null
}

/** Notes each screen's name as it's shown, so the next screen's back pill can say it. */
export function useRememberScreens() {
  const { pathname } = useLocation()
  useEffect(() => {
    const idx = historyIndex()
    if (idx !== null) names[idx] = screenName(pathname)
  }, [pathname])
}

/** The name of the screen Back returns to: Library when there's nothing to go back to. */
export function backName(): string {
  const idx = historyIndex()
  if (!idx) return 'Library'
  return names[idx - 1] ?? 'Back'
}
