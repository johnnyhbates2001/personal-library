import { NavLink } from 'react-router-dom'
import { LibraryIcon, ScanIcon, UpNextIcon, WishlistIcon } from './icons'
import { useMe } from '../auth/AuthProvider'
import { initials } from '../lib/format'
import { unlockAudio } from '../lib/feedback'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `tap flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[10.5px] font-semibold tracking-wide transition-colors ${
    isActive ? 'text-accent' : 'text-ink-faint'
  }`

/**
 * Floating bottom bar: Library, Up Next, Scan (raised, centre), Wishlist, and You
 * (settings). Sits above the home indicator on Face ID iPhones and a little off the
 * bottom edge on Home-button ones.
 */
export function TabBar() {
  const { me } = useMe()
  return (
    <nav aria-label="Main" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3" style={{ paddingBottom: 'max(var(--safe-bottom), 0.75rem)' }}>
      <div className="glass pointer-events-auto flex w-full max-w-md items-center rounded-[26px] px-1.5 py-1.5 shadow-float ring-1 ring-line/70">
        <NavLink to="/" end className={tabClass}>
          <LibraryIcon />
          Library
        </NavLink>
        <NavLink to="/up-next" className={tabClass}>
          <UpNextIcon />
          Up Next
        </NavLink>
        <NavLink to="/scan" aria-label="Scan a book" className="tap -my-4 flex flex-1 justify-center" onClick={unlockAudio}>
          <span className="flex size-[60px] items-center justify-center rounded-full bg-accent text-accent-ink shadow-float ring-4 ring-paper">
            <ScanIcon className="size-7" />
          </span>
        </NavLink>
        <NavLink to="/wishlist" className={tabClass}>
          <WishlistIcon />
          Wishlist
        </NavLink>
        <NavLink to="/settings" className={tabClass}>
          {({ isActive }) => (
            <>
              <span className={`flex size-6 items-center justify-center rounded-full text-[12px] font-bold ${isActive ? 'bg-accent text-accent-ink' : 'bg-ink-faint/25 text-ink-muted'}`}>
                {initials(me.displayName)}
              </span>
              You
            </>
          )}
        </NavLink>
      </div>
    </nav>
  )
}
