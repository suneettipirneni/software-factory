import { sessionCode } from '../../shared/sessionCode.ts'
import { GitPullRequestArrow, LockKeyhole, CheckCircle2 } from 'lucide-react'
import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Menu } from '../ui'
import type { Task } from '../tasks/types'
import { approved, blockers } from '../../shared/deliveries'
import './deliveries.css'

type Option = { id: number; title: string }
export function DependencyPicker({
  row,
  options,
  change,
}: {
  row: Option & { requires?: number[] }
  options: Option[]
  change: (ids: number[]) => void
}) {
  const ids = row.requires || []
  if (options.length < 2) return null
  return (
    <Menu
      label={'Dependencies for ' + row.title}
      trigger={
        <>
          <GitPullRequestArrow />
          {ids.length ? 'Depends on ' + ids.length : 'Dependencies'}
        </>
      }
      chevron
    >
      {options
        .filter((t) => row.id !== t.id)
        .map((t) => (
          <DropdownMenuCheckboxItem
            key={t.id}
            checked={ids.includes(t.id)}
            onCheckedChange={(on) => change(on ? [...ids, t.id] : ids.filter((id) => id !== t.id))}
          >
            <span className="max-w-60 truncate">
              {t.title || 'Untitled'} · {t.id}
            </span>
          </DropdownMenuCheckboxItem>
        ))}
    </Menu>
  )
}

export function DependencyLinks({
  task,
  tasks,
  open,
}: {
  task: Task
  tasks: Task[]
  open: (id: number) => void
}) {
  if (!task.requires?.length) return null
  const pending = blockers(task, tasks)
  const ids = new Set([...task.requires, ...pending])
  return (
    <div className="dependency-links">
      {Array.from(ids, (id) => {
        const parent = tasks.find((t) => t.id === id)
        const ok = parent && approved(parent)
        return (
          <Button
            variant="ghost"
            key={id}
            size="sm"
            data-ready={!!ok}
            disabled={!parent}
            onClick={() => open(id)}
          >
            {ok ? <CheckCircle2 /> : <LockKeyhole />}
            <span className="truncate">
              {ok ? 'Approved' : 'Waiting for'} {sessionCode(id)} · {parent?.title || 'Missing delivery'}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
