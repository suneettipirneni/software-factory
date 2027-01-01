import { latestWorkNote } from '../../shared/teamUpdate'
import { CopyGoalLink } from './CopyGoalLink'
import { useProjectWork, ProjectError } from '../production/ProjectWork'
import { deliveries } from './deliveryList'
import { ComparisonGoal, GoalStart } from './ComparisonGoal'
import { Landing } from '../production/Landing'
import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { TurnControl } from './TurnControl'
import { StageAssignment } from '../goals/StageAssignment'
import { stageResult, deliverySummary } from './handoffResult'
import { parseIntent } from '../../shared/intent'
import { IntentReview } from './IntentReview'
import { ChangingText } from '@/components/ui/changing-text'
import { ContinueCycle } from './ContinueCycle'
import { GoalNavigator } from './GoalNavigator'
import { DecisionHistory } from './DecisionHistory'
import { BlockerAnswer } from './BlockerAnswer'
import { RevisionRequest } from './RevisionRequest'
import { CycleCrew } from './CycleCrew'
import { AcceptanceProgress } from './AcceptanceProgress'
import { FlowProgress } from './Flow'
import { RepairReturn } from './RepairReturn'
import { sessionCode } from '../../shared/sessionCode.ts'
import {
  waitingQuestion,
  questionStatus,
  answerFor,
  goalPhase,
  goalProgress,
  goalTransition,
} from '../../shared/loops'
import { turns, type Pipeline } from '../../shared/pipelines'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { EditorSplit } from '../workspace/EditorSplit'
import { Portrait } from '../workspace/Crew'
import { BuilderReview } from './BuilderReview'
import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { goalDrafts } from './draftStore'
import { request } from '../workspace/storage'
import {
  BookOpen,
  Plus,
  Pause,
  Play,
  Square,
  ClipboardCheck,
  CircleAlert,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Progress } from '@/components/ui/progress'
