import { Button } from '@/components/ui/button'
import { Terminal } from 'lucide-react'
import { commandPhase, isTestCommand, currentWork } from '../tasks/activity'
import type { Task } from '../tasks/types'

export function WorkActivity({
  task,
  name,
  elapsed,
}: {
  task: Task
  name: string
  elapsed?: boolean
}) {
  const work = currentWork(task)
  if (work.typing) return <TypingIndicator name={name} session={task.id} />
  return (
    <>
      {work.label}
      {elapsed && work.elapsed ? ' · ' + work.elapsed : ''}
    </>
  )
}

export function TypingIndicator({ name, session }: { name: string; session?: number }) {
  return (
    <span
      role="status"
      data-typing-session={session}
      aria-label={name + ' is typing'}
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <svg
        className="team-typing"
        aria-hidden="true"
        width="22"
        height="14"
        viewBox="0 0 22 14"
        fill="currentColor"
      >
        <circle cx="4" cy="8" r="2" />
        <circle cx="11" cy="8" r="2" />
        <circle cx="18" cy="8" r="2" />
      </svg>
    </span>
  )
}

// Command output and arguments can contain private data. Keep them inside
// the transcript and project only observed activity into the channel.
export function ReplyActivity({ task, inspect }: { task: Task; inspect: () => void }) {
  const steps = task.entries.slice(task.base || 0).filter((e) => e.kind === 'tool')
  const last = steps.at(-1)
  if (!last) return null
  const phase = commandPhase(last)
  const label =
    phase === 'running'
      ? isTestCommand(last.text)
        ? 'Running tests'
        : 'Running a command'
      : phase === 'failed'
        ? 'Command failed'
        : steps.length === 1
          ? '1 command'
          : steps.length + ' commands'
  return (
    <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={inspect}>
      <Terminal />
      {label}
      <span className="sr-only"> · Open transcript</span>
    </Button>
  )
}
