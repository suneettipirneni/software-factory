import { WorkBot } from './WorkBot'
import { useEffect, useState } from 'react'
import type { Ticket } from '../../shared/production/contracts'
import { readingNow, sessionSteps } from './traceSteps'
import { ChatTrace } from './ChatTrace'
import { currentWork } from '../tasks/activity'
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
  return <ChatTrace steps={sessionSteps(task)} inspect={inspect} />
}

export function ComposerPresence({
  ticket,
  speaker,
  task,
  streaming,
}: {
  ticket?: Ticket
  speaker?: string
  task?: Task
  streaming: boolean
}) {
  const [, refresh] = useState(0)
  const read = readingNow(ticket, Date.now())
  const expires = read?.expires
  useEffect(() => {
    if (!expires) return
    const timer = setTimeout(() => refresh((x) => x + 1), Math.max(0, expires - Date.now()) + 1)
    return () => clearTimeout(timer)
  }, [expires])
  const state =
    speaker && streaming
      ? 'typing'
      : read
        ? 'reading'
        : speaker && task?.following
          ? 'working'
          : speaker && !task
            ? 'waiting'
            : undefined
  const name = state === 'reading' ? read?.name : speaker
  if (!name || !state) return null
  const verb = {
    typing: ' is typing',
    reading: ' is reading the channel',
    working: ' is working',
    waiting: '',
  }[state]
  const prefix = state === 'waiting' ? 'Waiting for ' : ''
  return (
    <div
      className="mx-4 mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:mx-6"
      role="status"
      data-presence={state}
      data-presence-session={state === 'typing' || state === 'working' ? task?.id : undefined}
      aria-label={prefix + name + verb}
    >
      {state !== 'waiting' ? <WorkBot mode={state} /> : <span aria-hidden="true">···</span>}
      <span className="truncate">
        {prefix}
        <strong className="font-medium text-foreground">{name}</strong>
        {verb}
      </span>
    </div>
  )
}
