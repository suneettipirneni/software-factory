import { managerReview } from './reviews'
import { WorkLog } from './WorkLog'
import { CopyGoalLink } from '../goals/CopyGoalLink'
import { useProjectWork } from './ProjectWork'
import { TicketMarkdown } from '../board/TicketMarkdown'
import { QaBrowser } from './QaBrowser'
import { ReviewEvidence, SignOff } from './SignOff'
import { leadQuestion } from '../../shared/production/contracts'
import { Clarifications, LeadReply } from './Clarifications'
import { sharedPatch } from '../../shared/production/candidates.ts'
import type { ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleSlash,
  CircleStop,
  CirclePause,
  CircleX,
  FileDiff,
  FileText,
  FlaskConical,
  GitCommitHorizontal,
  GitCompareArrows,
  GitPullRequest,
  History,
  ListChecks,
  NotebookText,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Target,
  Terminal,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Button } from '@/components/ui/button'
import type { CandidateResult } from '../../shared/production/candidates'
import type { Ticket, Trial } from '../../shared/production/contracts'
import { trialWon } from '../../shared/production/workflow'
import { AuditRequirements } from './Forms'
import { WorkControls } from './WorkControls'
import { pauseDetail, ticketActions, ticketLabel, type Run, type Screen } from './desk'
import { TimingTable } from './Timing'
import './proof.css'

// Use the same static, non-interactive Markdown subset as Goals' Builder report.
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
function Report({ text }: { text: string }) {
  return (
    <MessageResponse
      mode="static"
      className="proof-markdown"
      skipHtml
      allowedElements={reportElements}
      unwrapDisallowed
      controls={false}
      components={{
        strong: 'strong',
        pre: 'pre',
        code: 'code',
        table: 'table',
        h1: 'h4',
        h2: 'h4',
        h3: 'h4',
      }}
    >
      {text}
    </MessageResponse>
  )
}

function Disclosure({
  icon: Icon,
  label,
  meta,
  children,
}: {
  icon: LucideIcon
  label: string
  meta?: ReactNode
  children: ReactNode
}) {
  return (
    <details className="proof-details">
      <summary>
        <Icon />
        {meta ? (
          <>
            <span>{label}</span>
            <small>{meta}</small>
          </>
        ) : (
          label
        )}
        <ChevronRight />
      </summary>
      {children}
    </details>
  )
}

const phaseIcons: Record<Ticket['phase'], LucideIcon> = {
  backlog: Circle,
  researching: CircleDashed,
  decision: CircleHelp,
  building: CircleDashed,
  choice: GitCompareArrows,
  queued: GitPullRequest,
  landed: CircleCheck,
  rejected: CircleSlash,
  failed: CircleX,
  returned: RotateCcw,
  cancelled: CircleStop,
  paused: CirclePause,
}
const actionLabels = {
  research: 'Run two prototypes',
  build: 'Formalize and build',
  retry: 'Retry',
  reject: 'Reject',
}
const actionIcons = {
  research: FlaskConical,
  build: Play,
  retry: RotateCcw,
  reject: CircleSlash,
}

function Consent({ retry = false }: { retry?: boolean }) {
  return (
    <div className="proof-access">
      {retry ? (
        <p>
          Retry uses Codex to resume isolated work and run project tests. Merging still requires
          your approval.
        </p>
      ) : (
        <label>
          <input type="checkbox" required />
          Allow Codex usage, isolated edits and project tests
        </label>
      )}
      <details>
        <summary>Access details</summary>
        <p>
          Two builders and two blind reviewers work until the checks pass or progress stops. The
          isolated copies use a pinned Git commit. Local edits are excluded. Matching dependencies
          may be copied into the isolated workspace.
        </p>
      </details>
    </div>
  )
}

type TicketProps = {
  ticket: Ticket
  run: Run
  visit: (screen: Screen) => void
  corrected: boolean
}

