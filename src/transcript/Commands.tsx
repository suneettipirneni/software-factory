import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Step } from './Trace'
import type { Entry } from '../tasks/types'
export function Commands({ entries }: { entries: Entry[] }) {
  const [query, search] = useState('')
  const [errors, filter] = useState(false)
  const [expanded, expand] = useState(true)
  const tools = entries.filter((e) => e.kind === 'tool')
  const results = tools.filter(
    (e) =>
      (!errors || e.toolState === 'output-error') &&
      [e.text, e.detail].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  if (!tools.length) return <p>No commands recorded</p>
  return (
    <>
      <Input
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        aria-label="Search commands"
        placeholder="Search commands and output…"
      />
      <div className="my-2 flex items-center gap-1 text-xs text-muted-foreground">
        {results.length} of {tools.length}
        <Button
          className="ml-auto"
          size="sm"
          variant={errors ? 'secondary' : 'ghost'}
          aria-pressed={errors}
          onClick={() => filter(!errors)}
        >
          Failed only
        </Button>
        <Button size="sm" variant="ghost" onClick={() => expand(!expanded)}>
          {expanded ? 'Collapse all' : 'Expand all'}
        </Button>
      </div>
      <div className="trace" key={String(expanded) + query + errors}>
        {results.map((entry, i) => (
          <Step entry={entry} key={i} expanded={expanded} />
        ))}
      </div>
    </>
  )
}
