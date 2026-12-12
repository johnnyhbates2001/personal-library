import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { CompassIcon, LibraryIcon, ReadingIcon, ScanIcon, WishlistIcon } from './icons'
import { unlockAudio } from '../lib/feedback'
import { bounceTab, takeBounceLater, type TabId } from '../lib/motion'
import { useLongLoans, useNewPicks } from '../lib/badges'
import { usePresence } from './ui'

const TABS: { id: TabId; to: string; label: string; Icon: typeof LibraryIcon }[] = [
  { id: 'library', to: '/', label: 'Library', Icon: LibraryIcon },
  { id: 'reading', to: '/reading', label: 'Reading', Icon: ReadingIcon },
  { id: 'wishlist', to: '/wishlist', label: 'Wishlist', Icon: WishlistIcon },
  { id: 'explore', to: '/explore', label: 'Explore', Icon: CompassIcon },
]

/**
 * Floating bottom bar: Library, Reading, Scan (the lamp, raised in the centre), Wishlist
 * and Explore. A soft highlight slides to the tab you're on; small badges pop in when
 * something wants you (a loan out a long while, new picks). Sits above the home indicator
 * on Face ID iPhones and a little off the bottom edge on Home-button ones.
 */
export function TabBar() {
  const { pathname } = useLocation()
  const barRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<{ x: number; ready: boolean } | null>(null)
  const longLoans = useLongLoans().length
  const picks = useNewPicks()

  // The highlight follows the current tab; it slides from the second placement on.
  useLayoutEffect(() => {
    const place = () => {
      const tab = barRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
      if (!tab) return setIndicator(null)
      setIndicator((was) => ({ x: tab.offsetLeft + tab.offsetWidth / 2 - 31, ready: !!was }))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [pathname])

  // A book added from a screen without the tab bar: its tab hops now.
  useEffect(() => {
    const later = takeBounceLater()
    if (later) {
      const t = setTimeout(() => bounceTab(later), 420)
      return () => clearTimeout(t)
    }
  }, [])

  const badge = (id: TabId) => (id === 'library' && longLoans ? String(longLoans) : id === 'wishlist' && picks.unseen ? 'dot' : null)

  const tab = ({ id, to, label, Icon }: (typeof TABS)[number]) => (
    <NavLink
      key={id}
      to={to}
      end
      data-tab={id}
      className={({ isActive }) =>
        `tap relative z-10 flex min-h-12 min-w-14 flex-1 flex-col items-center justify-center gap-[3px] text-[10px] transition-colors duration-[var(--dur-short)] ${
          isActive ? 'font-semibold text-accent' : 'text-ink-muted'
        }`
      }
    >
      <Icon className="size-[22px]" />
      {label}
      <Badge value={badge(id)} label={id === 'library' ? `${longLoans} loan${longLoans === 1 ? '' : 's'} out a long while` : 'New picks for you'} />
    </NavLink>
  )

  return (
    <nav aria-label="Main" className="tabbar pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3" style={{ paddingBottom: 'max(calc(var(--safe-bottom) - 0.5rem), 0.75rem)' }}>
      <div
        ref={barRef}
        className="glass-raised pointer-events-auto relative flex h-[66px] w-full max-w-md items-center justify-around rounded-[33px] border border-[rgb(255_235_210/0.08)] px-1 shadow-float"
      >
        {indicator && (
          <span
            aria-hidden="true"
            className={`absolute top-2 left-0 h-[50px] w-[62px] rounded-[18px] bg-accent-tint ${indicator.ready ? 'transition-transform duration-[480ms] ease-[var(--ease-land)]' : ''}`}
            style={{ transform: `translateX(${indicator.x}px)` }}
          />
        )}
        {tab(TABS[0])}
        {tab(TABS[1])}
        <NavLink to="/scan" aria-label="Scan a book" data-scan-button className="tap relative z-10 -mt-[26px] flex flex-1 justify-center" onClick={unlockAudio}>
          <span className="flex size-[58px] items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_10px_24px_color-mix(in_srgb,var(--accent)_35%,transparent),0_0_0_6px_var(--paper)] transition-transform duration-[var(--dur-micro)] active:scale-[0.94]">
            <ScanIcon className="size-[26px]" strokeWidth={1.9} />
          </span>
        </NavLink>
        {tab(TABS[2])}
        {tab(TABS[3])}
      </div>
    </nav>
  )
}

/** A count or a dot at the corner of a tab's icon, popping in and shrinking away. */
function Badge({ value, label }: { value: string | null; label: string }) {
  const { shown, leaving } = usePresence(value)
  if (!shown) return null
  const dot = shown === 'dot'
  return (
    <span
      role="status"
      aria-label={label}
      className={`absolute top-0.5 left-1/2 flex items-center justify-center rounded-full border-2 border-raised bg-accent text-[10px] font-bold text-accent-ink ${
        dot ? 'mt-1 ml-2 size-[11px]' : 'ml-1.5 h-[17px] min-w-[17px] px-[5px]'
      } ${leaving ? 'anim-pop-out' : 'anim-badge'}`}
    >
      {dot ? '' : shown}
    </span>
  )
}
