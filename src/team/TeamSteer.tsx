import { useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import { recipientTransition, type Recipient } from './sessionReplies'
import { ChevronDown, Signpost, MessageCircleWarning, Reply, X } from 'lucide-react'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { sessionCode } from '../../shared/sessionCode'
import { canGuide } from '../transcript/steeringDelivery'
import { useLiveSteering, usePendingRecipient } from '../transcript/useSteering'
import type { Task } from '../tasks/types'

import { answerTransition, pendingBlocker, type Answer } from './blockerAnswer'
import type { Update } from './feed'

type Props = { rows: Update[]; draft: string; sent: (text: string) => void }

function label(t: Task) {
  return (t.profile || 'Codex') + ' · ' + sessionCode(t.id)
}

function RecipientName({ task }: { task: Task }) {
  return (
    <>
      <bdi className="truncate">{task.profile || 'Codex'}</bdi>
      <span aria-hidden>·</span>
      <span className="shrink-0 font-mono text-[11px]" data-session-code>
        {sessionCode(task.id)}
      </span>
    </>
  )
}

export function TeamSteer({ tasks, ...props }: Props & { tasks: Task[] }) {
  const jobs = tasks.map((t) => t.job!)
  const pending = usePendingRecipient(jobs)
  // A restored draft can belong to a turn that ended while away.
  const [prior, setRecipient] = useState<Recipient>({ phase: props.draft ? 'choose' : 'initial' })
  const state = recipientTransition(
    prior,
    pending ? { type: 'select', jobs, job: pending } : { type: 'observe', jobs },
  )
  if (state !== prior) setRecipient(state)
  if (!tasks.length) return null
  const task = state.phase === 'selected' ? tasks.find((t) => t.job === state.job) : undefined
  const picker = tasks.length > 1 || !task
  return (
    <div className="team-direction flex-wrap">
      {picker && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-label={'Guidance recipient, ' + (task ? label(task) : 'Choose session')}
              className="min-w-0 max-w-full text-xs"
              title={task?.title}
              disabled={!!pending}
            >
              {task ? <RecipientName task={task} /> : 'Choose session'}
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-[min(22rem,90vw)]">
            <DropdownMenuRadioGroup
              value={task?.job ?? ''}
              onValueChange={(job) =>
                setRecipient((s) => recipientTransition(s, { type: 'select', jobs, job }))
              }
            >
              {tasks.map((t) => (
                <DropdownMenuRadioItem
                  key={t.job}
                  value={t.job!}
                  textValue={label(t) + ' ' + t.title}
                >
                  <span className="grid min-w-0 flex-1 text-xs">
                    <span className="flex items-baseline gap-1 font-medium">
                      <RecipientName task={t} />
                    </span>
                    <bdi className="line-clamp-2 wrap-anywhere text-muted-foreground">
                      {t.title}
                    </bdi>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {task ? (
        <Send key={task.job} task={task} showName={!picker} {...props} />
      ) : (
        <span role="status" className="min-w-28 flex-1 leading-snug">
          {state.phase === 'lost'
            ? 'Previous session unavailable. Choose again.'
            : 'Choose who to steer. Post stays local.'}
        </span>
      )}
    </div>
  )
}

function Send({ task, rows, draft, sent, showName }: Props & { task: Task; showName: boolean }) {
  const { deliver, pending } = useLiveSteering(
    task,
    (text) => {
      if (draft === text) sent(text.trim())
    },
    'team',
    draft,
  )
  const question = pendingBlocker(task, rows)
  const [last, select] = useState<Answer>({ phase: 'idle' })
  const answered =
    last.phase === 'answering' &&
    rows.some(
      (p) =>
        p.reply?.type === 'note' &&
        p.reply.update.job === task.job &&
        p.reply.update.id === last.id &&
        p.reply.answeredBy,
    )
  const mode = answerTransition(last, { type: 'observe', id: question?.id, answered })
  if (mode !== last) select(mode)
  if (!canGuide(task)) return null
  const author = task.profile || 'Codex'
  const target = author + ' · ' + sessionCode(task.id)
  const other = pending?.owner === 'inspector'
  const phase = pending?.phase ?? 'ready'
  const retry = pending?.phase === 'uncertain' && !other
  const waiting = phase === 'sending'
  const answering = mode.phase === 'answering'
  const stale = mode.phase === 'changed'
  async function submit() {
    const id = retry ? pending?.blockerId : mode.phase === 'answering' ? mode.id : undefined
    if (await deliver(retry ? pending!.text : draft, id)) select({ phase: 'idle' })
  }
  const status = {
    ready: answering ? 'Enter posts locally.' : 'Post stays local.',
    sending: other ? 'Inspector is sending…' : 'Awaiting confirmation…',
    uncertain: other ? 'Retry in the inspector.' : 'Delivery unconfirmed.',
  }
  return (
    <>
      {!pending && (question || stale) && (
        <div className="team-blocker">
          <MessageCircleWarning aria-hidden className="size-4 shrink-0" />
          <span role="status" className="min-w-0 flex-1">
            <strong>
              {stale
                ? 'Blocker changed · Draft kept'
                : answering
                  ? 'Answering ' + author
                  : author + ' needs input'}
            </strong>
            {question && (
              <span title={question.body} className="line-clamp-2 wrap-anywhere text-foreground">
                {question.body}
              </span>
            )}
          </span>
          {!answering && question && (
            <Button
              size="xs"
              type="button"
              variant="outline"
              onClick={() => select(answerTransition(mode, { type: 'choose', id: question.id }))}
            >
              <Reply />
              Reply to blocker
            </Button>
          )}
          {(answering || stale) && (
            <Button
              variant="ghost"
              type="button"
              title="Cancel blocker reply"
              aria-label="Cancel blocker reply"
              size="icon-xs"
              onClick={() => select(answerTransition(mode, { type: 'cancel' }))}
            >
              <X />
            </Button>
          )}
        </div>
      )}
      <span role="status" className="min-w-24 flex-1 leading-snug">
        {showName && (
          <span className="flex items-baseline gap-1" title={target}>
            <strong className="truncate font-medium text-foreground">{author}</strong>
            <span className="shrink-0 font-mono text-[11px]">{sessionCode(task.id)}</span>
          </span>
        )}
        <span className={phase === 'uncertain' ? 'text-amber-300' : undefined}>
          {status[phase]}
        </span>
      </span>
      <Button
        type="button"
        variant={answering ? 'default' : 'secondary'}
        size="xs"
        title={retry ? pending.text : other ? status[phase] : 'Send this draft to ' + target}
        disabled={other || waiting || (!retry && (stale || !draft.trim()))}
        onClick={() => void submit()}
      >
        {waiting ? <Spinner aria-hidden /> : <Signpost />}
        {waiting && !other
          ? 'Sending…'
          : retry
            ? pending.blockerId
              ? 'Retry answer'
              : 'Retry guidance'
            : answering
              ? 'Answer blocker'
              : 'Steer session'}
      </Button>
      {retry && (
        <Collapsible className="min-w-0 basis-full">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="group w-full justify-start">
              <ChevronDown className="-rotate-90 motion-safe:transition-transform group-aria-expanded:rotate-0" />
              Original guidance
              <span className="truncate font-normal text-muted-foreground group-aria-expanded:hidden">
                {pending.text}
              </span>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <blockquote
              tabIndex={0}
              className="my-1 max-h-[18dvh] overflow-auto border-l-2 px-2 whitespace-pre-wrap wrap-anywhere text-foreground"
            >
              {pending.text}
            </blockquote>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  )
}
