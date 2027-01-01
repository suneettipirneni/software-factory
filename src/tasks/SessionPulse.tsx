import { ChangingText } from '@/components/ui/changing-text'
import {
  Archive,
  GitCompareArrows,
  CheckCheck,
  ClipboardCheck,
  FileQuestion,
  GitPullRequestDraft,
  Layers,
  ListChecks,
  MessageCircle,
  Play,
  Pause,
  TriangleAlert,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Task } from './types'

import { teamMatches, type TeamSession } from './teamSessions'
import { matches } from './filters'

const buckets = {
  All: Layers,
  Decisions: GitCompareArrows,
  Active: Play,
  Paused: Pause,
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
  Sessions: ['All', 'Active', 'Paused', 'Queued', 'Review', 'Failed'],
  'Needs review': ['All', 'Decisions', 'Open threads', 'Unchecked', 'Missing evidence'],
  History: ['All', 'Approved', 'With changes', 'Failed'],
} as const

export function SessionPulse({
  page,
  rows,
  filter,
  change,
  team = [],
  decisions = 0,
}: {
  team?: TeamSession[]
  decisions?: number
  page: string
  rows: Task[]
  filter: string
  change: (value: string) => void
}) {
  const options = groups[page as keyof typeof groups]
  const total = rows.length + decisions + team.length
  return (
    <div role="group" aria-label="Quick filters" className="session-pulse">
      {options.map((name) => {
        if (name === 'Decisions' && !decisions && filter !== 'Decisions') return null
        const Icon = buckets[name]
        const count =
          rows.filter((t) => matches(t, name)).length +
          team.filter((t) => teamMatches(t, name)).length +
          (name === 'All' || name === 'Decisions' ? decisions : 0)
        if (name === 'Paused' && !count && filter !== 'Paused') return null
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
            <i
              style={{
                opacity: page === 'Needs review' && filter !== name ? 0.16 : undefined,
                width: (total ? (count / total) * 100 : 0) + '%',
              }}
            />
          </Button>
        )
      })}
    </div>
  )
}
