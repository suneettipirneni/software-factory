import { useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import { recipientTransition, type Recipient } from './sessionReplies'
import { ChevronDown, Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { sessionCode } from '../../shared/sessionCode'
import { canGuide } from '../transcript/steeringDelivery'
import { useLiveSteering, usePendingRecipient } from '../transcript/useSteering'
import type { Task } from '../tasks/types'

type Props = { draft: string; sent: (text: string) => void }

function label(t: Task) {
  return (t.profile || 'Codex') + ' · ' + sessionCode(t.id)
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
              <span className="truncate">{task ? label(task) : 'Choose session'}</span>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="max-w-[min(22rem,90vw)]">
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
                  <span className="grid min-w-0 text-xs">
                    <span className="truncate font-medium">{label(t)}</span>
                    <span className="truncate text-muted-foreground">{t.title}</span>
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

function Send({ task, draft, sent, showName }: Props & { task: Task; showName: boolean }) {
  const { deliver, pending } = useLiveSteering(
    task,
    (text) => {
      if (draft === text) sent(text.trim())
    },
    'team',
    draft,
  )
  if (!canGuide(task)) return null
  const author = task.profile || 'Codex'
  const target = author + ' · ' + sessionCode(task.id)
  const other = pending?.owner === 'inspector'
  const phase = pending?.phase ?? 'ready'
  const retry = pending?.phase === 'uncertain' && !other
  const waiting = phase === 'sending'
  const status = {
    ready: 'Post stays local.',
    sending: other ? 'Inspector is sending…' : 'Awaiting confirmation…',
    uncertain: other ? 'Retry in the inspector.' : 'Delivery unconfirmed.',
  }
  return (
    <>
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
        variant="secondary"
        size="xs"
        title={retry ? pending.text : other ? status[phase] : 'Send this draft to ' + target}
        disabled={other || waiting || (!retry && !draft.trim())}
        onClick={() => void deliver(retry ? pending.text : draft)}
      >
        {waiting ? <Spinner aria-hidden /> : <Signpost />}
        {waiting && !other ? 'Sending…' : retry ? 'Retry guidance' : 'Steer session'}
      </Button>
      {retry && (
        <span className="min-w-0 basis-full truncate" title={pending.text}>
          Retry sends “{pending.text}”
        </span>
      )}
    </>
  )
}
