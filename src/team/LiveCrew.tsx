import { ArrowUpRight, CornerDownRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Portrait } from '../workspace/Crew'
import { sessionCode } from '../../shared/sessionCode'
import { taskRole } from '../tasks/identity'
import { currentWork } from '../tasks/activity'
import type { Update } from './feed'
import './projectChat.css'

type Props = { open: (post: Update) => void }
export function OnShift({ rows, open, thread }: Props & { rows: Update[]; thread?: boolean }) {
  if (!rows.length) return null
  return (
    <div
      className="on-shift"
      role="region"
      data-thread={thread || undefined}
      aria-label={thread ? 'Active delivery sessions' : 'Active project sessions'}
    >
      {rows.map((row) => {
        const task = row.work!
        const activity = currentWork(task)
        return (
          <Button
            variant="ghost"
            key={row.id}
            onClick={() => open(row)}
            title={thread ? 'Open transcript · ' + task.title : task.title}
          >
            <span className="shift-avatar">
              <Portrait name={taskRole(task)} />
              <i />
            </span>
            <span className="min-w-0 text-left">
              <span className="flex items-center gap-2">
                <strong className="truncate">{row.author}</strong>
                <span className="truncate text-muted-foreground">
                  {thread ? sessionCode(task.id) : '#' + row.channel}
                </span>
              </span>
              <span className="block truncate text-muted-foreground">{activity.label}</span>
            </span>
            <ArrowUpRight className="ml-auto shrink-0" />
          </Button>
        )
      })}
    </div>
  )
}

export function QuotedNote({ note, open }: Props & { note: Update }) {
  return (
    <button type="button" className="quoted-note" onClick={() => open(note)}>
      <CornerDownRight size={13} />
      <strong>{note.author}</strong>
      <span className="truncate">{note.body}</span>
    </button>
  )
}
