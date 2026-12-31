import type { ThreadContext } from './threadAsk'
import { useReducer, useState } from 'react'
import { ArrowLeftRight, Play, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { RecordItem } from '../../shared/contracts'
import type { Pipeline } from '../../shared/pipelines'
import { Choice, Dialog } from '../ui'
import { SpeakingOrder } from './SpeakingOrder'
import { configuredPlan, initialSettings, settingsTransition } from './speakerSettings'
import { pairLimits, proposePair, proposeTeam, type Plan } from './discussion'

type Props = {
  agents: RecordItem[]
  pipelines: Pipeline[]
  first?: string
  channel: string
  checkout?: string
  replies?: string
  context?: ThreadContext
  changed?: boolean
  topic: string
  setTopic: (s: string) => void
  close: () => void
  run: (plan: Plan) => void
}

export function DiscussionSetup({
  agents,
  pipelines,
  first,
  channel,
  checkout,
  topic,
  replies,
  context,
  changed,
  setTopic,
  close,
  run,
}: Props) {
  const existing = replies !== undefined
  const [selection, select] = useState('pair')
  const [settings, edit] = useReducer(settingsTransition, initialSettings)
  const editing = settings.phase === 'editing'
  const [lead, assign] = useState(() => {
    const mentioned = agents.filter((a) => a.name === first)
    if (first) return mentioned.length === 1 ? mentioned[0].id : ''
    return (agents.find((a) => a.id === 'build') || agents[0])?.id || ''
  })
  const [peer, pair] = useState(
    () =>
      (agents.find((a) => a.id === 'review' && a.id !== lead) || agents.find((a) => a.id !== lead))
        ?.id || '',
  )
  const [rounds, count] = useState('Automatic')
  const [budget, limit] = useState<number | null>(null)
  const manual = selection === 'pair'
  const saved = pipelines.find((p) => 'team-' + p.id === selection)
  const proposal = manual
    ? proposePair(agents, lead, peer, rounds, 'id')
    : proposeTeam(saved, agents, budget)
  const { plan, error } = proposal
  const ready = plan && configuredPlan(plan, settings)
  return (
    <Dialog wide title={existing ? 'Discuss thread' : 'Start discussion'} close={close}>
      <div className="discussion-setup flex min-h-0 min-w-0 flex-col">
        <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto px-1 pt-1 pb-3">
          <Field>
            <FieldLabel htmlFor="discussion-topic">Topic in #{channel}</FieldLabel>
            <Textarea
              id="discussion-topic"
              aria-label="Discussion topic"
              placeholder="What should the team decide?"
              value={existing ? [topic, replies].filter(Boolean).join('\n\n') : topic}
              readOnly={existing}
              className={existing ? 'max-h-44 overflow-auto' : ''}
              onChange={(e) => setTopic(e.target.value)}
              maxLength={9000}
            />
            {changed ? (
              <p role="alert">
                The thread changed. Reopen the discussion to review the latest messages.
              </p>
            ) : context?.phase === 'unavailable' ? (
              <p role="alert">{context.reason}</p>
            ) : (
              context && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    Replies stay in this thread · {context.brief.messages.length} messages included
                  </summary>
                  {context.brief.messages.map((m) => (
                    <div key={m.id} className="p-1 wrap-anywhere">
                      <strong>
                        {m.author}
                        {m.id === context.brief.focus ? ' · Replying to' : ''}
                      </strong>{' '}
                      {m.body}
                      {m.clipped ? '…' : ''}
                    </div>
                  ))}
                </details>
              )
            )}
            {existing && (
              <p className="text-xs text-muted-foreground">
                The original message and up to 24,000 characters of recent replies will guide the
                discussion. Agents reply in this thread. Unsent drafts stay private.
              </p>
            )}
          </Field>
          <fieldset disabled={editing} className="grid min-w-0 grid-cols-1 gap-3">
            {(pipelines.length > 0 || !manual) && (
              <Field>
                <FieldLabel htmlFor="discussion-team">Discussion team</FieldLabel>
                <Select
                  value={selection}
                  onValueChange={(value) => {
                    select(value)
                    limit(null)
                  }}
                >
                  <SelectTrigger
                    className="w-full"
                    id="discussion-team"
                    aria-label="Discussion team"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="pair">Choose two profiles</SelectItem>
                      {pipelines.map((p) => (
                        <SelectItem key={p.id} value={'team-' + p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
            {manual && (
              <div className="discussion-pair">
                <SpeakerSelect label="First speaker" value={lead} change={assign} agents={agents} />
                <Button
                  size="icon-sm"
                  variant="outline"
                  title="Swap speakers"
                  aria-label="Swap speakers"
                  disabled={!lead || !peer || lead === peer}
                  onClick={() => {
                    assign(peer)
                    pair(lead)
                  }}
                >
                  <ArrowLeftRight />
                </Button>
                <SpeakerSelect label="Partner" value={peer} change={pair} agents={agents} />
              </div>
            )}
          </fieldset>
          {plan && (
            <div className="discussion-order">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
                <span className="font-medium">Speaking order</span>
                <fieldset
                  disabled={editing}
                  className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground"
                >
                  Turn limit
                  <Choice
                    label="Turn limit"
                    value={plan.limit === null ? 'Automatic' : String(plan.limit)}
                    options={
                      manual
                        ? pairLimits
                        : ['Automatic', ...plan.speakers.slice(1).map((_, i) => String(i + 2))]
                    }
                    onChange={manual ? count : (v) => limit(v === 'Automatic' ? null : Number(v))}
                  />
                </fieldset>
              </div>
              <SpeakingOrder plan={plan} state={settings} edit={edit} />
              <p className="border-t px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
                {plan.limit === null
                  ? 'The team stops when it has an answer, needs your input or stops making progress. You can stop it anytime.'
                  : manual
                    ? 'Models and reasoning apply only to this discussion.'
                    : plan.limit === plan.speakers.length
                      ? 'One turn per profile.'
                      : 'Only the first ' +
                        plan.limit +
                        ' of ' +
                        plan.speakers.length +
                        ' profiles will speak.'}
                {plan.speakers.some((s) => s.assignments.length > 1) &&
                  ' Repeated profiles combine their briefs in one turn.'}
              </p>
            </div>
          )}
          {error && <FieldError>{error}</FieldError>}
          <p className="text-xs text-muted-foreground">
            Guide sends context to the next speaker. Post keeps replies local. After a reload,
            choose whether to resume.
          </p>
        </div>
        <div className="discussion-footer">
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0" />
            <span className="truncate" title={checkout}>
              {checkout || 'Select a checkout'}
            </span>
          </span>
          <Button
            disabled={
              !ready || !topic.trim() || !checkout || changed || context?.phase === 'unavailable'
            }
            onClick={() => ready && run(ready)}
          >
            <Play />
            {plan?.limit ? 'Run ' + plan.limit + ' read-only turns' : 'Start read-only discussion'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function SpeakerSelect({
  label,
  value,
  change,
  agents,
}: {
  label: string
  value: string
  change: (v: string) => void
  agents: RecordItem[]
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select value={value} onValueChange={change}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue placeholder="Choose profile" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {agents.map((a) => (
              <SelectItem value={a.id} key={a.id}>
                {a.name}
                {agents.some((other) => other.id !== a.id && other.name === a.name) && ' · ' + a.id}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}
