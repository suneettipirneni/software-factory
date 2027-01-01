import { InlineExcerpt } from './InlineExcerpt'
import {
  ArrowUpRight,
  MessageCircleWarning,
  CornerDownRight,
  ChevronDown,
  MessagesSquare,
} from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button, Pressable } from '@/components/ui/button'
import { Portrait } from '../workspace/Crew'
import { sessionCode } from '../../shared/sessionCode'
import { taskRole } from '../tasks/identity'
import { WorkActivity } from './TypingIndicator'
import type { Update } from './feed'
import './projectChat.css'

type Props = { open: (post: Update) => void }
export function OnShift({
  rows,
  open,
  thread,
  messages,
}: Props & { rows: Update[]; thread?: boolean; messages?: Map<Update, Update> }) {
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
        const message = messages?.get(row)
        const kind = message?.reply?.type === 'note' ? message.reply.update.kind : undefined
        const needsInput = kind === 'blocker'
        return (
          <Button
            variant="ghost"
            key={row.id}
            data-update={kind}
            aria-label={
              needsInput
                ? row.author + ' ' + sessionCode(task.id) + ' · Needs input · ' + message?.body
                : undefined
            }
            onClick={() => open(message ?? row)}
            title={
              message
                ? 'Open update · ' + task.title + ' · #' + row.channel
                : thread
                  ? 'Open transcript · ' + task.title
                  : task.title
            }
          >
            <span className="shift-avatar">
              <Portrait name={taskRole(task)} />
              <i />
            </span>
            <span className="min-w-0 text-left">
              <span className="flex items-center gap-2">
                <strong className="truncate">{row.author}</strong>
                <span className="truncate text-muted-foreground">
                  {thread || message ? sessionCode(task.id) : '#' + row.channel}
                </span>
                {kind && (
                  <span className="shift-kind shrink-0">{needsInput ? 'Needs input' : kind}</span>
                )}
              </span>
              <span className="block truncate text-muted-foreground">
                {needsInput ? (
                  task.title
                ) : message ? (
                  '#' + row.channel
                ) : (
                  <WorkActivity task={task} name={row.author} />
                )}
              </span>
            </span>
            {needsInput ? (
              <MessageCircleWarning className="ml-auto shrink-0" />
            ) : (
              <ArrowUpRight className="ml-auto shrink-0" />
            )}
          </Button>
        )
      })}
    </div>
  )
}

export function QuotedNote({ note, open }: Props & { note: Update }) {
  return (
    <Pressable type="button" className="quoted-note" onClick={() => open(note)}>
      <CornerDownRight size={13} />
      <strong>{note.author}</strong>
      <span className="truncate">
        <InlineExcerpt text={note.body} />
      </span>
    </Pressable>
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
