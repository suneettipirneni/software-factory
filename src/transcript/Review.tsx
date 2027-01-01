import { pendingVerification } from './delivery'
import { gapReason } from '../../shared/verificationGap'
import { RecheckDelivery } from './RecheckDelivery'
import { coverageAction } from './ClipPicker'
import { DemoApproval } from './DemoApproval'
import { demoReview } from './demoReview'
import { flushSync } from 'react-dom'
import { reviewRevision, type DeliveryRequest } from '../../shared/reviewRevision'
import { canRecheck, outputHold, reviewState } from '../../shared/automaticReview'
import type { ReviewSignoff } from '../tasks/types'
import { useReviewClips } from './useReviewClips'
import { VisualReview } from './VisualReview'
import { visualProof } from '../../shared/visualProof'
import { ArtifactList } from './ArtifactList'
import { cycleArtifacts, turnArtifacts } from './artifactSources'
import { validReview, reviewNarrative } from '../team/checkAttempts'
import { correctionFor } from './demoFeedback'
import { acceptanceChecks } from '../../shared/rechecks'
import { sessionCode } from '../../shared/sessionCode.ts'
import { reviewScope, reviewDecision } from './delivery'
import { pendingFailures, reviewEvidence } from './reviewEvidence'
import { DecisionSource } from '../team/Decision'
import { Notes, reviewDraft } from './reviewNotes'
import { useState, useRef, useLayoutEffect } from 'react'
import { attachEvidence, discussionQueue, transitionApproval, type Approval } from './reviewDesk'
import { toast } from 'sonner'
import {
  Check,
  ChevronRight,
  ClipboardCheck,
  ListChecks,
  FileDiff,
  MessageSquareText,
  Plus,
  Terminal,
  Trash2,
  CircleAlert,
  Paperclip,
} from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group'
import type { Task } from '../tasks/types'

export function Review(props: Parameters<typeof ReviewDesk>[0]) {
  return (
    <ReviewDesk key={JSON.stringify([props.task.repo, props.task.id, props.task.job])} {...props} />
  )
}