import {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import { MessageResponse } from '@/components/ai-elements/message'
import { GoalDrafts } from './GoalDrafts'
import type { GoalDraft } from '../../shared/goalDrafts'
import { GoalComposer } from './GoalComposer'
import { RepairDetails } from './RepairContext'
import { ThreadContext } from './ThreadContext'
import type { Goal } from '../../shared/loops'
import { currentSource } from './teamBrief'
import type { TeamPost } from '../../shared/contracts'
import type { useGoals } from './useGoals'
import type { Task } from '../tasks/types'
import type { Connection } from '../../shared/contracts'
import './goals.css'

type GoalSeed = Pick<Goal, 'title' | 'instructions' | 'checks' | 'source' | 'visualReview'>
type GoalEditor =
  | { phase: 'idle'; savedDraftId?: string }
  | { phase: 'browsing' }
  | { phase: 'locating'; requestId: string }
  | { phase: 'editing'; draft?: GoalDraft; kit?: GoalSeed; team?: string }

export function Goals({
  showPost,
  demoActions,
  agents,
  teams,
  initialTeam,
  initialGoal,
  initialRepair,
  launchEnabled,
  posts,
  openSource,
  repo,
  control,
  tasks,
  show,
  connection,
}: {
  showPost: (post: TeamPost) => void
  demoActions?: import('../transcript/CycleArtifacts').DemoActions
  teams: Pipeline[]
  initialTeam?: string
  initialGoal?: string
  initialRepair?: string
  launchEnabled: boolean
  posts: TeamPost[]
  openSource: (g: Goal) => void
  agents: import('../workspace/library').RecordItem[]
  repo: string
  control: ReturnType<typeof useGoals>
  tasks: Task[]
  show: (t: Task, tab?: string) => void
  connection?: Connection
}) {
  const { goals, busy, load, error } = control
  const list = goals.filter((g) => repo === 'All projects' || g.repo === repo)
  const { desk, run, visit, openSkills } = useProjectWork()
  const items = deliveries(list, desk.data?.tickets ?? [])
  const [id, select] = useState(initialGoal ?? items[0]?.id)
  // Keep the inspected record stable when a different comparison finishes.
  if (!id && items.length) select(items[0].id)
  const selected = items.find((item) => item.id === id) ?? items[0]
  const landing = desk.screen === 'Landing' && desk.data?.landing
  function pick(id: string) {
    visit('Work')
    select(id)
    guide('')
  }

  const [editor, setEditor] = useState<GoalEditor>(() =>
    initialRepair
      ? { phase: 'locating', requestId: initialRepair }
      : initialTeam
        ? { phase: 'editing', team: initialTeam }
        : { phase: 'idle' },
  )
  useEffect(() => {
    if (editor.phase !== 'locating' || !connection) return
    let active = true
    const { requestId } = editor
    async function locate(project: string) {
      const rows = await goalDrafts({ action: 'list' })
      if (!active) return
      const draft = rows.find((d) => d.id === requestId && d.input.repo === project)
      if (draft) return setEditor({ phase: 'editing', draft })
      const goals = await request<Goal[]>('goals', { action: 'list' })
      if (!active) return
      const goal = goals.find((g) => g.requestId === requestId && g.repo === project)
      if (!goal) throw Error('The linked fix is no longer in this checkout.')
      pick(goal.id)
      setEditor({ phase: 'idle' })
    }
    void locate(connection.project).catch((e) => {
      if (!active) return
      toast.error(e.message)
      setEditor({ phase: 'idle' })
    })
    return () => {
      active = false
    }
  }, [editor, connection?.project])
  const [guidance, guide] = useState('')
  const goal = selected?.kind === 'team' ? selected.goal : undefined
  const final = goal?.steps.at(-1)
  const delivery =
    goal?.status === 'review' && final
      ? tasks.find(
          (t) =>
            t.id === final.id && t.job === final.job && t.repo === goal.repo && t.goal === goal.id,
        )
      : undefined
  const progress = goal && goalProgress(goal)
  const phase = goal && goalPhase(goal)
  const question = goal && waitingQuestion(goal)
  const stallTitle =
    goal?.verificationRetry && goal.verificationRetry.cycle === goal.cycle
      ? 'Read-only recheck failed'
      : goal?.stall?.kind === 'acceptance'
        ? 'Repeated acceptance gap'
        : 'Repeated check failure'
  const stall = phase === 'paused' ? goal?.stall : undefined
  const decision = delivery?.decision || (delivery?.stage === 'Done' ? 'Archived' : undefined)
  const revising = delivery?.decision === 'Changes requested'
  const active = goal?.status === 'running'
  const cancelled = phase === 'blocked' && final?.cancellation === 'cancelled'
  const retryJob = final?.cancellation ? final.job : stall?.job
  const canResume = goal && (!!goalTransition(goal, 'resume') || phase === 'recovering')
  function form(seed?: GoalSeed) {
    setEditor({ phase: 'editing', kit: seed })
  }
  return (
    <WorkspacePage flush className="ops goals">
      <WorkspaceToolbar>
        <h2>
          <span className="hidden sm:inline">Delivery </span>Goals
        </h2>
        {!!desk.data && (
          <Button variant="ghost" onClick={openSkills} aria-label="Project skills">
            <BookOpen />
            <span className="hidden sm:inline">Project skills</span>
          </Button>
        )}
        {connection && (
          <GoalDrafts
            key={connection.project}
            view={editor.phase === 'locating' ? 'idle' : editor.phase}
            savedDraftId={editor.phase === 'idle' ? editor.savedDraftId : undefined}
            onOpenChange={(open) => setEditor({ phase: open ? 'browsing' : 'idle' })}
            project={connection.project}
            edit={(draft) => setEditor({ phase: 'editing', draft })}
          />
        )}
        <Button disabled={!connection} onClick={() => form()}>
          <Plus />
          New goal
        </Button>
      </WorkspaceToolbar>
      {error && <p role="alert">{error}</p>}
      <ProjectError />
      {!selected && !landing ? (
        <GoalStart start={() => form()} disabled={!connection} create={form} />
      ) : (
        <div className="goal-layout">
          <EditorSplit name="goals">
            <GoalNavigator
              key={repo}
              tasks={tasks}
              goals={items}
              selected={landing ? undefined : selected?.id}
              landing={
                desk.data && (landing || desk.data.landing.queue.length)
                  ? {
                      count: desk.data.landing.queue.length,
                      selected: !!landing,
                      open: () => visit('Landing'),
                    }
                  : undefined
              }
              disabled={!connection}
              create={form}
              pick={pick}
            />
            {landing ? (
              <div className="production goal-work">
                <fieldset disabled={desk.phase === 'writing'}>
                  <Landing state={landing} run={run} />
                </fieldset>
              </div>
            ) : selected?.kind === 'comparison' ? (
              <ComparisonGoal
                key={selected.id}
                ticket={selected.ticket}
                posts={posts}
                showPost={showPost}
                tasks={tasks}
                show={show}
                pick={pick}
              />
            ) : goal && progress ? (
              <article className="team-goal">
                <header>
                  <Badge variant="outline">
                    {decision ||
                      (question && 'Answer needed') ||
                      (stall
                        ? 'Stalled'
                        : phase === 'approval'
                          ? 'Paused'
                          : goal.status === 'review'
                            ? 'Awaiting review'
                            : phase)}
                  </Badge>
                  <small>
                    {goal.pipeline && goal.pipeline.name + ' · '}
                    {goal.repo} · {goal.write ? 'Builder can edit' : 'Read only'}
                    {goal.reviewBuilders && ' · Review each Builder turn'}
                    {goal.factoryFlow && ' · Independent verification'}
                  </small>
                </header>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex-1">{goal.title}</h2>
                  <CopyGoalLink repo={goal.repo} id={goal.id} />
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!connection}
                    onClick={() => form(goal)}
                  >
                    <RotateCcw />
                    Reuse goal
                  </Button>
                </div>
                <FlowProgress goal={goal} />
                {goal.repair && <RepairDetails repair={goal.repair} />}
                {goal.repair?.origin && goal.repair.origin.id === goal.requestId && (
                  <RepairReturn key={goal.id} origin={goal.repair.origin} />
                )}
                {goal.source && (
                  <>
                    <ThreadContext source={goal.source} />
                    {currentSource(goal, posts) ? (
                      <Button size="sm" variant="outline" onClick={() => openSource(goal)}>
                        Open source thread
                      </Button>
                    ) : (
                      <small>
                        The original Team thread changed or is unavailable. Showing the saved
                        messages.
                      </small>
                    )}
                  </>
                )}
                {phase === 'approval' && <BuilderReview goal={goal} control={control} />}
                {(phase !== 'approval' || goal.proposal?.from != null) && (
                  <p>{goal.instructions}</p>
                )}
                <CycleCrew
                  demoActions={connection?.project === goal.repo ? demoActions : undefined}
                  key={'crew-' + goal.id}
                  goal={goal}
                  tasks={tasks}
                  inspect={(t) => show(t, 'Transcript')}
                />
                {goal.verificationRetry?.continueWith &&
                  goal.verificationRetry.cycle === goal.cycle &&
                  goal.status !== 'review' &&
                  goal.status !== 'exhausted' &&
                  goal.status !== 'stopped' &&
                  !goal.stall && (
                    <span className="text-xs text-muted-foreground">
                      Rechecking · If a test or criterion fails on a stable checkout, return to
                      Builder · {goal.write ? 'Workspace write' : 'Read only'}
                    </span>
                  )}
                <div className="cycle">
                  <strong>
                    Cycle {goal.cycle}
                    {cycleSuffix(goal.budget)}
                  </strong>
                  <span>
                    <ChangingText>{progress.completed}</ChangingText>{' '}
                    {goal.verificationRetry
                      ? 'assignments'
                      : progress.completed === 1
                        ? 'turn'
                        : 'turns'}{' '}
                    complete · <ChangingText>{progress.checked}</ChangingText>/
                    <ChangingText>{progress.testers}</ChangingText> Tester checks
                  </span>
                </div>
                {goal.budget !== null && (
                  <Progress
                    value={
                      goal.status === 'review'
                        ? 100
                        : Math.min(
                            100,
                            (progress.completed * 100) / turns(goal.budget, goal.pipeline),
                          )
                    }
                  />
                )}
                {phase !== 'approval' && (
                  <>
                    {!question && !revising && (
                      <p>
                        {decision
                          ? delivery?.reviewAutomation === 'approved'
                            ? 'Automatically approved locally'
                            : 'Operator decision · ' + decision
                          : deliverySummary(goal, progress)}
                      </p>
                    )}
                    <BuilderReview goal={goal} control={control} />
                  </>
                )}
                {stall && (
                  <figure className="goal-stall">
                    <figcaption>
                      <CircleAlert aria-hidden className="size-3.5" />
                      {stallTitle}
                    </figcaption>
                    <pre aria-label={stallTitle} tabIndex={0}>
                      {stall.evidence}
                    </pre>
                  </figure>
                )}
                {delivery && !revising && (
                  <Button
                    className="justify-self-start"
                    variant={decision ? 'outline' : 'default'}
                    onClick={() => show(delivery, 'Review')}
                  >
                    <ClipboardCheck />
                    {decision ? 'View delivery record' : 'Review delivery'}
                  </Button>
                )}
                {delivery && revising && (
                  <RevisionRequest
                    edit={() => show(delivery, 'Review')}
                    goal={goal}
                    task={delivery}
                    control={control}
                    available={launchEnabled && goal.repo === connection?.project}
                  />
                )}
                <BlockerAnswer
                  goal={goal}
                  control={control}
                  available={launchEnabled && goal.repo === connection?.project}
                />
                <DecisionHistory
                  goal={goal}
                  tasks={tasks}
                  inspect={(task) => show(task, 'Transcript')}
                />
                <AcceptanceProgress
                  key={'checks-' + goal.id}
                  goal={goal}
                  tasks={tasks}
                  inspect={(task, tab) => show(task, tab ?? 'Transcript')}
                />
                {goalTransition(goal, 'extend-cycle') && final && (
                  <ContinueCycle
                    key={final.job}
                    goal={goal}
                    job={final.job}
                    control={control}
                    available={launchEnabled && goal.repo === connection?.project}
                  />
                )}
                {canResume && (
                  <Textarea
                    aria-label="Additional guidance"
                    value={guidance}
                    onChange={(e) => guide(e.target.value)}
                    placeholder={
                      stall
                        ? 'Suggest a different fix or a focused check…'
                        : 'Steer the next attempt…'
                    }
                    maxLength={4000}
                  />
                )}
                <div className="flex flex-wrap gap-1.5">
                  {active && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => load({ action: 'pause', id: goal.id })}
                    >
                      <Pause />
                      Pause after turn
                    </Button>
                  )}
                  <TurnControl
                    goal={goal}
                    control={control}
                    editor={{ guidance, clear: () => guide('') }}
                  />
                  {canResume && !cancelled && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        if (await load({ action: 'resume', id: goal.id, job: retryJob, guidance }))
                          guide('')
                      }}
                    >
                      <Play />
                      {stall ? 'Resume with cycle ' + (goal.cycle + 1) : 'Resume goal'}
                    </Button>
                  )}
                  {phase !== 'approval' && goalTransition(goal, 'stop') && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => load({ action: 'stop', id: goal.id })}
                    >
                      <Square />
                      Stop goal
                    </Button>
                  )}
                </div>
                <h3>Handoffs</h3>
                <Trace className="goal-handoffs">
                  {goal.steps.toReversed().map((s, i) => {
                    const task = tasks.find((t) => t.id === s.id && t.job === s.job)
                    const issue = s.verification && s.verification.state !== 'checked'
                    const running = !s.outcome && task?.following
                    const next = goal.steps[goal.steps.length - i]
                    const { phase: state, label: result } = stageResult(s, next)
                    const answer = answerFor(goal, s)
                    const unsuccessful = state === 'revise' || state === 'interrupted'
                    const plan = s.planning === 'ready' ? parseIntent(s.summary) : undefined
                    const handoff = latestWorkNote(s.teamUpdates)
                    return (
                      <TraceCollapsible key={s.job} defaultOpen={!i && !decision}>
                        <TraceCollapsibleTrigger>
                          <TraceLine
                            status={unsuccessful ? 'error' : running ? 'running' : undefined}
                          >
                            <TraceIcon className="size-6">
                              <Portrait name={s.role} />
                            </TraceIcon>
                            <TraceTitle>
                              {s.agent && s.agent !== s.role && !s.agent.startsWith(s.role + ' · ')
                                ? s.agent + ' · ' + s.role
                                : s.agent || s.role}{' '}
                              · Cycle {s.cycle}
                            </TraceTitle>
                            <TraceDescription>
                              {questionStatus(goal, s) ||
                                (running
                                  ? task.stage
                                  : state === 'revise' && issue
                                    ? s.verification?.state
                                    : result)}
                            </TraceDescription>
                          </TraceLine>
                        </TraceCollapsibleTrigger>
                        {handoff && question?.job !== s.job && (
                          <div className="goal-handoff-note py-1 pr-2 text-[13px] leading-5 text-foreground/85 wrap-anywhere">
                            {handoff.body}
                            {answer && (
                              <p className="mt-1 text-muted-foreground whitespace-pre-wrap">
                                <strong>You</strong> · {goal.feedback[answer.index]}
                              </p>
                            )}
                          </div>
                        )}
                        <TraceCollapsibleContent>
                          {s.duty && <StageAssignment duty={s.duty} checks={goal.checks} />}
                          {s.verification && (
                            <p className={issue ? 'text-amber-300' : 'text-muted-foreground'}>
                              {s.verification.reason}
                            </p>
                          )}
                          {plan?.phase === 'ready' ? (
                            <IntentReview plan={plan} lead={s} />
                          ) : s.criteria && s.summary ? (
                            <TraceCollapsible>
                              <TraceCollapsibleTrigger>
                                Full reviewer report
                              </TraceCollapsibleTrigger>
                              <TraceCollapsibleContent>
                                <MessageResponse mode="static" components={{ img: () => null }}>
                                  {s.summary}
                                </MessageResponse>
                              </TraceCollapsibleContent>
                            </TraceCollapsible>
                          ) : (
                            <MessageResponse mode="static" components={{ img: () => null }}>
                              {s.summary ||
                                task?.entries.findLast((e) => e.kind === 'assistant')?.text ||
                                'Awaiting a report…'}
                            </MessageResponse>
                          )}
                          {!!s.evidence?.length && (
                            <TraceCollapsible>
                              <TraceCollapsibleTrigger>
                                Command evidence · {s.evidence.length}
                              </TraceCollapsibleTrigger>
                              <TraceCollapsibleContent>
                                <pre>{s.evidence.join('\n\n')}</pre>
                              </TraceCollapsibleContent>
                            </TraceCollapsible>
                          )}
                          {task && (
                            <Button size="sm" variant="link" onClick={() => show(task)}>
                              Inspect {sessionCode(task.id)}
                              <ArrowUpRight />
                            </Button>
                          )}
                        </TraceCollapsibleContent>
                      </TraceCollapsible>
                    )
                  })}
                </Trace>
              </article>
            ) : null}
          </EditorSplit>
        </div>
      )}
      {editor.phase === 'editing' && connection && (
        <GoalComposer
          onTicket={(id) => {
            pick(id)
            setEditor({ phase: 'idle' })
          }}
          draft={editor.draft}
          launchEnabled={launchEnabled}
          initialTeam={editor.team}
          agents={agents}
          teams={teams}
          seed={editor.kit}
          control={control}
          connection={connection}
          close={() => setEditor({ phase: 'idle', savedDraftId: editor.draft?.id })}
          cancel={() => setEditor({ phase: editor.draft ? 'browsing' : 'idle' })}
          started={(g) => {
            pick(g.id)
            setEditor({ phase: 'idle' })
          }}
        />
      )}
    </WorkspacePage>
  )
}
