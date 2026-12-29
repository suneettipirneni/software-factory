import { ArrowUpRight, CornerDownRight, ChevronDown, MessagesSquare } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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

export function NoteReplies({ replies, open }: Props & { replies?: Update[] }) {
  if (!replies?.length) return null
  const [first] = replies
  if (replies.length === 1)
    return (
      <Button
        variant="ghost"
        size="xs"
        className="note-jump"
        title={first.body}
        onClick={() => open(first)}
      >
        <CornerDownRight />
        <span className="truncate">
          {first.reply?.type === 'steering' ? 'Your answer' : 'Reply from ' + first.author}
        </span>
        <ArrowUpRight />
      </Button>
    )
  const names = [...new Set(replies.map((r) => r.author))]
  return (
    <Collapsible className="note-answers">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="xs" className="note-jump">
          <MessagesSquare />
          {replies.length} replies{' '}
          <span className="truncate text-muted-foreground">{names.join(', ')}</span>
          <ChevronDown />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-2 grid min-w-0 grid-cols-1 border-l pl-1">
          {replies.map((reply) => (
            <Button
              variant="ghost"
              size="xs"
              key={reply.id}
              className="note-answer"
              onClick={() => open(reply)}
            >
              {names.length > 1 ? (
                <strong className="max-w-[35%] shrink-0 truncate">{reply.author}</strong>
              ) : (
                <CornerDownRight />
              )}
              <span className="truncate text-muted-foreground">{reply.body}</span>
              <ArrowUpRight />
            </Button>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