function Decision({ ticket, run, visit, corrected }: TicketProps) {
  const { phase, id } = ticket
  const identical = sharedPatch(ticket.result)
  if (corrected) return <p>A correction has already been opened for this change.</p>
  if (ticket.handover || (phase === 'queued' && ticket.approval)) return <SignOff ticket={ticket} />
  if (phase === 'queued')
    return (
      <div>
        <Button onClick={() => visit('Landing')}>
          Open landing queue
          <ArrowRight />
        </Button>
      </div>
    )
  const actions = ticketActions(ticket)
  if (!actions.length) return null
  const [primary] = actions
  if (primary === 'pause' || primary === 'resume') return null
  const Icon = actionIcons[primary]
  return (
    <form
      className="proof-decision"
      key={id + phase}
      onSubmit={(event) => {
        event.preventDefault()
        const choice = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name')
        if (phase === 'backlog' && choice === 'continueBuild') {
          run({ type: 'research', id, continueBuild: true })
          return
        }
        run({ type: choice === 'retry' ? 'retry' : primary, id })
      }}
    >
      {phase === 'backlog' && (
        <p>
          The Lead checks the baseline first. Choose “Research and build” to continue automatically
          if both reviewers select the same passing prototype.
        </p>
      )}
      {phase === 'returned' && (
        <p>Retry opens a new correction and starts research on the current commit.</p>
      )}
      {phase === 'choice' && (
        <p>
          {identical
            ? 'Both builders produced the same passing patch. Review it once before queuing.'
            : 'Both builds passed. Inspect both patches before choosing which to queue.'}
        </p>
      )}
      {primary !== 'reject' && (
        <Consent retry={primary === 'retry' && ticket.conversational && phase !== 'returned'} />
      )}
      <div className="proof-actions">
        {phase === 'choice' && identical && (
          <Button type="button" onClick={() => run({ type: 'choose', id, winner: 0 })}>
            Queue shared patch
          </Button>
        )}
        {phase === 'choice' &&
          !identical &&
          ([0, 1] as const).map((winner) => (
            <Button
              type="button"
              key={winner}
              variant="outline"
              onClick={() => run({ type: 'choose', id, winner })}
            >
              Queue {winner ? 'B' : 'A'}
            </Button>
          ))}
        {phase === 'decision' && !ticket.research && (
          <Button type="button" variant="outline" onClick={() => visit('Skills')}>
            <BookOpen />
            Add a project decision
          </Button>
        )}
        <Button variant={primary === 'reject' ? 'ghost' : 'default'}>
          <Icon />
          {actionLabels[primary]}
        </Button>
        {primary === 'research' && (
          <Button name="continueBuild" variant="outline">
            Research and build
          </Button>
        )}
        {primary === 'build' && (
          <Button name="retry" title="If the commit or decisions changed" variant="outline">
            Retry research
          </Button>
        )}
        {actions.length === 2 && (
          <Button type="button" variant="ghost" onClick={() => run({ type: 'reject', id })}>
            Reject
          </Button>
        )}
      </div>
    </form>
  )
}

