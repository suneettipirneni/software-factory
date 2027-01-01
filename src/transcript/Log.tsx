import { latestWindow, moveWindow } from './messageWindow'
import { locateReply, type TranscriptJump } from '../team/transcriptJump'
import type { StickToBottomContext } from 'use-stick-to-bottom'
import { toast } from 'sonner'
import { StageAssignment } from '../goals/StageAssignment'
import { ArtifactFile } from './ArtifactFile'
import { Handoff } from './Handoff'
import type { Assignment } from '../goals/assignment'
import { DelegationCard } from '../team/DelegationCard'
import type { TeamUpdate } from '../../shared/teamUpdate'
import { taskRole } from '../tasks/identity'
import { Portrait } from '../workspace/Crew'
import { memo, useLayoutEffect, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import {
  ArrowRightLeft,
  CircleDashed,
  CircleCheck,
  CornerUpRight,
  Quote,
  ChevronDown,
  Copy,
  Lightbulb,
  MessagesSquare,
  TriangleAlert,
  Unplug,
} from 'lucide-react'
import { motion } from 'motion/react'
import { Trace } from './Trace'
import { Diff } from './Diff'
import { copy } from './copy'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import {
  Message,
  MessageContent,
  MessageResponse,
  MessageActions,
  MessageAction,
} from '@/components/ai-elements/message'

import { LearnedLessonNotice } from '../team/LearnedLessonNotice'
import { RunStatus } from './RunStatus'

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import type { Task, Entry } from '../tasks/types'
import { Mark } from '../ui'
const animation = {
  animation: 'fadeIn',
  sep: 'word',
  duration: 170,
  stagger: 12,
  maxBacklogMs: 240,
} as const
const components = { img: ({ alt }: { alt?: string }) => <span>{alt}</span> }
const noteKinds = {
  reaction: { label: 'Reaction', icon: MessagesSquare },
  social: { label: 'Reply', icon: MessagesSquare },
  progress: { label: 'Progress', icon: CircleDashed },
  finding: { label: 'Finding', icon: Lightbulb },
  blocker: { label: 'Blocker', icon: TriangleAlert },
  handoff: { label: 'Handoff', icon: ArrowRightLeft },
}

function TeamNote({
  update,
  task,
  discussTask,
}: {
  update: TeamUpdate
  task: Task
  discussTask?: (task: Task) => void
}) {
  const answered =
    update.kind === 'blocker' &&
    task.entries.some((e) => e.kind === 'user' && e.steeringId && e.blockerId === update.id)
  const { label, icon: Icon } = answered
    ? { label: 'Blocker answered', icon: CircleCheck }
    : noteKinds[update.kind]
  const time = new Date(update.created)
  const inScope =
    task.source === 'Codex' && task.job && update.repo === task.repo && update.source === task.id
  return (
    <article
      className="transcript-note"
      data-kind={update.kind}
      data-answered={answered || undefined}
      aria-label={'Team ' + label.toLowerCase() + ' from ' + update.author}
    >
      <div className="transcript-note-by">
        <Portrait name={taskRole(task)} />
        <strong className="truncate" title={update.author}>
          {update.author}
        </strong>
        {Number.isFinite(time.getTime()) && (
          <time dateTime={time.toISOString()} title={time.toLocaleString()}>
            {time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </time>
        )}
        <MessageAction size="icon-xs" tooltip="Copy team update" onClick={() => copy(update.body)}>
          <Copy />
        </MessageAction>
      </div>
      <p>{update.body}</p>
      <div className="transcript-note-meta">
        <span>
          <Icon aria-hidden />
          {label}
        </span>
        {inScope && discussTask ? (
          <Button
            variant="ghost"
            size="xs"
            aria-label="Open team thread"
            onClick={() => discussTask(task)}
          >
            <MessagesSquare /> Team thread
          </Button>
        ) : (
          <span>
            <MessagesSquare aria-hidden />
            Team update
          </span>
        )}
      </div>
    </article>
  )
}

const Turn = memo(function Turn({
  entry,
  taskAgent,
  incoming,
  quote,
  search,
  showAuthor,
  assignment,
}: {
  entry: Entry
  taskAgent: Task['agent']
  incoming: boolean
  quote?: (s: string) => void
  search: boolean
  showAuthor: boolean
  assignment?: Assignment
}) {
  const { kind, text } = entry
  const hasMore = text.length > 360 && !search
  const previewLength =
    assignment || (text.startsWith('Work as the ') && text.includes('Task\n')) ? 0 : 240
  const brief = assignment ? (
    <div className="grid gap-1" aria-label="Assignment overview">
      <span className="text-xs font-medium text-primary">
        {assignment.role} · Cycle {assignment.cycle} · {assignment.checks}{' '}
        {assignment.checks === 1 ? 'check' : 'checks'}
      </span>
      {assignment.duty ? (
        <StageAssignment duty={assignment.duty} checks={assignment.originalChecks} />
      ) : (
        <span className="line-clamp-3">{assignment.objective}</span>
      )}
    </div>
  ) : previewLength ? (
    text.slice(0, previewLength)
  ) : (
    text.split('Task\n')[1].split('\n')[0]
  )
  const reduce = useReducedMotion()
  const [expanded, expand] = useState(false)
  const [recent, setRecent] = useState(incoming)
  // Completed Codex items can arrive in a single chunk. Streamdown owns word
  // animation, then switches back to its static parser for archived responses.
  useEffect(() => {
    if (recent) {
      const t = setTimeout(() => setRecent(false), 650)
      return () => clearTimeout(t)
    }
  }, [recent])
  const streaming = !!entry.streaming || recent
  if (kind === 'diff') return <Diff entry={entry} preview={!search} />
  if (kind === 'status' && entry.reconnecting)
    return (
      <Alert role="status" className="text-xs">
        <Unplug className="text-amber-300" />
        <AlertTitle>Connection interrupted</AlertTitle>
        <AlertDescription className="text-xs leading-relaxed">{text}</AlertDescription>
      </Alert>
    )
  if (kind === 'status')
    return (
      <Alert>
        <AlertDescription>{text}</AlertDescription>
      </Alert>
    )
  if (kind === 'user')
    return (
      <Message from="user">
        <MessageContent className="gap-1">
          {entry.steeringId && (
            <div className="flex items-center gap-1 text-xs font-medium text-primary">
              <CornerUpRight aria-hidden className="size-3.5" />
              {entry.blockerId ? 'Blocker answered by you' : 'Steered by you'}
            </div>
          )}
          <Collapsible open={expanded} onOpenChange={expand}>
            <div className="prompt">
              {hasMore ? brief : text}
              {hasMore && !expanded && previewLength > 0 && '…'}
            </div>
            {hasMore && (
              <>
                <CollapsibleContent className="prompt">
                  {text.slice(previewLength)}
                </CollapsibleContent>
                <CollapsibleTrigger className="more-prompt">
                  {expanded ? 'Show less' : 'Full prompt'}
                  <ChevronDown />
                </CollapsibleTrigger>
              </>
            )}
          </Collapsible>
        </MessageContent>
        <MessageActions className="prompt-tools">
          <MessageAction tooltip="Copy prompt" onClick={() => copy(text)}>
            <Copy />
          </MessageAction>
        </MessageActions>
      </Message>
    )
  const time = entry.time?.includes('T')
    ? new Date(entry.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : entry.time
  return (
    <Message from="assistant" title={taskAgent === 'Codex' ? time : undefined}>
      {showAuthor && taskAgent !== 'Codex' && (
        <div className="by">
          <Mark agent={taskAgent} />
          {taskAgent}
          <time>{time}</time>
        </div>
      )}
      <MessageContent className="prose-text">
        <MessageResponse
          mode={streaming ? 'streaming' : 'static'}
          animated={!reduce && streaming ? animation : false}
          isAnimating={streaming}
          components={components}
        >
          {text}
        </MessageResponse>
      </MessageContent>
      <MessageActions className="message-tools">
        <MessageAction label="Copy message" onClick={() => copy(text)}>
          <Copy />
        </MessageAction>
        {quote && (
          <MessageAction tooltip="Quote in reply" onClick={() => quote(text)}>
            <Quote />
          </MessageAction>
        )}
      </MessageActions>
    </Message>
  )
})
export function Log({
  jump,
  handled,
  tasks,
  assignment,
  reviewBrief,
  openSourceMessage,
  task,
  query,
  quote,
  openTask,
  discussTask,
}: {
  jump?: TranscriptJump
  handled?: (jump: TranscriptJump) => void
  tasks?: Task[]
  assignment?: Assignment
  reviewBrief?: React.ReactNode
  task: Task
  query: string
  openTask: (id: number) => void
  discussTask?: (task: Task) => void
  openSourceMessage?: () => void
  quote?: (text: string) => void
}) {
  const reduce = useReducedMotion()
  const [view, setView] = useState(() => latestWindow(task.entries.length))
  const conversation = useRef<StickToBottomContext>(null)
  const destination = jump && locateReply(task, jump)
  const indexToFocus = destination?.phase === 'found' ? destination.index : undefined
  const initial = useRef(task.entries.length)
  const needle = query.toLowerCase()
  const entries = needle
    ? task.entries.filter((e) => {
        const update = e.teamUpdate
        const text = update ? `Team ${update.kind} ${update.author} ${update.body}` : e.text
        return (text + ' ' + (e.detail || '')).toLowerCase().includes(needle)
      })
    : task.entries
  const length = entries.length
  const current =
    indexToFocus === undefined
      ? view
      : moveWindow(view, length, { type: 'jump', index: indexToFocus })
  const begin = Math.min(current.start, latestWindow(length).start)
  const end = current.phase === 'history' ? Math.min(current.end, length) : length
  const historical = end < length
  const tailFrame = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (!jump) return
    if (tailFrame.current !== undefined) cancelAnimationFrame(tailFrame.current)
    const frame = requestAnimationFrame(() => {
      const context = conversation.current
      const scroll = context?.scrollRef.current
      // Motion retains its ref on mounted turns, including a second jump
      // in the same inspector. Resolve the currently marked turn in this log.
      const node = scroll?.querySelector<HTMLElement>('[data-jump-target]')
      if (indexToFocus === undefined || !node || !context || !scroll) {
        toast.info('The original message is unavailable. Showing the session transcript.')
      } else {
        setView((previous) => moveWindow(previous, length, { type: 'jump', index: indexToFocus }))
        node.tabIndex = -1
        node.addEventListener('blur', () => node.removeAttribute('tabindex'), { once: true })
        context.stopScroll()
        node.focus({ preventScroll: true })
        const box = node.getBoundingClientRect()
        const offset = Math.max(24, (scroll.clientHeight - box.height) / 2)
        scroll.scrollTop += box.top - scroll.getBoundingClientRect().top - offset
      }
      handled?.(jump)
    })
    return () => cancelAnimationFrame(frame)
  }, [jump, handled, indexToFocus, length])

  const blocks: { index: number; entries: Entry[] }[] = []
  for (let i = begin; i < end; i++) {
    const e = entries[i]
    const last = blocks.at(-1)
    if (e.kind === 'tool' && last?.entries[0].kind === 'tool') last.entries.push(e)
    else blocks.push({ index: i, entries: [e] })
  }
  return (
    <Conversation
      contextRef={conversation}
      className="log"
      initial={indexToFocus === undefined ? 'instant' : false}
      resize={reduce ? 'instant' : 'smooth'}
    >
      <ConversationContent className="gap-4">
        {task.delegation && task.delegation.repo === task.repo && !query && (
          <DelegationCard
            source={task.delegation}
            recipient={task.profile}
            open={openSourceMessage}
          />
        )}
        {!query && task.handoff && (
          <Handoff tasks={tasks ?? []} task={task} assignment={assignment} openTask={openTask} />
        )}
        {!query && reviewBrief}
        {begin > 0 && (
          <Button
            variant="outline"
            onClick={() =>
              setView(moveWindow({ ...current, start: begin }, length, { type: 'older' }))
            }
          >
            Show older messages
          </Button>
        )}
        {blocks.map(({ index, entries: group }) => {
          const entry = group[0]
          const incoming = !query && index >= initial.current
          return (
            <motion.div
              data-jump-target={index === indexToFocus || undefined}
              className={'turn turn-' + entry.kind}
              key={entry.teamUpdate?.id ?? index}
              initial={incoming && !reduce ? { opacity: 0, y: 5 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
            >
              {entry.kind === 'tool' ? (
                <Trace entries={group} search={!!query} />
              ) : entry.artifact ? (
                <ArtifactFile file={entry.artifact} task={task} />
              ) : entry.kind === 'status' && entry.teamUpdate ? (
                <TeamNote update={entry.teamUpdate} task={task} discussTask={discussTask} />
              ) : (
                <Turn
                  assignment={index === 0 && !query ? assignment : undefined}
                  incoming={incoming}
                  entry={entry}
                  taskAgent={entry.agent || task.agent}
                  quote={quote}
                  search={!!query}
                  showAuthor={
                    index === begin ||
                    entries[index - 1]?.kind === 'user' ||
                    !!entries[index - 1]?.teamUpdate ||
                    !!query
                  }
                />
              )}
            </motion.div>
          )
        })}
        {query && !entries.length && <p>No matching messages.</p>}
        {historical && (
          <Button
            variant="outline"
            onClick={() => setView(moveWindow(current, length, { type: 'newer' }))}
          >
            Show newer messages
          </Button>
        )}
        {!historical && !query && !entries.at(-1)?.reconnecting && (
          <>
            <LearnedLessonNotice task={task} />
            <RunStatus task={task} />
          </>
        )}
      </ConversationContent>
      {historical ? (
        <Button
          size="sm"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow-sm"
          onClick={() => {
            setView(latestWindow(length))
            tailFrame.current = requestAnimationFrame(
              () => void conversation.current?.scrollToBottom('instant'),
            )
          }}
        >
          Latest
        </Button>
      ) : (
        <ConversationScrollButton aria-label="Latest" title="Latest" />
      )}
    </Conversation>
  )
}
