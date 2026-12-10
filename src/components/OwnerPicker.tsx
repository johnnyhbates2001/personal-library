import type { OwnerChoice } from '../../shared/api'
import { useMe } from '../auth/AuthProvider'

/** "Whose copy?" Mine / theirs / Ours. Hidden for a household of one. */
export function OwnerPicker({ value, onChange, label = 'Whose copy?' }: { value: OwnerChoice; onChange: (owner: OwnerChoice) => void; label?: string | null }) {
  const { others } = useMe()
  if (others.length === 0) return null
  const options: { value: OwnerChoice; label: string }[] = [
    { value: 'me', label: 'Mine' },
    ...others.map((m) => ({ value: `member:${m.id}` as OwnerChoice, label: `${m.displayName}’s` })),
    { value: 'ours', label: 'Ours' },
  ]
  return (
    <div>
      {label && <p className="mb-2 text-[13px] text-ink-muted">{label}</p>}
      <div role="radiogroup" aria-label={label ?? 'Whose copy?'} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const on = o.value === value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={`tap h-11 truncate rounded-[14px] border px-2 text-[14px] transition-colors duration-200 ${on ? 'border-ink bg-ink font-semibold text-paper' : 'border-line-strong text-ink'}`}
            >
              {o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
