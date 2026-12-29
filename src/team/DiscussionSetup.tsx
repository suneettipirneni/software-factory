import { useState } from 'react'
import { Check } from 'lucide-react'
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
import { Portrait } from '../workspace/Crew'
import { agentRole } from '../tasks/identity'
import { pairLimits, proposePair, proposeTeam, type Plan } from './discussion'

type Props = {
  agents: RecordItem[]
  pipelines: Pipeline[]
  first?: string
  channel: string
  checkout?: string
  replies?: string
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
  setTopic,
  close,
  run,
}: Props) {
  const existing = replies !== undefined
  const [selection, select] = useState('pair')
  const [lead, assign] = useState(
    first || (agents.find((a) => a.id === 'build') || agents[0])?.name || '',
  )
  const [peer, pair] = useState(
    (
      agents.find((a) => a.id === 'review' && a.name !== lead) ||
      agents.find((a) => a.name !== lead)
    )?.name || '',
  )
  const [rounds, count] = useState(existing ? '2' : '4')
  const [budget, limit] = useState<number>()
  const manual = selection === 'pair'
  const saved = pipelines.find((p) => 'team-' + p.id === selection)
  const proposal = manual
    ? proposePair(agents, lead, peer, rounds)
    : proposeTeam(saved, agents, budget)
  const { plan, error } = proposal
  return (
    <Dialog title={existing ? 'Discuss thread' : 'Start discussion'} close={close}>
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
        {existing && (
          <p className="text-xs text-muted-foreground">
            The original message and up to 24,000 characters of recent replies will guide the
            discussion. Agents reply in this thread. Unsent drafts stay private.
          </p>
        )}
      </Field>
      {(pipelines.length > 0 || !manual) && (
        <Field>
          <FieldLabel htmlFor="discussion-team">Discussion team</FieldLabel>
          <Select
            value={selection}
            onValueChange={(value) => {
              select(value)
              limit(undefined)
            }}
          >
            <SelectTrigger className="w-full" id="discussion-team" aria-label="Discussion team">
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
      {manual ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Field>
            <FieldLabel>First speaker</FieldLabel>
            <Choice
              label="First speaker"
              value={lead}
              onChange={assign}
              options={agents.map((a) => a.name)}
            />
          </Field>
          <Field>
            <FieldLabel>Partner</FieldLabel>
            <Choice
              label="Partner"
              value={peer}
              onChange={pair}
              options={agents.map((a) => a.name)}
            />
          </Field>
          <Field>
            <FieldLabel>Turn limit</FieldLabel>
            <Choice label="Turn limit" value={rounds} options={pairLimits} onChange={count} />
          </Field>
        </div>
      ) : (
        plan && (
          <div className="discussion-order">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
              <span>Speaking order</span>
              <label className="flex items-center gap-2 whitespace-nowrap">
                Turn limit
                <Choice
                  label="Turn limit"
                  value={String(plan.limit)}
                  options={plan.speakers.slice(1).map((_, i) => String(i + 2))}
                  onChange={(v) => limit(Number(v))}
                />
              </label>
            </div>
            <ol aria-label="Speaking order">
              {plan.speakers.map(({ agent, assignments }, index) => (
                <li key={agent.id} data-skipped={index >= plan.limit}>
                  <span className="font-mono text-muted-foreground">{index + 1}</span>
                  <Portrait name={agentRole(agent)} />
                  <span className="truncate font-medium">{agent.name}</span>
                  <span className="ml-auto truncate text-muted-foreground">
                    {index >= plan.limit ? 'Skipped' : assignments.map((s) => s.role).join(' · ')}
                  </span>
                </li>
              ))}
            </ol>
            <p className="border-t px-3 py-2 text-muted-foreground" aria-live="polite">
              {plan.limit === plan.speakers.length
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
        )
      )}
      {error && <FieldError>{error}</FieldError>}
      <p className="text-xs text-muted-foreground">
        Each turn uses your Codex account with read-only access to{' '}
        <span className="break-all font-mono">{checkout}</span>. Use Guide to send context to the
        named next speaker. Post keeps replies local. After reload, you choose whether to resume
        further turns.
      </p>
      <Button disabled={!plan || !topic.trim() || !checkout} onClick={() => plan && run(plan)}>
        <Check />
        {plan ? 'Run ' + plan.limit + ' read-only turns' : 'Run discussion'}
      </Button>
    </Dialog>
  )
}
