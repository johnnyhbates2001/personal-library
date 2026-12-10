import { NavLink } from 'react-router-dom'
import { LibraryIcon, ScanIcon, UpNextIcon, WishlistIcon } from './icons'
import { useMe } from '../auth/AuthProvider'
import { initials } from '../lib/format'
import { unlockAudio } from '../lib/feedback'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `tap flex min-h-12 min-w-14 flex-1 flex-col items-center justify-center gap-[3px] text-[10px] transition-colors ${
    isActive ? 'font-semibold text-accent' : 'text-ink-muted'
  }`

/**
 * Floating bottom bar: Library, Up Next, Scan (the lamp, raised in the centre),
 * Wishlist, and You (settings). Sits above the home indicator on Face ID iPhones and
 * a little off the bottom edge on Home-button ones.
 */
export function TabBar() {
  const { me } = useMe()
  return (
    <nav aria-label="Main" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3" style={{ paddingBottom: 'max(calc(var(--safe-bottom) - 0.5rem), 0.75rem)' }}>
      <div className="glass-raised pointer-events-auto flex h-[66px] w-full max-w-md items-center justify-around rounded-[33px] border border-[rgb(255_235_210/0.08)] px-1 shadow-float">
        <NavLink to="/" end className={tabClass}>
          <LibraryIcon className="size-[22px]" />
          Library
        </NavLink>
        <NavLink to="/up-next" className={tabClass}>
          <UpNextIcon className="size-[22px]" />
          Up Next
        </NavLink>
        <NavLink to="/scan" aria-label="Scan a book" className="tap -mt-[26px] flex flex-1 justify-center" onClick={unlockAudio}>
          <span className="flex size-[58px] items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_10px_24px_color-mix(in_srgb,var(--accent)_35%,transparent),0_0_0_6px_var(--paper)]">
            <ScanIcon className="size-[26px]" strokeWidth={1.9} />
          </span>
        </NavLink>
        <NavLink to="/wishlist" className={tabClass}>
          <WishlistIcon className="size-[22px]" />
          Wishlist
        </NavLink>
        <NavLink to="/settings" className={tabClass}>
          {({ isActive }) => (
            <>
              <span className={`flex size-[22px] items-center justify-center rounded-full text-[11px] font-semibold ${isActive ? 'bg-accent text-accent-ink' : 'bg-line-strong text-ink'}`}>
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
