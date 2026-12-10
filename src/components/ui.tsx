import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BackIcon, CloseIcon } from './icons'
import { useNavigate } from 'react-router-dom'

// ─── Buttons ─────────────────────────────────────────────────────────────────────

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet-danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink shadow-card',
  secondary: 'bg-sunken text-ink',
  ghost: 'text-accent',
  danger: 'bg-danger text-white',
  'quiet-danger': 'text-danger',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'md' | 'lg'
  busy?: boolean
  icon?: ReactNode
}

export function Button({ variant = 'primary', size = 'md', busy, icon, className = '', children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={`tap inline-flex min-h-11 items-center justify-center gap-2 rounded-full font-semibold disabled:opacity-50 ${
        size === 'lg' ? 'px-6 py-3.5 text-[17px]' : 'px-4 py-2.5 text-[15px]'
      } ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {busy ? <Spinner className="size-5" /> : icon}
      {children}
    </button>
  )
}

/** Round 44×44 icon button for headers and toolbars. */
export function IconButton({ label, className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={`tap flex size-11 shrink-0 items-center justify-center rounded-full ${className}`} {...props}>
      {children}
    </button>
  )
}

export function Spinner({ className = 'size-6' }: { className?: string }) {
  return (
    <svg className={`spinner ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export function PageSpinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-ink-faint" role="status" aria-label={label}>
      <Spinner />
    </div>
  )
}

// ─── Page structure ──────────────────────────────────────────────────────────────

/** Large-title header for top-level screens. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="safe-top px-5 pb-3">
      <div className="flex min-h-11 items-center justify-end gap-1">{actions}</div>
      <h1 className="page-title">{title}</h1>
      {subtitle && <p className="mt-1 text-[15px] text-ink-muted">{subtitle}</p>}
    </header>
  )
}

/** Compact sticky header for pushed screens (book details, search...). */
export function NavBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const navigate = useNavigate()
  const back = onBack ?? (() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/')))
  return (
    <div className="glass sticky top-0 z-30 safe-top">
      <div className="flex h-12 items-center gap-1 px-1.5">
        <IconButton label="Back" onClick={back} className="text-accent">
          <BackIcon />
        </IconButton>
        <div className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold">{title}</div>
        <div className="flex min-w-11 justify-end">{right}</div>
      </div>
    </div>
  )
}

export function EmptyState({ icon, title, message, action }: { icon: ReactNode; title: string; message: string; action?: ReactNode }) {
  return (
    <div className="anim-rise mx-auto flex max-w-xs flex-col items-center px-6 py-14 text-center">
      <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-accent-tint text-accent [&_svg]:size-8">{icon}</div>
      <h2 className="font-display text-[22px] leading-tight font-medium">{title}</h2>
      <p className="mt-2 text-[15px] text-ink-muted">{message}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="mx-5 my-6 rounded-2xl bg-surface p-5 text-center shadow-card" role="alert">
      <p className="text-[15px] text-ink-muted">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

// ─── Controls ────────────────────────────────────────────────────────────────────

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
}: {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <div role="radiogroup" aria-label={label} className={`relative grid rounded-[11px] bg-sunken p-[3px] ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        aria-hidden="true"
        className="absolute top-[3px] bottom-[3px] left-[3px] rounded-[9px] bg-thumb shadow-[0_1px_3px_rgb(0_0_0/0.12)] transition-transform duration-300 ease-[var(--ease-out-soft)]"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={`relative z-10 min-h-9 truncate rounded-[9px] px-2 text-[14px] font-semibold transition-colors ${option.value === value ? 'text-ink' : 'text-ink-muted'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`tap min-h-9 shrink-0 rounded-full px-3.5 text-[14px] font-semibold whitespace-nowrap transition-colors ${
        active ? 'bg-ink text-paper' : 'bg-surface text-ink-muted ring-1 ring-line'
      }`}
    >
      {children}
    </button>
  )
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: string
}

export function TextField({ label, hint, className = '', id, ...props }: FieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  return (
    <label htmlFor={inputId} className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-semibold tracking-wide text-ink-muted uppercase">{label}</span>
      <input
        id={inputId}
        className="min-h-12 w-full rounded-xl bg-surface px-4 py-3 text-[17px] ring-1 ring-line transition-shadow outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent"
        {...props}
      />
      {hint && <span className="mt-1.5 block text-[13px] text-ink-faint">{hint}</span>}
    </label>
  )
}

// ─── Bottom sheet ────────────────────────────────────────────────────────────────

/**
 * A modal sheet that rises from the bottom, iOS-style. Closes on the backdrop,
 * the close button or Escape. Content scrolls inside it; the home indicator area
 * is padded.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  dismissible = true,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  dismissible?: boolean
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) onClose()
    }
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open, onClose, dismissible])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="anim-fade absolute inset-0 bg-black/40" onClick={dismissible ? onClose : undefined} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className="anim-sheet relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[22px] bg-paper shadow-float outline-none"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden="true" />
        {(title || dismissible) && (
          <div className="flex shrink-0 items-center gap-2 px-5 pt-2 pb-1">
            <h2 id={titleId} className="font-display min-w-0 flex-1 truncate text-[20px] font-medium">
              {title}
            </h2>
            {dismissible && (
              <IconButton label="Close" onClick={onClose} className="-mr-2 text-ink-muted">
                <CloseIcon />
              </IconButton>
            )}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-safe">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <Sheet open={open} onClose={onCancel} title={title}>
      <p className="pt-1 pb-6 text-[16px] text-ink-muted">{message}</p>
      <div className="flex flex-col gap-2.5 pb-2">
        <Button variant="danger" size="lg" busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant="secondary" size="lg" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Sheet>
  )
}
