import { useInheritedModel } from '../workspace/inheritedModel'
import { parseIntent } from '../../shared/intent'
import { IntentReview } from './IntentReview'
import { useReducer, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Copy, PencilLine, ShieldCheck } from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Textarea } from '@/components/ui/textarea'
import { goalPhase, goalTransition, type BuilderProposal, type Goal } from '../../shared/loops'
import { sessionCode } from '../../shared/sessionCode'
import { copy } from '../transcript/copy'
import { useBuilderCheckout } from './useBuilderCheckout'
import type { useGoals } from './useGoals'
import './builderReview.css'

type Props = { goal: Goal; control: ReturnType<typeof useGoals> }
type Decision = 'approve' | 'revise' | 'reject'
type State =
  | { phase: 'reviewing' | 'editing' | 'confirming' | 'complete' }
  | { phase: 'sending' | 'failed'; intent: Decision }
type Event =
  | { type: 'edit' | 'confirm' | 'cancel' }
  | { type: 'send' | 'success' | 'failure'; intent: Decision }

function transition(state: State, event: Event): State {
  switch (event.type) {
    case 'edit':
      return state.phase === 'reviewing' ? { phase: 'editing' } : state
    case 'confirm':
      return state.phase === 'reviewing' ? { phase: 'confirming' } : state
    case 'cancel':
      return state.phase === 'editing' || state.phase === 'confirming' || state.phase === 'failed'
        ? { phase: 'reviewing' }
        : state
    case 'send': {
      const expected = { approve: 'reviewing', revise: 'editing', reject: 'confirming' }
      const retry = state.phase === 'failed' && state.intent === event.intent
      if (!retry && state.phase !== expected[event.intent]) return state
      return { phase: 'sending', intent: event.intent }
    }
    case 'success':
    case 'failure':
      if (state.phase !== 'sending' || state.intent !== event.intent) return state
      return event.type === 'success'
        ? { phase: 'complete' }
        : { phase: 'failed', intent: state.intent }
  }
}

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// A report is evidence, never an interactive surface. Preserve link labels as plain text.
const reportElements = [
  'p',
  'br',
  'strong',
  'em',
  'del',
  'ol',
  'ul',
  'li',
  'blockquote',
  'code',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
]

function ReportText({ body }: { body: string }) {
  return (
    <MessageResponse
      mode="static"
      className="builder-markdown"
      skipHtml
      allowedElements={reportElements}
      unwrapDisallowed
      controls={false}
      components={{ strong: 'strong', pre: 'pre', code: 'code', table: 'table' }}
    >
      {body}
    </MessageResponse>
  )
}

function BuilderReport({ body, sender }: { body: string; sender: string }) {
  const long = body.length > 850 || body.split('\n').length > 14
  // Only preview a complete paragraph. Never split the full report across Markdown parsers.
  const intro = long ? body.split(/\r?\n\s*\r?\n/, 1)[0] : ''
  return (
    <div className="builder-report" role="region" aria-label={'Handoff from ' + sender}>
      {long ? (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs">
              <ChevronRight /> Full report
              <span className="text-muted-foreground">
                {body.length.toLocaleString()} characters
              </span>
            </Button>
          </CollapsibleTrigger>
          {intro && intro.length < 360 && intro.split('\n').length < 5 && (
            <div className="builder-intro">
              <ReportText body={intro} />
            </div>
          )}
          <CollapsibleContent>
            <ReportText body={body} />
          </CollapsibleContent>
        </Collapsible>
      ) : (
        <ReportText body={body} />
      )}
    </div>
  )
}