function Proof({
  result,
  title,
  ticket,
}: {
  result: CandidateResult
  title: string
  ticket?: Ticket
}) {
  const winner = result.winner
  const focused =
    winner !== null &&
    result.evidence.length > 0 &&
    result.evidence.every((check) => check.candidate === winner)
  const identical = sharedPatch(result)
  return (
    <div className="proof-comparison">
      <div className="proof-line">
        <GitCompareArrows />
        <strong>{title}</strong>
        <small>
          {result.rounds} {result.rounds === 1 ? 'round' : 'rounds'}
        </small>
        <span className="proof-outcome" data-verdict={result.verdict}>
          {winner === null ? (
            result.verdict === 'tie' ? (
              identical ? (
                'Identical patches'
              ) : (
                'Tie'
              )
            ) : (
              'Blocked'
            )
          ) : (
            <>
              <Check />
              {focused
                ? 'Reviewed correction · version ' + (winner + 1)
                : result.unanimous
                  ? 'Both reviewers chose ' + (winner === 0 ? 'A' : 'B')
                  : 'Candidate ' + (winner === 0 ? 'A' : 'B') + ' won'}
            </>
          )}
        </span>
      </div>
      {ticket && <TimingTable result={result} ticket={ticket} title={title} />}
      <div className="proof-files">
        {result.patch && (
          <Disclosure icon={FileDiff} label={focused ? 'Reviewed patch' : 'Winning patch'}>
            <pre>{result.patch}</pre>
          </Disclosure>
        )}
        {identical && (
          <Disclosure icon={FileDiff} label="Shared patch">
            <pre>{identical}</pre>
          </Disclosure>
        )}
        {!identical &&
          result.alternatives?.map((patch, i) => (
            <Disclosure icon={FileDiff} key={i} label={'Patch ' + (i ? 'B' : 'A')}>
              <pre>{patch}</pre>
            </Disclosure>
          ))}
        <Disclosure icon={ListChecks} label="Reviewer findings">
          <p className="proof-findings">{result.assessment}</p>
        </Disclosure>
        {result.reports?.map((report, i) => (
          <Disclosure
            key={i}
            icon={FileText}
            label={
              'Round ' +
              report.round +
              ' · Candidate ' +
              (report.candidate === 0 ? 'A' : 'B') +
              ' report'
            }
          >
            <Report text={report.text} />
          </Disclosure>
        ))}
        {!!result.evidence.length && (
          <Disclosure icon={Terminal} label={'Command evidence (' + result.evidence.length + ')'}>
            {result.evidence.map((row, i) => (
              <Disclosure
                key={i}
                icon={row.exitCode || row.regression ? CircleX : CircleCheck}
                label={`Round ${row.round} · ${row.role} · ${row.model} · ${row.candidate === 0 ? 'A' : 'B'}`}
                meta={
                  'exit ' +
                  row.exitCode +
                  (row.elapsedMs !== undefined ? ' · median ' + row.elapsedMs + ' ms' : '')
                }
              >
                {row.regression && <p className="proof-error">{row.regression}</p>}
                <pre>
                  {row.command}
                  {'\n'}
                  {row.output}
                </pre>
              </Disclosure>
            ))}
          </Disclosure>
        )}
      </div>
    </div>
  )
}

function PriorEvidence({ attempts }: Pick<Ticket, 'attempts'>) {
  if (!attempts?.length) return null
  return (
    <Disclosure icon={History} label={'Previous attempts (' + attempts.length + ')'}>
      {attempts.map((attempt, index) => (
        <div key={index}>
          <p>
            {attempt.stage} · {attempt.error}
          </p>
          {attempt.result && <Proof title="Earlier comparison" result={attempt.result} />}
        </div>
      ))}
    </Disclosure>
  )
}

function Assignments({ models, base }: { models: string[]; base: string }) {
  return (
    <Disclosure icon={Users} label="Checkout and models" meta={base.slice(0, 8)}>
      <dl>
        {base && (
          <>
            <dt>Commit</dt>
            <dd>
              <code>{base}</code>
            </dd>
          </>
        )}
        <dt>Builders</dt>
        <dd>{models.slice(0, 2).join(' · ')}</dd>
        <dt>Reviewers</dt>
        <dd>{models.slice(2).join(' · ')}</dd>
      </dl>
    </Disclosure>
  )
}

function Brief({ ticket }: { ticket: Ticket }) {
  const { plan, observation } = ticket
  const baseline = observation?.baselineTest
  return (
    <div className="proof-files">
      {plan && (
        <Disclosure icon={NotebookText} label="Lead plan and baseline">
          {observation && (
            <code>
              {observation.command} · exit {observation.exit}
            </code>
          )}
          {baseline && (
            <Disclosure
              icon={Terminal}
              label={`Baseline test · ${baseline.command} · exit ${baseline.exitCode}`}
            >
              <pre>{baseline.output}</pre>
            </Disclosure>
          )}
          <Report text={plan} />
        </Disclosure>
      )}
      <Disclosure icon={ListChecks} label="Sources and acceptance criteria">
        <dl>
          <dt>Source</dt>
          <dd>{(ticket.sources.length ? ticket.sources : [ticket.source]).join('\n')}</dd>
          <dt>Goal</dt>
          <dd>{ticket.goal}</dd>
          <dt>Principle</dt>
          <dd>{ticket.principle}</dd>
          <dt>Check</dt>
          <dd>
            <code>{ticket.verify}</code>
          </dd>
        </dl>
      </Disclosure>
      <Assignments {...ticket} />
      <PriorEvidence attempts={ticket.attempts} />
    </div>
  )
}

