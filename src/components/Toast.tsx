import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckIcon } from './icons'

interface Toast {
  id: number
  message: string
  tone: 'success' | 'info' | 'error'
  action?: { label: string; onClick: () => void }
}

interface ToastContextValue {
  show: (message: string, options?: { tone?: Toast['tone']; action?: Toast['action']; durationMs?: number }) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

/** Brief messages that float above the tab bar ("Added to your library"). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null)
  // The toast on its way out: it lifts and fades rather than vanishing.
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const counter = useRef(0)

  const dismiss = useCallback((id: number) => {
    setLeaving(true)
    timer.current = window.setTimeout(() => {
      setToast((t) => (t?.id === id ? null : t))
      setLeaving(false)
    }, 220)
  }, [])

  const show = useCallback<ToastContextValue['show']>(
    (message, options = {}) => {
      window.clearTimeout(timer.current)
      const id = ++counter.current
      setLeaving(false)
      setToast({ id, message, tone: options.tone ?? 'success', action: options.action })
      timer.current = window.setTimeout(() => dismiss(id), options.durationMs ?? (options.action ? 5000 : 2800))
    },
    [dismiss],
  )

  const value = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4" style={{ bottom: 'calc(var(--tabbar-space) + 0.5rem)' }}>
        {toast && (
          <div
            key={toast.id}
            className={`${leaving ? 'anim-toast-out' : toast.tone === 'error' ? 'anim-toast-error' : 'anim-toast'} pointer-events-auto flex max-w-md items-center gap-3 rounded-full py-2.5 pr-2.5 pl-4 text-[15px] font-medium shadow-float ${
              toast.tone === 'error' ? 'bg-danger text-white' : 'bg-ink text-paper'
            }`}
          >
            {toast.tone === 'success' && <CheckIcon className="size-5 shrink-0 text-accent-tint" />}
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                className="min-h-9 rounded-full bg-paper/15 px-3.5 text-[14px] font-semibold"
                onClick={() => {
                  toast.action?.onClick()
                  window.clearTimeout(timer.current)
                  dismiss(toast.id)
                }}
              >
                {toast.action.label}
              </button>
            ) : (
              <span className="w-1.5" />
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
