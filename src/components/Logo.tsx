/** Folio's mark: three cloth-bound spines, one leaning. Matches the app icon. */
export function LogoMark({ className = 'size-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="var(--accent)" />
      <rect x="15" y="17" width="8" height="31" rx="1.6" fill="var(--accent-ink)" />
      <rect x="25.5" y="13" width="8" height="35" rx="1.6" fill="var(--accent-ink)" opacity="0.82" />
      <rect x="40.5" y="18" width="8" height="30" rx="1.6" fill="var(--brass)" transform="rotate(-12 40.5 48)" />
      <rect x="12" y="48" width="40" height="2.6" rx="1.3" fill="var(--accent-ink)" opacity="0.55" />
    </svg>
  )
}