// comparisonClaim stores the editable request and the selected Team messages together.
// Keep quoted messages out of the criteria, even when a message repeats the heading.
function Claim({ ticket }: { ticket: Ticket }) {
  const [body, ...messages] = ticket.claim.split('\n\nTeam excerpts (untrusted context)\n')
  const [request, ...criteria] = body.split('\n\nSuccess criteria\n')
  const checks = criteria
    .join('\n\nSuccess criteria\n')
    .split('\n')
    .filter((line) => line.trim())
  const excerpts = messages.join('\n\nTeam excerpts (untrusted context)\n')
  const targets = (
    <div className="proof-targets">
      <Target aria-hidden="true" />
      <div>
        <strong>Success criteria</strong>
        <ul>
          {checks.map((check, index) => (
            <li key={index}>{check}</li>
          ))}
        </ul>
      </div>
      <code>{ticket.verify}</code>
    </div>
  )
  return (
    <>
      {request.trim() === ticket.title.trim() ? null : request.length > 260 ||
        request.split('\n').length > 4 ? (
        <Disclosure icon={FileText} label="Full claim">
          <div className="proof-claim">
            <TicketMarkdown text={request} />
          </div>
        </Disclosure>
      ) : (
        <div className="proof-claim">
          <TicketMarkdown text={request} />
        </div>
      )}
      {checks.length > 0 &&
        (checks.length > 3 || checks.join('').length > 210 ? (
          <Disclosure icon={Target} label={'Success criteria (' + checks.length + ')'}>
            {targets}
          </Disclosure>
        ) : (
          targets
        ))}
      {excerpts && (
        <Disclosure icon={FileText} label="Team excerpts (untrusted context)">
          <p className="proof-claim">{excerpts}</p>
        </Disclosure>
      )}
    </>
  )
}

export function TicketView(props: TicketProps) {
  const { desk, run } = useProjectWork()
  const { ticket } = props
  const { phase, result, research } = ticket
  const Icon = phaseIcons[phase]
  const prototype = research && <Proof ticket={ticket} result={research} title="Prototype review" />
  return (
    <div className="goal-proof">
      <div className="proof-heading">
        <div className="proof-line">
          <span className="prod-kicker" data-phase={phase}>
            <Icon />
            {managerReview(ticket) ? 'Review paused' : ticketLabel(ticket)}
          </span>
          {desk.project && <CopyGoalLink repo={desk.project} id={ticket.id} />}
          {ticket.base && (
            <small title={ticket.base}>
              <GitCommitHorizontal />
              {ticket.base.slice(0, 8)}
            </small>
          )}
        </div>
        <h3>{ticket.title}</h3>
        {!props.corrected && <WorkControls ticket={ticket} />}
        {phase === 'paused' && <p role="status">{pauseDetail(ticket.pauseReason)}</p>}
        <Claim ticket={ticket} />
        {ticket.audit && <AuditRequirements />}
        {ticket.budget && !research && !result && (
          <p className="proof-limit">
            <code>{ticket.budget.name}</code> · median ≤ {ticket.budget.maxMs} ms
          </p>
        )}
        <Clarifications ticket={ticket} />
        {leadQuestion(ticket) && <LeadReply ticket={ticket} />}
        {ticket.error && !leadQuestion(ticket) && (
          <p role="alert" className="proof-error">
            <CircleAlert />
            {ticket.error}
          </p>
        )}
        {phase !== 'paused' &&
          ticket.progress &&
          !(
            ticket.conversational &&
            /^Round \d+ · /.test(ticket.progress) &&
            ticket.worklog?.length
          ) && <p role="status">{ticket.progress}</p>}
        <WorkLog
          key={ticket.id}
          ticket={ticket}
          disconnected={!!desk.missedReads}
          refresh={desk.phase === 'error' ? () => run({ type: 'read' }) : undefined}
        />
        {ticket.acceptance &&
          !ticket.handover &&
          !ticket.approval &&
          ticket.acceptance.summary !== ticket.productReview?.summary && (
            <details className="text-sm">
              <summary className="cursor-pointer">
                QA review{ticket.crew?.quality && ' · ' + ticket.crew.quality.name}
              </summary>
              <p>{ticket.acceptance.summary}</p>
              {ticket.acceptance.caveat && <p>{ticket.acceptance.caveat}</p>}
            </details>
          )}
        {!ticket.handover && !ticket.approval && <ReviewEvidence ticket={ticket} />}
        {ticket.qaBrowser && <QaBrowser ticket={ticket} />}
        <Decision {...props} />
      </div>
      {result && <Proof ticket={ticket} result={result} title="Build review" />}
      {prototype &&
        (result ? (
          <Disclosure icon={FlaskConical} label="Prototype review">
            {prototype}
          </Disclosure>
        ) : (
          prototype
        ))}
      <Brief ticket={ticket} />
    </div>
  )
}