function DecisionHistory({ goal }: { goal: Goal }) {
  const entries = goal.decisions
  const latest = entries?.at(-1)
  if (!entries || !latest) return null
  const labels = { approved: 'Approved', revised: 'Revised', rejected: 'Declined' }
  return (
    <Collapsible className="builder-history">
      <div className="builder-line">
        <CollapsibleTrigger asChild>
          <Button size="xs" variant="ghost" type="button" aria-label="Decision history">
            <ChevronRight />
            Decision history
            <span className="text-muted-foreground">{entries.length}</span>
          </Button>
        </CollapsibleTrigger>
        {!goal.proposal && (
          <span role="status">
            {labels[latest.action]} · {latest.agent} · Cycle {latest.cycle}
          </span>
        )}
      </div>
      <CollapsibleContent>
        <ol aria-label="Builder decisions" tabIndex={0}>
          {entries.toReversed().map((decision) => {
            const step = decision.job && goal.steps.find((s) => s.job === decision.job)
            const git = decision.checkout?.git
            return (
              <li key={decision.proposal}>
                <div className="builder-line">
                  <strong>{labels[decision.action]}</strong>
                  <span>{decision.agent}</span>
                  <span>
                    Cycle {decision.cycle} · Step {decision.slot + 1}
                  </span>
                  {step && <span>{sessionCode(step.id)}</span>}
                  <time dateTime={new Date(decision.at).toISOString()}>
                    {date.format(decision.at)}
                  </time>
                </div>
                {decision.checkout && (
                  <p className="font-mono text-[11px]" title={git?.commit}>
                    {git
                      ? [
                          git.branch,
                          git.head ?? 'No commits',
                          git.staged + ' staged',
                          git.unstaged + ' unstaged',
                          git.untracked + ' untracked',
                          git.omitted && git.omitted + ' omitted',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Local folder without Git history'}
                  </p>
                )}
                {decision.guidance && <p>{decision.guidance}</p>}
              </li>
            )
          })}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Handoff({
  goal,
  proposal,
  control,
  checkout,
}: Props & { proposal: BuilderProposal; checkout: ReturnType<typeof useBuilderCheckout> }) {
  const inheritedModel = useInheritedModel()
  const [state, dispatch] = useReducer(transition, { phase: 'reviewing' })
  const [guidance, setGuidance] = useState('')
  const inFlight = useRef(false)
  const previous = goal.steps.find((step) => step.id === proposal.from)
  const plan =
    goal.factoryFlow && previous?.role === 'Lead' ? parseIntent(previous.summary) : undefined
  const sender =
    previous?.agent ||
    previous?.role ||
    (proposal.from == null ? 'You' : sessionCode(proposal.from))
  const last = goal.decisions?.at(-1)
  const revised =
    last?.action === 'revised' && last.slot === proposal.slot && last.cycle === proposal.cycle
  const busy = state.phase === 'sending' || state.phase === 'complete' || control.busy
  const intent = state.phase === 'sending' || state.phase === 'failed' ? state.intent : undefined
  const editing = state.phase === 'editing' || intent === 'revise'
  const confirming = state.phase === 'confirming' || intent === 'reject'
  const current = control.goals.find((row) => row.id === goal.id)
  const valid =
    !!current &&
    current.proposal?.id === proposal.id &&
    goalPhase(current) === 'approval' &&
    !current.decisions?.some((entry) => entry.proposal === proposal.id)
  const canApprove = valid && !!goalTransition(goal, 'approve') && checkout.ready
  const canRevise = valid && !!goalTransition(goal, 'revise')
  const canReject = valid && !!goalTransition(goal, 'reject')

  async function send(action: Decision) {
    const event = { type: 'send', intent: action } as const
    if (busy || inFlight.current || transition(state, event) === state) return
    if (action === 'approve' && !canApprove) return
    if (action === 'revise' && (!canRevise || !guidance.trim() || guidance.length > 4000)) return
    if (action === 'reject' && !canReject) return
    const target = { id: goal.id, proposal: proposal.id }
    inFlight.current = true
    dispatch(event)
    try {
      const ok = await control.load(
        action === 'approve'
          ? { action: 'approve-builder', ...target, checkout: checkout.revision }
          : action === 'revise'
            ? { action: 'revise-builder', ...target, guidance: guidance.trim() }
            : { action: 'reject-builder', ...target },
      )
      dispatch({ type: ok ? 'success' : 'failure', intent: action })
    } catch {
      dispatch({ type: 'failure', intent: action })
    } finally {
      inFlight.current = false
    }
  }

  const failure = state.phase === 'failed' && (
    <p role="alert" className="builder-error">
      {control.decisionError(proposal.id) ||
        'Decision not confirmed. Check the latest handoff before retrying.'}
    </p>
  )
  return (
    <div className="builder-handoff">
      <div className="builder-line builder-heading">
        <ShieldCheck aria-hidden />
        <strong>Builder handoff</strong>
        <Badge variant="secondary">{revised ? 'Revised' : 'Awaiting approval'}</Badge>
        <span title={date.format(proposal.created)}>
          Cycle {proposal.cycle} · Step {proposal.slot + 1}
        </span>
      </div>
      <div className="builder-line builder-route">
        <span>
          {sender}
          {previous && sender !== previous.role && ' · ' + previous.role}
          {previous && ' · ' + sessionCode(previous.id)}
        </span>
        <ArrowRight aria-label="to" />
        <strong>
          {proposal.agent}
          {proposal.agent !== 'Builder' && ' · Builder'}
        </strong>
      </div>
      <div className="builder-line builder-runtime">
        <span data-access={proposal.access}>
          {proposal.access === 'workspace-write' ? 'Workspace write' : 'Read only'}
        </span>
        <span>{proposal.model || inheritedModel}</span>
        <span>{proposal.effort} effort</span>
      </div>
      {plan?.phase === 'ready' ? (
        <IntentReview plan={plan} lead={previous} />
      ) : (
        <BuilderReport
          sender={sender}
          body={
            previous?.summary ||
            (proposal.from == null
              ? goal.instructions
              : 'See the full prompt for the previous report.')
          }
        />
      )}
      {revised && last.guidance && (
        <div className="builder-guidance" role="status">
          <strong>Updated guidance</strong>
          <div>{last.guidance}</div>
        </div>
      )}
      <Collapsible className="builder-prompt">
        <div className="builder-line">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs">
              <ChevronRight /> Full prompt
            </Button>
          </CollapsibleTrigger>
          <span>{proposal.prompt.length.toLocaleString()} characters</span>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Copy full prompt"
            title="Copy full prompt"
            onClick={() => copy(proposal.prompt)}
          >
            <Copy />
          </Button>
        </div>
        <CollapsibleContent>
          <pre aria-label="Full Builder prompt" tabIndex={0}>
            {proposal.prompt}
          </pre>
        </CollapsibleContent>
      </Collapsible>
      {checkout.view}
      {!valid || !goalTransition(goal, 'approve') ? (
        <p role="alert" className="builder-error">
          This handoff is out of date. Check the latest goal before approving.
        </p>
      ) : (
        <span className="builder-hint">
          {proposal.access === 'workspace-write'
            ? 'Approval starts this turn and allows file changes immediately.'
            : 'Approval starts one read-only Codex turn.'}
        </span>
      )}
      {!confirming && failure}
      {state.phase === 'failed' && intent === 'approve' ? (
        <div className="builder-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => dispatch({ type: 'cancel' })}
          >
            Back to review
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || !canApprove}
            onClick={() => send('approve')}
          >
            Retry approval
          </Button>
        </div>
      ) : editing ? (
        <>
          <Textarea
            autoFocus
            aria-label="Builder guidance"
            placeholder="What should the Builder do differently?"
            value={guidance}
            disabled={busy}
            maxLength={4000}
            onChange={(event) => setGuidance(event.target.value)}
          />
          <span className="builder-hint">
            Review the revised prompt before running. {guidance.length}/4,000
          </span>
          <div className="builder-actions">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => dispatch({ type: 'cancel' })}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || !canRevise || !guidance.trim()}
              onClick={() => send('revise')}
            >
              {state.phase === 'sending' ? 'Updating…' : 'Update handoff'}
            </Button>
          </div>
        </>
      ) : (
        <div className="builder-actions">
          <AlertDialog
            open={confirming}
            onOpenChange={(open) => {
              if (!busy) dispatch({ type: open ? 'confirm' : 'cancel' })
            }}
          >
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" size="sm" disabled={busy || !canReject}>
                Decline
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="builder-confirm">
              <AlertDialogHeader>
                <AlertDialogTitle>End this goal?</AlertDialogTitle>
                <AlertDialogDescription>
                  Declining {proposal.agent}’s handoff stops “{goal.title}”. No more turns will run.
                  Previous file changes stay in the workspace.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {failure}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || !canReject}
                  onClick={() => send('reject')}
                >
                  {state.phase === 'sending' ? 'Ending goal…' : 'Decline & end goal'}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !canRevise}
            onClick={() => dispatch({ type: 'edit' })}
          >
            <PencilLine /> Revise handoff
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || !canApprove}
            onClick={() => send('approve')}
          >
            <Check />{' '}
            {state.phase === 'sending' && intent === 'approve' ? 'Starting…' : 'Approve & run'}
          </Button>
        </div>
      )}
    </div>
  )
}

export function BuilderReview({ goal, control }: Props) {
  const checkout = useBuilderCheckout(goal.proposal)
  const proposal = goalPhase(goal) === 'approval' ? goal.proposal : undefined
  if (!proposal && !goal.decisions?.length) return null
  return (
    <section className="builder-review" aria-label="Builder review">
      {/* A replacement proposal invalidates the old confirmation, draft and request callbacks. */}
      {proposal && (
        <Handoff
          key={goal.id + '/' + proposal.id}
          goal={goal}
          control={control}
          proposal={proposal}
          checkout={checkout}
        />
      )}
      <DecisionHistory goal={goal} />
    </section>
  )
}
