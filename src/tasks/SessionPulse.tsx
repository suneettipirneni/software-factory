import { ChangingText } from '@/components/ui/changing-text'
import {
  Archive,
  CheckCheck,
  ClipboardCheck,
  FileQuestion,
  GitPullRequestDraft,
  Layers,
  ListChecks,
  MessageCircle,
  Play,
  TriangleAlert,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Task } from './types'

import { matches } from './filters'

const buckets = {
  All: Layers,
  Active: Play,
  Queued: Archive,
  Review: ClipboardCheck,
  Failed: TriangleAlert,
  'Open threads': MessageCircle,
  'Missing evidence': FileQuestion,
  Unchecked: ListChecks,
  Approved: CheckCheck,
  'With changes': GitPullRequestDraft,
}
const groups = {
  Sessions: ['All', 'Active', 'Queued', 'Review', 'Failed'],
  'Needs review': ['All', 'Open threads', 'Unchecked', 'Missing evidence'],
  History: ['All', 'Approved', 'With changes', 'Failed'],
} as const

export function SessionPulse({
  page,
  rows,
  filter,
  change,
}: {
  page: string
  rows: Task[]
  filter: string
  change: (value: string) => void
}) {
  const options = groups[page as keyof typeof groups]
  return (
    <div role="group" aria-label="Quick filters" className="session-pulse">
      {options.map((name) => {
        const Icon = buckets[name]
        const count = rows.filter((t) => matches(t, name)).length
        return (
          <Button
            key={name}
            variant="ghost"
            aria-pressed={filter === name}
            data-category={name}
            onClick={() => change(filter === name ? 'All' : name)}
          >
            <Icon />
            <span>{name}</span>
            <strong>
              <ChangingText>{count}</ChangingText>
            </strong>
            <i style={{ width: (rows.length ? (count / rows.length) * 100 : 0) + '%' }} />
          </Button>
        )
      })}
    </div>
  )
}
