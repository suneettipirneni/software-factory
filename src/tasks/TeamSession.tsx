import { useEffect, useState } from 'react'
import { ArrowUpRight, MessagesSquare, Users, X } from 'lucide-react'
import { TableRow, TableCell } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ComparisonGoal } from '../goals/ComparisonGoal'
import { sourcePosts } from '../goals/origins'
import { useBoard } from '../board/useBoard'
import { AssignedTeam } from '../team/AssignedTeam'
import { ProjectError, useProjectWork } from '../production/ProjectWork'
import type { TeamPost } from '../../shared/contracts'
import type { TeamSession } from './teamSessions'
import { colors, type Task } from './types'
import { duration } from './display'

function LiveDuration({ start, last }: { start: number; last: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const quiet = Math.floor((now - last) / 60000)
  return (
    <span className="tabular-nums">
      {duration(Math.max(0, Math.floor((now - start) / 1000)))}
      {quiet >= 2 && (
        <small className="block text-muted-foreground">Last update {quiet}m ago</small>
      )}
    </span>
  )
}

export function TeamRow({
  row,
  board = false,
  needle,
}: {
  row: TeamSession
  board?: boolean
  needle: string
}) {
  const { openSession } = useProjectWork()
  const open = () => openSession(row.ticket.id)
  const label = 'Open team session · ' + row.code + ' · ' + row.title
  const hit = needle && row.ticket.worklog?.findLast((r) => r.text.toLowerCase().includes(needle))
  const excerpt = hit && (
    <small className="work-match" title={hit.text}>
      <b>{hit.name}</b>
      <span className="truncate">
        {hit.text.slice(Math.max(0, hit.text.toLowerCase().indexOf(needle) - 20))}
      </span>
    </small>
  )
  if (board)
    return (
      <Button variant="outline" onClick={open} aria-label={label}>
        <small>
          {row.code} · {row.label}
        </small>
        {row.title}
        {excerpt}
        <small>
          {row.repo} · {row.status}
        </small>
      </Button>
    )
  const patch = row.ticket.result?.patch
  const files = patch?.match(/^diff --git /gm)?.length
  return (
    <TableRow className="row" onClick={open}>
      <TableCell>
        <div className="session-identity">
          <Users className="size-4 shrink-0 text-muted-foreground" />
          <Button variant="ghost" className="session-name" title={row.title} aria-label={label}>
            <strong>{row.title}</strong>
            <small className="queue-meta">
              {row.code}
              <span className="session-inline-agent"> · {row.label}</span> · {row.repo} · Team
            </small>
            {excerpt}
          </Button>
        </div>
      </TableCell>
      <TableCell>
        <div className="agent">
          <Users className="size-4 shrink-0" />
          <span title={row.members.map((p) => p.name).join(', ')}>{row.label}</span>
        </div>
      </TableCell>
      <TableCell>
        <Badge variant="secondary" className="status">
          <i style={{ background: colors[row.stage] }} />
          {row.status}
        </Badge>
      </TableCell>
      <TableCell>{files ? files + (files === 1 ? ' file' : ' files') : '—'}</TableCell>
      <TableCell
        title={
          row.active
            ? 'Elapsed since the first recorded update'
            : 'Time between first and latest recorded update'
        }
      >
        {row.active && row.createdAt ? (
          <LiveDuration
            start={row.createdAt}
            last={row.ticket.worklog?.at(-1)?.at ?? row.createdAt}
          />
        ) : (
          duration(row.seconds)
        )}
      </TableCell>
      <TableCell>
        <ArrowUpRight className="size-4 text-muted-foreground" />
      </TableCell>
    </TableRow>
  )
}

export function TeamInspector({
  row,
  posts,
  tasks,
  showPost,
  show,
  close,
}: {
  row: TeamSession
  posts: TeamPost[]
  tasks: Task[]
  showPost: (p: TeamPost) => void
  show: (t: Task) => void
  close: () => void
}) {
  const { openTicket, openSession } = useProjectWork()
  const planning = useBoard()
  const issue = planning.board?.issues.find((i) => i.ticket === row.ticket.id)
  const post = sourcePosts(row.ticket, posts, row.repo).at(-1)
  return (
    <section
      aria-label="Team session"
      className="flex h-full min-w-0 flex-col overflow-hidden bg-background"
    >
      <div className="flex flex-wrap items-center gap-1 border-b p-2">
        <strong className="mr-auto pl-1 text-xs">
          Session ·{' '}
          {issue ? (
            <button
              className="cursor-pointer underline-offset-2 hover:underline"
              onClick={() => planning.open(issue.id)}
            >
              {issue.id}
            </button>
          ) : (
            row.code
          )}
        </strong>
        {post && (
          <Button size="sm" variant="ghost" onClick={() => showPost(post)}>
            <MessagesSquare />
            Team chat
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => openTicket(row.ticket.id)}>
          Open goal
          <ArrowUpRight />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Close team session" onClick={close}>
          <X />
        </Button>
      </div>
      <div className="min-w-0 flex-1 overflow-auto">
        <div className="px-4 pt-2">
          <AssignedTeam crew={row.ticket.crew} active={row.ticket.turn?.agents} />
        </div>
        <ProjectError />
        <ComparisonGoal
          ticket={row.ticket}
          posts={posts}
          showPost={showPost}
          tasks={tasks}
          show={show}
          pick={openSession}
        />
      </div>
    </section>
  )
}
