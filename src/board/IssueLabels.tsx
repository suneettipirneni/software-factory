import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { X } from 'lucide-react'

export function IssueLabels({
  labels,
  entry,
  options,
  change,
}: {
  labels: string[]
  entry: string
  options: string[]
  change: (labels: string[], entry: string) => void
}) {
  const id = useId()
  const selected = (name: string) =>
    labels.some((label) => label.toLowerCase() === name.toLowerCase())
  return (
    <div className="issue-labels">
      <label>
        Labels
        <Input
          list={id}
          value={entry}
          disabled={labels.length >= 30}
          maxLength={50}
          placeholder={labels.length >= 30 ? '30 labels' : 'Type and press Enter'}
          onChange={(e) => change(labels, e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !['Enter', ','].includes(e.key)) return
            e.preventDefault()
            const label = entry.trim()
            if (label) change(selected(label) ? labels : [...labels, label], '')
          }}
        />
      </label>
      <datalist id={id}>
        {options
          .filter((label) => !selected(label))
          .map((label) => (
            <option value={label} key={label} />
          ))}
      </datalist>
      {!!labels.length && (
        <div>
          {labels.map((label) => (
            <button
              type="button"
              aria-label={'Remove label ' + label}
              key={label}
              onClick={() =>
                change(
                  labels.filter((name) => name !== label),
                  entry,
                )
              }
            >
              {label}
              <X size={12} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
