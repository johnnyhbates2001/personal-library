import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BackIcon, CloseIcon } from './icons'
import { useNavigate } from 'react-router-dom'
import { backName } from '../lib/backLabel'

// ─── Buttons ─────────────────────────────────────────────────────────────────────

type Variant = 'primary' | 'solid' | 'secondary' | 'ghost' | 'danger' | 'quiet-danger'

const VARIANTS: Record<Variant, string> = {
  // The lamp: one amber action per screen.
  primary: 'bg-accent text-accent-ink',
  // Cream on the dark room: strong, but second to the lamp.
  solid: 'bg-ink text-paper',
  secondary: 'border border-line-strong text-ink',
  ghost: 'text-accent',
  danger: 'bg-danger text-paper',
  'quiet-danger': 'text-danger',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  busy?: boolean
  icon?: ReactNode
}

const SIZES = {
  sm: 'min-h-[38px] rounded-full px-3.5 text-[14px]',
  md: 'min-h-11 rounded-[14px] px-4 py-2 text-[15px]',
  lg: 'min-h-[54px] rounded-[18px] px-6 py-3 text-[16px]',
}

export function Button({ variant = 'primary', size = 'md', busy, icon, className = '', children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={`tap inline-flex items-center justify-center gap-2 font-semibold disabled:opacity-50 ${variant === 'secondary' ? 'font-medium' : ''} ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {busy ? <Spinner className="size-5" /> : icon}
      {children}
    </button>
  )
}

/** Round 44×44 icon button for headers and toolbars. `raised` sits on a dark disc. */
export function IconButton({ label, className = '', raised = false, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; raised?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`tap flex size-11 shrink-0 items-center justify-center rounded-full [&_svg]:size-5 ${raised ? 'bg-raised text-ink' : ''} ${className}`}
      {...props}
    >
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

/** The soft amber pool of light behind the top of a screen. Decorative. */
export function Lamp({ side = 'left' }: { side?: 'left' | 'right' | 'center' }) {
  const pos = side === 'left' ? 'left-[-80px] top-[-160px]' : side === 'right' ? 'right-[-120px] top-[-140px]' : 'left-1/2 top-[-120px] -translate-x-1/2'
  return <div className={`lamp ${pos}`} aria-hidden="true" />
}

/** Large-title header for top-level screens: an optional eyebrow, the title, actions on the right. */
export function PageHeader({
  title,
  eyebrow,
  subtitle,
  actions,
  lamp = 'left',
}: {
  title: string
  eyebrow?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  lamp?: 'left' | 'right' | false
}) {
  return (
    <header className="relative isolate overflow-x-clip px-5 pb-3" style={{ paddingTop: 'max(calc(var(--safe-top) + 0.75rem), 1.5rem)' }}>
      {lamp && <Lamp side={lamp} />}
      <div className={`flex justify-between gap-3 ${eyebrow ? 'items-start' : 'items-end'}`}>
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 truncate text-[12px] tracking-[0.14em] text-ink-muted uppercase">{eyebrow}</p>}
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-1.5 text-[14px] text-ink-muted">{subtitle}</p>}
        </div>
        {actions && <div className={`flex shrink-0 items-center gap-2 ${eyebrow ? 'mt-1.5' : ''}`}>{actions}</div>}
      </div>
    </header>
  )
}

/**
 * Top bar for pushed screens: a back pill naming where it goes ("‹ Library") and
 * room for actions on the right, floating over the content. A title, if given, is
 * set large beneath it and scrolls with the page.
 */
export function NavBar({
  title,
  back,
  onBack,
  right,
  subtitle,
}: {
  title?: string
  /** What the back pill says. By default, the name of the screen it returns to. */
  back?: string
  onBack?: () => void
  right?: ReactNode
  subtitle?: ReactNode
}) {
  const navigate = useNavigate()
  const goBack = onBack ?? (() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/')))
  return (
    <>
      <div className="sticky top-0 z-30 bg-gradient-to-b from-paper from-55% to-transparent" style={{ paddingTop: 'max(calc(var(--safe-top) + 0.25rem), 0.75rem)' }}>
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <button
            type="button"
            onClick={goBack}
            className="tap flex h-11 min-w-11 shrink-0 items-center gap-0.5 rounded-full bg-raised/85 pr-3.5 pl-2 text-[15px] text-ink backdrop-blur-xl"
          >
            <BackIcon className="size-[22px]" strokeWidth={2} />
            {back ?? backName()}
          </button>
          <div className="flex items-center gap-2">{right}</div>
        </div>
      </div>
      {title && (
        <header className="px-5 pt-2 pb-2">
          <h1 className="screen-title">{title}</h1>
          {subtitle && <p className="mt-2 text-[14px] text-ink-muted">{subtitle}</p>}
        </header>
      )}
    </>
  )
}

export function EmptyState({ icon, title, message, action }: { icon: ReactNode; title: string; message: string; action?: ReactNode }) {
  return (
    <div className="anim-rise mx-auto flex max-w-xs flex-col items-center px-6 py-14 text-center">
      <div className="mb-5 flex size-16 items-center justify-center rounded-[20px] bg-raised text-accent [&_svg]:size-8">{icon}</div>
      <h2 className="font-display text-[24px] leading-tight font-normal">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{message}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="mx-5 my-6 rounded-[20px] bg-surface p-5 text-center" role="alert">
      <p className="text-[15px] text-ink-soft">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

/** A rounded group of rows, as on the You screen. */
export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-[20px] bg-surface ${className}`}>{children}</div>
}

/** Small spaced capitals over a section. */
export function SectionLabel({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <h2 id={id} className={`eyebrow ${className}`}>
      {children}
    </h2>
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
  tone = 'quiet',
}: {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
  /** `accent`: the chosen segment glows amber (a book's reading status). */
  tone?: 'quiet' | 'accent'
}) {
  // A value none of the options match (a paused book) lights none of them.
  const found = options.findIndex((o) => o.value === value)
  const index = Math.max(0, found)
  const accent = tone === 'accent'
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`relative grid bg-surface p-1 ${accent ? 'rounded-2xl border border-line' : 'rounded-[14px]'} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={`absolute top-1 bottom-1 left-1 transition-transform duration-[450ms] ease-[var(--ease-spring)] ${accent ? 'rounded-xl bg-accent' : 'rounded-[10px] bg-thumb'}`}
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${index * 100}%)`, opacity: found < 0 ? 0 : 1 }}
      />
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={`relative z-10 truncate px-2 transition-colors duration-300 ${accent ? 'min-h-11 text-[15px]' : 'min-h-[38px] text-[14px]'} ${
              on ? `font-semibold ${accent ? 'text-accent-ink' : 'text-ink'}` : accent ? 'text-ink-soft' : 'text-ink-muted'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`tap min-h-[34px] shrink-0 rounded-full border px-3.5 text-[13px] whitespace-nowrap transition-colors ${
        active ? 'border-ink bg-ink font-medium text-paper' : 'border-line-strong text-ink'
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
      <span className="eyebrow mb-1.5 block">{label}</span>
      <input
        id={inputId}
        className="min-h-[52px] w-full rounded-2xl border border-line bg-surface px-4 py-3 text-[16px] transition-colors outline-none placeholder:text-ink-faint focus:border-accent"
        {...props}
      />
      {hint && <span className="mt-1.5 block text-[12px] text-ink-faint">{hint}</span>}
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
  label,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  dismissible?: boolean
  /** Accessible name for a sheet without a visible title: it then has no header row. */
  label?: string
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    // Leave focus on a field that asked for it (autoFocus); otherwise take it so Escape and screen readers land here.
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus()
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
      <div className="anim-fade absolute inset-0 bg-[rgb(8_6_5/0.6)]" onClick={dismissible ? onClose : undefined} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : label}
        tabIndex={-1}
        className="anim-sheet relative m-2 flex max-h-[calc(92dvh-1rem)] w-full max-w-lg flex-col rounded-[34px] bg-surface shadow-[0_-20px_50px_rgb(0_0_0/0.45)] outline-none"
        style={{ marginBottom: 'max(0.5rem, calc(var(--safe-bottom) - 0.75rem))' }}
      >
        <div className="mx-auto mt-2.5 h-[5px] w-9 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
        {(title || (dismissible && !label)) && (
          <div className="flex shrink-0 items-center gap-2 px-5 pt-2 pb-1">
            <h2 id={titleId} className="font-display min-w-0 flex-1 truncate text-[22px] font-normal">
              {title}
            </h2>
            {dismissible && (
              <IconButton label="Close" onClick={onClose} className="-mr-2 text-ink-muted">
                <CloseIcon />
              </IconButton>
            )}
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 ${title || (dismissible && !label) ? '' : 'pt-3.5'}`}>{children}</div>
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
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  busy,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <Sheet open={open} onClose={onCancel} title={title}>
      <p className="pt-1 pb-6 text-[15px] leading-relaxed text-ink-soft">{message}</p>
      <div className="flex flex-col gap-2.5 pb-2">
        <Button variant="danger" size="lg" busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant="ghost" size="lg" className="!font-normal text-ink" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </Sheet>
  )
}