function ReviewDesk({
  goal,
  revise,
  sendDemoNote,
  repairStatus,
  repairBlock,
  locate,
  goalBlock,
  inspectCheckout,
  openGoals,
  tasks,
  next,
  waiting,
  task: original,
  change: edit,
  approve,
  finish,
  go,
}: {
  sendDemoNote?: import('./demoFeedback').SendDemoNote
  revise?: (request: DeliveryRequest) => Promise<boolean>
  goal?: import('../../shared/loops').Goal
  repairStatus?: React.ReactNode
  repairBlock?: string
  locate: (note: import('../tasks/types').PatchNote) => void
  goalBlock?: string
  inspectCheckout?: () => void
  openGoals: () => void
  tasks: Task[]
  next?: Task
  waiting: number[]
  task: Task
  change: (p: Partial<Task>) => void
  approve: (visual?: ReviewSignoff) => Promise<void>
  finish: (next?: Task) => void
  go: (name: string) => void
}) {
  // Project verified checks for an untouched review. Merely opening
  // this page must never save evidence or authorize a decision.
  const candidate = goal ? reviewState(goal, tasks) : undefined
  const prepared =
    (candidate?.phase === 'visual' || candidate?.phase === 'inspect') &&
    candidate.task.job === original.job &&
    candidate.task.id === original.id
      ? candidate.receipt
      : undefined
  const task: Task = prepared ? { ...original, ...prepared } : original
  function change(patch: Partial<Task>) {
    edit({ ...prepared, ...patch })
  }
  const [text, setText] = useState('')
  const [pick, setPick] = useState(false)
  const checks = task.acceptance || []
  const complete = checks.filter((c) => c.done).length
  const { latest, tools, files, resumed } = reviewScope(task)
  const outputs = tools.filter((e) => e.detail && e.toolState !== 'input-available')
  const gap = pendingVerification(task)
  const evidence = reviewEvidence(task, tasks)
  const failed = pendingFailures(task, evidence)
  const historicalFailures = evidence.filter((e) => e.failed).length
  const [showAll, expand] = useState(false)
  const [more, read] = useState(false)
  const [advance, setAdvance] = useState(false)
  const [save, setSave] = useState<Approval>({ phase: 'idle' })
  const attempt = useRef<Approval>(save)
  useLayoutEffect(
    () => () => {
      attempt.current = { phase: 'idle' }
    },
    [],
  )
  const saving = save.phase === 'saving' || save.phase === 'confirmed'
  async function submit(signoff?: ReviewSignoff) {
    const current = transitionApproval(attempt.current, {
      type: 'submit',
      allowed: !repairBlock && (!visualBlock || !!signoff) && decision.phase === 'ready',
    })
    if (current === attempt.current) return
    attempt.current = current
    setSave(current)
    try {
      await approve(signoff ?? (candidate?.phase === 'inspect' ? prepared : undefined))
    } catch (error) {
      if (attempt.current !== current)
        toast.error('Approval was not confirmed. Reopen the delivery to retry.')
      else {
        attempt.current = transitionApproval(current, {
          type: 'reject',
          message: error instanceof Error ? error.message : 'Could not save approval.',
        })
        setSave(attempt.current)
      }
      return
    }
    if (attempt.current !== current) return
    attempt.current = transitionApproval(current, { type: 'confirm' })
    setSave(attempt.current)
    finish(advance ? next : undefined)
  }
  const [details, showDetails] = useState(false)
  const comments = useRef<HTMLElement>(null)
  const suggestion = latest.find((e) => e.kind === 'user')?.text.trim() || task.title
  const quickCheck = suggestion.length > 180 || suggestion.includes('\n') ? task.title : suggestion
  const final = goal?.steps.at(-1)
  const report =
    goal &&
    final?.role === 'Reviewer' &&
    final.job === task.job &&
    final.id === task.id &&
    !resumed &&
    validReview(goal, final)
      ? { checks: acceptanceChecks(goal, final.cycle), criteria: final.criteria! }
      : undefined
  const corrections =
    goal && report ? report.checks.map((text, i) => correctionFor(goal, i, text)) : []
  const recheck = goal?.outputGuard?.phase === 'held' && !!report
  const narrative = report ? reviewNarrative(final?.summary ?? '') : ''
  const summary =
    report && goal
      ? {
          text:
            narrative && !/^(?:confirmed|checked|done|passed|verified)\.?$/i.test(narrative)
              ? narrative
              : goal.title,
        }
      : latest.findLast((e) => e.kind === 'assistant')
  const filesForReview =
    report && goal && final ? cycleArtifacts(goal, final.cycle, tasks) : turnArtifacts(task)
  const [log, setLog] = useState<'summary' | 'expanded'>('summary')
  const visualEnabled =
    goal?.visualReview &&
    goal.status === 'review' &&
    final?.id === task.id &&
    final.job === task.job
  const clips = useReviewClips(task, !!visualEnabled)
  const visual =
    visualEnabled && goal ? visualProof(goal, task.visualDecision, clips.files) : undefined
  const decision = reviewDecision(task, failed, waiting, goalBlock)
  const visualBlock =
    visual && clips.phase === 'attaching'
      ? 'Saving recording'
      : visual?.phase === 'pending'
        ? visual.message
        : undefined
  const clipAction =
    goal && visual && report && !saving && !task.decision && !resumed && !task.following
      ? (kind: 'operator' | 'recording') =>
          coverageAction(
            goal,
            visual,
            task.visualDecision,
            clips,
            (visualDecision) => change({ visualDecision }),
            kind,
          )
      : undefined
  const visualSection = useRef<HTMLDivElement>(null)
  const done = decision.phase === 'recorded'
  const ready = decision.phase === 'ready' || decision.phase === 'blocked'
  const compactReview =
    (visualEnabled || candidate?.phase === 'inspect') &&
    goal?.factoryFlow === 'automatic-v1' &&
    decision.phase === 'ready' &&
    !failed &&
    !repairBlock &&
    !task.comments?.length
  function revealDetails() {
    if (compactReview && !details) flushSync(() => showDetails(true))
  }
  const queue = discussionQueue(task.comments)
  const [history, setHistory] = useState(false)
  const [failuresOnly, setFailuresOnly] = useState(false)
  const filtering = failuresOnly && historicalFailures > 0
  const results = filtering ? evidence.filter((e) => e.failed) : evidence
  const newResults = results
    .filter((e) => (log === 'expanded' || !e.failed) && !task.evidence?.includes(e.note))
    .slice(0, 8)
  const verification = useRef<HTMLElement>(null)
  const criteria = useRef<HTMLElement>(null)
  const notes = useRef<HTMLElement>(null)
  const feedback = useRef<HTMLTextAreaElement>(null)
  const draft = reviewDraft(task)
  const revision =
    goal?.factoryFlow === 'automatic-v1' &&
    !goal.repair &&
    !goal.reviewBuilders &&
    revise &&
    draft &&
    !goalBlock &&
    !waiting.length &&
    !task.requires?.length &&
    !task.decision
      ? reviewRevision(goal, { ...task, decision: 'Changes requested' })
      : undefined
  const quickRevision = revision?.phase === 'ready' ? revision.request : undefined
  async function sendRevision() {
    if (!quickRevision || !revise) return
    const current = transitionApproval(attempt.current, {
      type: 'submit',
      allowed: clips.phase !== 'attaching',
    })
    if (current === attempt.current) return
    attempt.current = current
    // Commit the operator's request before load drains the workspace queue.
    // The server checks the exact saved feedback and job before dispatch.
    flushSync(() => {
      setSave(current)
      change({ decision: 'Changes requested' })
    })
    const confirmed = await revise(quickRevision)
    if (attempt.current !== current) return
    attempt.current = transitionApproval(
      current,
      confirmed
        ? { type: 'confirm' }
        : { type: 'reject', message: 'Revision unconfirmed. Check the goal before retrying.' },
    )
    setSave(attempt.current)
    if (confirmed) openGoals()
  }
  const [hideComplete, setHideComplete] = useState(false)
  const canFilter = checks.length > 3 && complete > 0 && complete < checks.length
  function jumpTo(section: HTMLElement | null) {
    section?.focus({ preventScroll: true })
    section?.scrollIntoView({ block: 'start' })
  }
  function attach(...items: string[]) {
    if (done || saving) return
    const value = attachEvidence(task.evidence, items)
    if (value !== task.evidence) change({ evidence: value })
  }
  const failure = useRef<HTMLTextAreaElement>(null)
  const checkInput = useRef<HTMLInputElement>(null)
  const nextCheck = useRef<HTMLButtonElement>(null)
  const proof = useRef<HTMLTextAreaElement>(null)
  const firstPending = checks.findIndex((c) => !c.done)
  const pending = decision.phase === 'blocked' ? decision : undefined
  const jump =
    pending?.target &&
    {
      transcript: () => go('Transcript'),
      failure: () => failure.current?.focus(),
      comments: () => jumpTo(comments.current),
      check: () => checkInput.current?.focus(),
      remaining: () => nextCheck.current?.focus(),
      proof: () => proof.current?.focus(),
    }[pending.target]
  return (
    <div className="delivery">
      <nav
        aria-label="Review sections"
        className="desk-nav"
        inert={saving}
        onKeyDown={(event) => {
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(event.target as HTMLButtonElement)
          const to = {
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
            Home: 0,
            End: buttons.length - 1,
          }[event.key]
          if (to === undefined || index < 0) return
          event.preventDefault()
          buttons[(to + buttons.length) % buttons.length].focus()
        }}
      >
        {!!task.comments?.length && (
          <Button
            variant="ghost"
            size="xs"
            data-attention={!!queue.attention.length}
            onClick={() => jumpTo(comments.current)}
          >
            <MessageSquareText /> Threads <b>{queue.attention.length}</b>
          </Button>
        )}
        {!!evidence.length && (
          <Button
            variant="ghost"
            size="xs"
            data-failed={!!failed && !task.failureNote?.trim()}
            onClick={() => {
              revealDetails()
              setLog('expanded')
              jumpTo(verification.current)
            }}
          >
            {failed && !task.failureNote?.trim() ? (
              <>
                <CircleAlert /> Failed checks
              </>
            ) : (
              <>
                <Terminal /> History
              </>
            )}
          </Button>
        )}
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            revealDetails()
            jumpTo(criteria.current)
          }}
        >
          <ListChecks /> Checks{' '}
          <b>
            {complete}/{checks.length}
          </b>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            revealDetails()
            if (done) jumpTo(notes.current)
            else proof.current?.focus()
          }}
        >
          <Paperclip /> Evidence {task.evidence?.trim() && <Check aria-label="Included" />}
        </Button>
      </nav>
      <div className="delivery-scroll" inert={saving}>
        <section>
          <h3>
            <ClipboardCheck />
            {done
              ? task.reviewAutomation === 'approved'
                ? 'Automatically approved locally'
                : 'Delivery record'
              : ready
                ? 'Review delivery'
                : 'Work in progress'}
          </h3>
          {gap && (
            <div
              className="flex items-start gap-2 rounded-md border border-amber-400/20 bg-amber-400/5 p-2 text-xs"
              role="status"
            >
              <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 leading-5">
                <strong>Verification needed</strong>
                <div>
                  {task.entries.at(-1)?.sessionReview === 'blocked'
                    ? task.entries.at(-1)?.text
                    : gapReason[gap]}
                </div>
                {gap === 'plan' &&
                  task.plan
                    ?.filter((s) => s.status !== 'completed')
                    .map((s, i) => (
                      <div className="break-words text-muted-foreground" key={i}>
                        {s.step}
                      </div>
                    ))}
              </div>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  revealDetails()
                  proof.current?.focus()
                }}
              >
                Record evidence
              </Button>
            </div>
          )}
          {summary ? (
            <div className="delivery-summary" data-clamped={!more && summary.text.length > 390}>
              <MessageResponse mode="static" components={{ img: () => null }}>
                {summary.text}
              </MessageResponse>
            </div>
          ) : (
            <p>No assistant summary yet.</p>
          )}
          {summary && summary.text.length > 390 && (
            <Button
              className="self-start"
              size="xs"
              variant="ghost"
              aria-expanded={more}
              onClick={() => read(!more)}
            >
              {more ? 'Show less' : 'Full summary'}
            </Button>
          )}
          {repairStatus}
          {!done && report && goal?.outputGuard?.phase === 'held' && (
            <p role="alert" className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
              {goal.note}
              {revise && canRecheck(goal, task) && final && (
                <RecheckDelivery
                  key={JSON.stringify([goal.id, final.job, goal.write, goal.budget])}
                  goal={goal}
                  job={final.job}
                  run={revise}
                  openGoals={openGoals}
                />
              )}
              {inspectCheckout && outputHold(goal)?.target === 'checkout' && (
                <Button
                  className="mt-1 flex"
                  variant="secondary"
                  size="xs"
                  onClick={inspectCheckout}
                >
                  <FileDiff /> Inspect working tree
                </Button>
              )}
              {goal.outputGuard.reason === 'changed' && (
                <code className="block break-all">{goal.outputGuard.path}</code>
              )}
            </p>
          )}
          {!done && report && goal?.testGuard?.phase === 'held' && (
            <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
              {goal.outputGuard?.phase === 'held'
                ? 'Also inspect the original failing test before approval.'
                : goal.note}
              {goal.testGuard.reason === 'changed' && (
                <code className="block break-all">{goal.testGuard.path}</code>
              )}
            </p>
          )}
          {prepared && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Check className="size-4 text-emerald-400" />
              {checks.length === 1 ? '1 check passed' : 'All ' + checks.length + ' checks passed'} ·
              Evidence included
            </p>
          )}
          <ArtifactList
            items={filesForReview}
            videoAction={(file, close, pause) => {
              if (
                task.visualDecision?.kind === 'coverage' ||
                (visual && visual.phase !== 'off' && visual.recordings.length > 1)
              )
                return clipAction?.('recording')(file, close, pause)
              if (
                !prepared ||
                !goal ||
                repairBlock ||
                decision.phase !== 'ready' ||
                clips.phase === 'attaching'
              )
                return null
              const review = demoReview(goal, tasks, file)
              if (!review || review.task.job !== task.job) return null
              return (
                <DemoApproval
                  close={close}
                  feedback={{ goal, file, pause, task: review.task, send: sendDemoNote }}
                  title={goal.title}
                  signoff={review.signoff}
                  save={save}
                  submit={() => submit(review.signoff)}
                />
              )
            }}
          />
          {visual && (
            <div ref={visualSection}>
              <VisualReview
                videoAction={clipAction?.('operator')}
                clips={clips}
                task={task}
                proof={visual}
                readonly={done}
                change={(visualDecision) => change({ visualDecision })}
              />
            </div>
          )}
          <div className="review-links">
            {files.size > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => go('Changes')}
                title={Array.from(files).slice(0, 12).join('\n')}
              >
                <FileDiff />
                <span className="truncate">
                  {Array.from(files)
                    .slice(0, 2)
                    .map((path) => path.split(/[\\/]/).at(-1))
                    .join(', ')}
                </span>
                {files.size > 2 && <small>+{files.size - 2}</small>}
                {resumed && ' total'}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => go('Transcript')}>
              Transcript <ChevronRight />
            </Button>
          </div>
        </section>
        {!!task.comments?.length && (
          <section
            ref={comments}
            tabIndex={-1}
            aria-label="Patch comments"
            className="desk-discussions"
          >
            <h3>
              <MessageSquareText /> Patch comments{' '}
              <small>
                {queue.open} open
                {queue.drafts > 0 &&
                  ' · ' + queue.drafts + ' draft' + (queue.drafts === 1 ? '' : 's')}
              </small>
            </h3>
            <Notes task={task} change={change} items={queue.attention} onLocate={locate} />
            {!!queue.resolved.length && (
              <Collapsible open={history} onOpenChange={setHistory}>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="xs">
                    <ChevronRight />
                    {queue.resolved.length} resolved
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <Notes task={task} change={change} items={queue.resolved} onLocate={locate} />
                </CollapsibleContent>
              </Collapsible>
            )}
          </section>
        )}
        <Collapsible open={!compactReview || details} onOpenChange={showDetails}>
          {compactReview && (
            <CollapsibleTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="my-2 w-full justify-start text-muted-foreground"
              >
                <ListChecks />
                Checks &amp; evidence · {complete}/{checks.length}
                <ChevronRight className="ml-auto" />
              </Button>
            </CollapsibleTrigger>
          )}
          <CollapsibleContent onFocusCapture={() => showDetails(true)}>
            <section ref={criteria} tabIndex={-1} aria-label="Acceptance criteria">
              <h3>
                <ListChecks />
                Acceptance checks{' '}
                {!!checks.length && (
                  <small>
                    {complete} of {checks.length}
                  </small>
                )}
              </h3>
              {!done && !checks.length && (
                <Button
                  variant="outline"
                  className="proposed-check"
                  onClick={() => change({ acceptance: [{ text: quickCheck, done: false }] })}
                >
                  <Plus />
                  Use task <span className="truncate">{quickCheck}</span>
                </Button>
              )}
              {!!checks.length && (
                <Progress
                  aria-label="Acceptance checks verified"
                  value={(complete * 100) / checks.length}
                />
              )}
              {canFilter && (
                <Button
                  className="self-start"
                  size="xs"
                  variant="ghost"
                  onClick={() => setHideComplete(!hideComplete)}
                >
                  {hideComplete ? 'Show all checks' : 'Hide verified checks'}
                </Button>
              )}
              {checks.map((c, i) =>
                canFilter && hideComplete && c.done ? null : (
                  <div className="check-row" key={i}>
                    <Checkbox
                      aria-label={c.text}
                      disabled={done}
                      id={'check' + i}
                      ref={i === firstPending ? nextCheck : undefined}
                      checked={c.done}
                      onCheckedChange={(value) =>
                        change({
                          acceptance: checks.map((x, j) => (j === i ? { ...x, done: !!value } : x)),
                        })
                      }
                    />
                    <label htmlFor={'check' + i}>
                      <span>{c.text}</span>
                      {report?.checks[i] === c.text && (
                        <>
                          {corrections[i] && (
                            <span className="block my-1 text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                              {corrections[i].text}
                            </span>
                          )}
                          <CheckResult result={report.criteria[i]} recheck={recheck} />
                        </>
                      )}
                    </label>
                    {c.post && <DecisionSource id={c.post} />}
                    {!done && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label="Delete check"
                        onClick={() => change({ acceptance: checks.filter((_, j) => j !== i) })}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                ),
              )}
              {!done && checks.length > 1 && complete < checks.length && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="self-start"
                  onClick={() => change({ acceptance: checks.map((c) => ({ ...c, done: true })) })}
                >
                  <Check />I verified all {checks.length} checks
                </Button>
              )}
              {!done && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (text.trim()) {
                      change({ acceptance: [...checks, { text: text.trim(), done: false }] })
                      setText('')
                      checkInput.current?.focus()
                    }
                  }}
                >
                  <InputGroup>
                    <InputGroupInput
                      ref={checkInput}
                      aria-label="Acceptance check"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="What must be true to ship?"
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        disabled={!text.trim()}
                        type="submit"
                        aria-label="Add check"
                      >
                        <Plus />
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </form>
              )}
            </section>
            {evidence.length > 0 && (
              <section
                className="review-results"
                tabIndex={-1}
                ref={verification}
                aria-label="Verification results"
              >
                <Collapsible
                  open={log === 'expanded'}
                  onOpenChange={(v) => {
                    setLog(v ? 'expanded' : 'summary')
                    setFailuresOnly(false)
                    expand(false)
                  }}
                >
                  <h3>
                    <CollapsibleTrigger asChild>
                      <Button className="review-log-toggle" variant="ghost" size="sm">
                        <ChevronRight />
                        Command history
                      </Button>
                    </CollapsibleTrigger>
                    {log === 'expanded' &&
                      historicalFailures > 0 &&
                      historicalFailures < evidence.length && (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="desk-filter"
                          aria-pressed={filtering}
                          onClick={() => {
                            setFailuresOnly(!filtering)
                            expand(false)
                          }}
                        >
                          <CircleAlert /> Failed only
                        </Button>
                      )}
                    {!done && (log === 'expanded' || newResults.length > 0) && (
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={!newResults.length}
                        onClick={() => attach(...newResults.map((e) => e.note))}
                      >
                        <Paperclip />
                        {newResults.length
                          ? (recheck ? 'Attach earlier results' : 'Use results') +
                            (newResults.length > 1 ? ' (' + newResults.length + ')' : '')
                          : 'Attached'}
                      </Button>
                    )}
                  </h3>
                  <CollapsibleContent>
                    {results.slice(0, showAll ? undefined : 3).map((e) => (
                      <div key={e.note} className="desk-result">
                        <Collapsible className="result-line">
                          <CollapsibleTrigger asChild>
                            <Button variant="ghost" size="sm" title={e.command}>
                              {e.failed && <span className="sr-only">Failed command</span>}
                              {e.failed ? <CircleAlert className="text-red-300" /> : <Terminal />}
                              <span className="truncate">{e.command}</span>
                              {e.failed && !failed && <small>Earlier failure</small>}
                              {task.goal && (
                                <small className="truncate" title={e.source}>
                                  {e.source.split(' · ')[0]}
                                </small>
                              )}
                              <ChevronRight />
                            </Button>
                          </CollapsibleTrigger>
                          <CollapsibleContent>
                            <small>{e.source}</small>
                            <code>{e.command}</code>
                            {e.output.length > 12000 && (
                              <small>Showing the last 12,000 characters</small>
                            )}
                            <pre tabIndex={0}>{e.output.slice(-12000)}</pre>
                          </CollapsibleContent>
                        </Collapsible>
                        {!done && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={
                              (task.evidence?.includes(e.note) ? 'Attached: ' : 'Attach result: ') +
                              e.command
                            }
                            title={
                              task.evidence?.includes(e.note)
                                ? 'Included in evidence'
                                : 'Attach result with source and output excerpt'
                            }
                            disabled={task.evidence?.includes(e.note)}
                            onClick={() => attach(e.note)}
                          >
                            {task.evidence?.includes(e.note) ? <Check /> : <Paperclip />}
                          </Button>
                        )}
                      </div>
                    ))}
                    {results.length > 3 && (
                      <Button size="xs" variant="link" onClick={() => expand(!showAll)}>
                        {showAll ? 'Show fewer' : 'All ' + results.length + ' results'}
                      </Button>
                    )}
                    <Button size="xs" variant="ghost" onClick={() => go('Commands')}>
                      <Terminal />
                      Open commands
                    </Button>
                  </CollapsibleContent>
                </Collapsible>{' '}
                {failed > 0 && (
                  <Textarea
                    ref={failure}
                    value={task.failureNote || ''}
                    aria-label="Failure disposition"
                    disabled={done}
                    placeholder="What resolved the failure, or why is it safe to accept?"
                    onChange={(e) => change({ failureNote: e.target.value })}
                  />
                )}
              </section>
            )}
            {!gap && !evidence.length && ready && !goalBlock && !task.evidence?.trim() && (
              <p className="mt-3 text-xs text-muted-foreground">
                No verification results detected. Add manual evidence below.
              </p>
            )}
            <section ref={notes} tabIndex={-1} aria-label="Delivery evidence">
              <Collapsible open={pick} onOpenChange={setPick}>
                <h3>
                  <Paperclip />
                  {done ? 'Evidence' : <label htmlFor="evidence">Evidence</label>}
                  {!done && !!outputs.length && (
                    <CollapsibleTrigger asChild>
                      <Button size="xs" variant="ghost">
                        Attach output
                        <ChevronRight />
                      </Button>
                    </CollapsibleTrigger>
                  )}
                </h3>
                <CollapsibleContent>
                  <div className="evidence-list">
                    {outputs.map((e, i) => (
                      <Button
                        key={i}
                        variant="ghost"
                        disabled={task.evidence?.includes(e.text + '\n' + e.detail)}
                        onClick={() => {
                          attach(e.text + '\n' + e.detail)
                          setPick(false)
                        }}
                      >
                        <Terminal />
                        <span>
                          <strong>{e.text}</strong>
                          <small>{e.detail?.trim().split('\n').at(-1)}</small>
                        </span>
                        <Plus />
                      </Button>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
              {done ? (
                <Collapsible>
                  <CollapsibleTrigger asChild>
                    <Button size="sm" variant="ghost">
                      <ChevronRight />
                      View saved evidence
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="whitespace-pre-wrap text-xs wrap-anywhere">
                      {task.evidence || 'No evidence attached.'}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              ) : (
                <Textarea
                  ref={proof}
                  id="evidence"
                  disabled={done}
                  value={task.evidence || ''}
                  onChange={(e) => change({ evidence: e.target.value })}
                  placeholder="Test results, links or observations…"
                />
              )}
            </section>
          </CollapsibleContent>
        </Collapsible>
        {(!done || task.feedback) && (
          <section>
            <h3>
              <MessageSquareText />
              <label htmlFor="feedback">Review notes</label>
            </h3>
            <Textarea
              ref={feedback}
              id="feedback"
              disabled={done}
              value={task.feedback || ''}
              onChange={(e) => change({ feedback: e.target.value })}
              placeholder="Describe a change for the next pass…"
            />
            {task.decision && <p>{task.decision}</p>}
          </section>
        )}
      </div>
      {ready && (
        <div className="decision">
          <div className="review-status" aria-live="polite">
            {saving ? (
              <p>
                {task.decision === 'Changes requested' ? 'Sending revision…' : 'Saving approval…'}
              </p>
            ) : save.phase === 'rejected' && !repairStatus ? (
              <p role="alert" className="text-destructive">
                {save.message}
              </p>
            ) : quickRevision ? (
              <p>
                Next cycle · {goal?.write ? 'Builder can edit this checkout' : 'Read only'} ·
                Rechecks all criteria
              </p>
            ) : jump && pending ? (
              <Button className="review-blocker" size="xs" variant="ghost" onClick={jump}>
                {pending.message}
                <ChevronRight />
              </Button>
            ) : !pending && !repairBlock && visualBlock ? (
              <Button
                variant="ghost"
                size="xs"
                className="review-blocker"
                onClick={() => jumpTo(visualSection.current)}
              >
                Review visual proof <ChevronRight />
              </Button>
            ) : (
              <p>{pending?.message ?? repairBlock ?? 'Ready to approve locally.'}</p>
            )}
          </div>
          {goalBlock && (
            <Button size="xs" variant="link" onClick={openGoals}>
              Open Goals
              <ChevronRight />
            </Button>
          )}
          {next && (
            <label className="continue-review">
              <Checkbox
                disabled={saving}
                checked={advance}
                onCheckedChange={(v) => setAdvance(!!v)}
              />
              After approval, open {sessionCode(next.id)}
              <span className="truncate">{next.title}</span>
            </label>
          )}
          <div>
            <Button
              variant="outline"
              disabled={saving || clips.phase === 'attaching'}
              onClick={() => {
                if (!draft) feedback.current?.focus()
                else if (quickRevision) void sendRevision()
                else change({ decision: 'Changes requested' })
              }}
            >
              {quickRevision ? 'Send to Builder' : draft ? 'Request changes' : 'Add feedback'}
            </Button>
            <Button
              disabled={saving || !!repairBlock || !!visualBlock || decision.phase !== 'ready'}
              onClick={() => submit()}
            >
              <Check />
              Approve delivery
            </Button>
          </div>
          {task.decision === 'Changes requested' && (
            <Button variant="ghost" onClick={() => (task.goal ? openGoals() : go('Transcript'))}>
              {task.goal ? 'Review revision in Goals' : 'Continue in transcript'}
              <ChevronRight />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function CheckResult({
  result,
  recheck,
}: {
  result?: import('../../shared/rechecks').Criterion
  recheck: boolean
}) {
  if (!result || result.state === 'missing') return null
  if (recheck && result.state === 'pass')
    return (
      <span className="mt-1 block text-xs text-muted-foreground">
        Earlier result · {result.evidence}
      </span>
    )
  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      <span className={result.state === 'pass' ? 'text-emerald-400' : 'text-amber-400'}>
        {result.state === 'pass' ? 'Verified' : 'Needs work'}
      </span>{' '}
      · {result.evidence}
    </span>
  )
}
