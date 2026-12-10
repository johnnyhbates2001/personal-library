import type { OwnerChoice } from '../../shared/api'
import { useMe } from '../auth/AuthProvider'
import { Segmented } from './ui'

/** "Whose book is this?" Mine / theirs / Ours. Hidden for a household of one. */
export function OwnerPicker({ value, onChange }: { value: OwnerChoice; onChange: (owner: OwnerChoice) => void }) {
  const { others } = useMe()
  if (others.length === 0) return null
  return (
    <Segmented<OwnerChoice>
      label="Whose book is this?"
      value={value}
      onChange={onChange}
      options={[
        { value: 'me', label: 'Mine' },
        ...others.map((m) => ({ value: `member:${m.id}` as OwnerChoice, label: `${m.displayName}’s` })),
        { value: 'ours', label: 'Ours' },
      ]}
    />
  )
}
