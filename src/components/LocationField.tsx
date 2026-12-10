import { useId } from 'react'
import { useLocations } from '../api/queries'

/**
 * Where a copy lives: free text ("Living room · shelf 2"), with the places the
 * household already uses offered as one-tap chips.
 */
export function LocationField({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  const id = useId()
  const places = useLocations()
  const typed = value.trim().toLowerCase()
  const suggestions = (places.data?.locations ?? []).filter((p) => p.name.toLowerCase() !== typed && (!typed || p.name.toLowerCase().includes(typed))).slice(0, 8)
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold tracking-wide text-ink-muted uppercase">
        Where it’s kept
      </label>
      <input
        id={id}
        value={value}
        maxLength={80}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint="done"
        placeholder="e.g. Living room · shelf 2"
        onChange={(e) => onChange(e.target.value)}
        className="min-h-12 w-full rounded-xl bg-surface px-4 py-3 text-[17px] ring-1 ring-line outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-accent"
      />
      {suggestions.length > 0 && (
        <div className="scroll-x -mx-5 mt-2.5 flex gap-2 px-5" aria-label="Places you’ve used">
          {suggestions.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => onChange(p.name)}
              className="tap min-h-9 shrink-0 rounded-full bg-surface px-3.5 text-[14px] font-semibold whitespace-nowrap text-ink-muted ring-1 ring-line"
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