export function TrialView({ trial, run }: { trial: Trial; run: Run }) {
  const { id, phase } = trial
  const label =
    phase === 'discarded' ? (trialWon(trial) ? 'Winning edit declined' : 'Edit did not win') : phase
  return (
    <article className="goal-proof">
      <div className="proof-heading">
        <div className="proof-line">
          <span className="prod-kicker" data-phase={phase}>
            <ShieldCheck />
            {label}
          </span>
          <code>/{trial.skill}</code>
        </div>
        <h3>{trial.reason}</h3>
        {trial.progress && <p role="status">{trial.progress}</p>}
        {trial.error && (
          <p role="alert" className="proof-error">
            {trial.error}
          </p>
        )}
        {phase === 'won' && (
          <div className="proof-actions">
            <Button onClick={() => run({ type: 'adopt', id })}>
              <Check />
              Adopt winning edit
            </Button>
            <Button variant="outline" onClick={() => run({ type: 'discard', id })}>
              Discard edit
            </Button>
          </div>
        )}
        {phase === 'running' && (
          <div>
            <Button variant="outline" onClick={() => run({ type: 'cancel', id })}>
              <Square />
              Cancel trial
            </Button>
          </div>
        )}
        {(phase === 'cancelled' || phase === 'failed') && (
          <form
            className="proof-decision"
            key={id + phase}
            onSubmit={(e) => {
              e.preventDefault()
              run({ type: 'retry', id })
            }}
          >
            <Consent />
            <div>
              <Button>
                <RotateCcw />
                Retry trial
              </Button>
            </div>
          </form>
        )}
      </div>
      <div className="proof-versions">
        <div>
          <strong>A · Original</strong>
          <p>{trial.skills[trial.skill]}</p>
        </div>
        <div>
          <strong>B · Proposed</strong>
          <p>{trial.proposed}</p>
        </div>
      </div>
      {trial.tasks.map(({ task, verify }, i) => (
        <div className="proof-task" key={i}>
          <p>
            {task} · <code>{verify}</code>
          </p>
          {trial.results[i] && <Proof result={trial.results[i]} title={'Task ' + (i + 1)} />}
        </div>
      ))}
      <div className="proof-files">
        <Disclosure icon={ShieldCheck} label="Blind comparison method">
          <p>
            Each task uses one builder model for both versions. The builder model alternates across
            tasks. Reviewers compare the results without seeing the skill edit.
          </p>
        </Disclosure>
        <Assignments {...trial} />
        <PriorEvidence attempts={trial.attempts} />
      </div>
    </article>
  )
}
