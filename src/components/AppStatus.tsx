import { useEffect, useRef } from 'react'
import { usePresence } from './ui'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useOnline } from '../lib/useOnline'

const UPDATE_CHECK_MS = 60 * 60 * 1000

/**
 * A new version waits until you choose to refresh, so nothing reloads under your
 * thumb. Installed iPhone apps are resumed rather than reloaded, so we also check
 * for updates hourly and whenever Folio comes back to the foreground.
 */
export function UpdatePrompt() {
  const registration = useRef<ServiceWorkerRegistration | null>(null)
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return
      registration.current = reg
      setInterval(() => void reg.update(), UPDATE_CHECK_MS)
    },
  })

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void registration.current?.update()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  if (!needRefresh) return null
  return (
    <div className="anim-pop fixed inset-x-0 z-[55] flex justify-center px-4" style={{ top: 'calc(max(var(--safe-top), 0.75rem) + 0.25rem)' }}>
      <div className="flex items-center gap-3 rounded-full bg-ink py-2 pr-2 pl-4 text-[15px] text-paper shadow-float">
        <span>A new version of Folio is ready</span>
        <button type="button" onClick={() => void updateServiceWorker(true)} className="min-h-9 rounded-full bg-accent px-3.5 text-[14px] font-semibold text-accent-ink">
          Update
        </button>
      </div>
    </div>
  )
}

/** A small pill under the status bar while there's no connection. */
export function OfflineBanner() {
  const online = useOnline()
  // Back online: the pill shrinks away instead of vanishing.
  const { shown, leaving } = usePresence(!online)
  if (!shown) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[55] flex justify-center" style={{ top: 'calc(max(var(--safe-top), 0.5rem) + 0.25rem)' }} role="status">
      <span className={`${leaving ? 'anim-pop-out' : 'anim-pop'} rounded-full bg-ink/85 px-3 py-1 text-[12.5px] font-semibold text-paper`}>Offline · showing saved books</span>
    </div>
  )
}
