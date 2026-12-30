import { ChangingText } from '@/components/ui/changing-text'
import { useState } from 'react'
import { ChevronDown, Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { duration, outcome } from '../tasks/display'
import { taskName } from '../tasks/identity'
import type { Task } from '../tasks/types'
import { attention, sequence, workload, type Zone } from './floorView'
import { points } from './markers'

export function Workload({
  tasks,
  friction,
  select,
}: {
  tasks: Task[]
  friction: number
  select: (zone: Zone, worker?: number) => void
}) {
  const [onlyPending, setOnlyPending] = useState(false)
  const now = Date.now()
  const { active, queued, pending } = workload(tasks, now)
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) setOnlyPending(false)
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="workload-trigger"
          title="Inspect workload by phase"
        >
          <span>
            <b>
              <ChangingText>{active}</ChangingText>
            </b>{' '}
            active
          </span>
          <span>
            <b>
              <ChangingText>{queued}</ChangingText>
            </b>{' '}
            queued
          </span>
          <span data-alert={pending.length > 0}>
            <b>
              <ChangingText>{pending.length}</ChangingText>
            </b>{' '}
            {pending.length === 1 ? 'needs' : 'need'} attention
          </span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="floor-workload" aria-label="Workload by phase">
        <DropdownMenuCheckboxItem
          checked={onlyPending}
          onCheckedChange={(value) => setOnlyPending(value === true)}
          onSelect={(e) => e.preventDefault()}
        >
          Needs attention only
        </DropdownMenuCheckboxItem>
        {onlyPending && !pending.length && (
          <p role="status" className="px-2 py-4 text-xs text-muted-foreground">
            No sessions need attention
          </p>
        )}
        {sequence.map((zone) => {
          const point = points.find((p) => p.stage === zone)!
          const rows = (onlyPending ? pending : tasks).filter((t) => t.stage === zone)
          if (onlyPending && !rows.length) return null
          const count = zone === 'Friction' ? friction : rows.length
          return (
            <div key={zone}>
              <DropdownMenuItem
                className="workload-zone"
                onSelect={() => select(zone, onlyPending ? rows[0].id : undefined)}
              >
                <point.icon />
                {zone}
                <span className="ml-auto">{count}</span>
                <Crosshair />
              </DropdownMenuItem>
              {rows.map((t) => {
                const reason = attention(t, now)
                return (
                  <DropdownMenuItem
                    key={t.id}
                    textValue={taskName(t) + ' ' + t.title}
                    onSelect={() => select(zone, t.id)}
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate">{t.title}</strong>
                      <small className="block truncate">
                        {taskName(t)} · {t.repo}
                      </small>
                    </span>
                    <span className="text-right">
                      <small data-alert={!!reason}>
                        {reason || (t.snooze && t.snooze > now ? 'Snoozed' : outcome(t))}
                      </small>
                      <small className="block font-mono">{duration(t.seconds)}</small>
                    </span>
                  </DropdownMenuItem>
                )
              })}
            </div>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
