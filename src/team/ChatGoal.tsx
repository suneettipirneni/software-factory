import { usageModels, type TeamUsage } from '../../shared/teamUsage'
import { relatedWork } from '../../shared/production/lifecycleLearning'
import { LifecycleLearning } from './LifecycleLearning'
import { GoalCheckout, useGoalCheckout } from './GoalCheckout'
import { triageBrief } from '../../shared/issueTriage'
import { useBoard } from '../board/useBoard'
import { issueSnapshot, availableIssue } from '../../shared/board'
import { requestedIssues } from '../../shared/boardIntent'
import { useEffect, useState } from 'react'
import { AssignedTeam } from './AssignedTeam'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { staffProject } from '../../shared/production/staffing'
import type { RecordItem } from '../../shared/contracts'
import type { ModelChoice } from '../../shared/models'
import { originStatus } from '../../shared/production/intake'
import { preferredModels } from '../../shared/production/agentRuntime'
import { comparisonModels } from '../goals/comparison'
import { ProjectError, useProjectWork } from '../production/ProjectWork'
import { request } from '../workspace/storage'
import { chatComparison, chatSettings, type confirmedGoal, type GoalOffer } from './goalRequest'

export function useChatGoal(
  project: string,
  agents: RecordItem[],
  offer?: GoalOffer,
  usage: TeamUsage = 'Everyday',
) {
  const { desk, run, openSkills, openSettings } = useProjectWork()
  const { board, error: boardError, open: openBoard } = useBoard()
  const data = desk.project === project ? desk.data : undefined
  const settings = data && chatSettings(data.skills, data.suggestedCheck)
  const [catalog, setCatalog] = useState<{ project: string; models: string[]; error?: string }>()
  const checkout = useGoalCheckout(offer && data ? project + '\0' + offer.answer.id : undefined)
  // Setup changes the checkout identity and invalidates in-flight model requests.
  const load =
    !!offer &&
    !!settings &&
    (checkout.state.phase === 'ready' || checkout.empty) &&
    catalog?.project !== project
  useEffect(() => {
    if (!load) return
    const controller = new AbortController()
    request<ModelChoice[]>('models', {}, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setCatalog({ project, models: comparisonModels(rows) })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setCatalog({ project, models: [], error: error.message })
      })
    return () => controller.abort()
  }, [load, project])
  if (!offer || !data) return
  const codes = offer.triage ? [offer.triage] : requestedIssues([...offer.history, offer.request])
  const code = codes[0]
  let issue: ReturnType<typeof availableIssue> | undefined
  let problem
  if (codes.length > 1) problem = 'Choose one issue to take on first.'
  else if (code) {
    if (!board || boardError) problem = boardError || 'Looking up ' + code + '…'
    else
      try {
        issue = availableIssue(board, code)
      } catch (e) {
        problem = (e as Error).message
      }
  }
  const owner = issue?.assignee
  const prior = relatedWork(data, issue ? issue.title + ' ' + offer.action : offer.action)
  const team = staffProject(
    agents.filter((a) => !a.repo || a.repo === project),
    offer.triage && issue
      ? triageBrief(issue)
      : [
          ...offer.history.map((p) => p.body),
          offer.request.body,
          offer.answer.body,
          offer.action,
          issue?.title,
          issue?.description,
        ].join(' '),
    data.experience?.stack ?? [],
    data.staffing,
    data.experience?.skills,
    owner,
    prior.builders,
  )
  if (
    offer.triage &&
    issue &&
    ![team.delivery, team.lead, team.quality].some(
      (a) => a && a.id === issue.triage?.manager && a.name === offer.answer.author,
    )
  )
    problem = 'The manager changed. Discuss this issue with the current team.'
  const models =
    catalog?.project === project
      ? preferredModels(usageModels(catalog.models, usage), team, true)
      : undefined
  if (catalog?.project === project && catalog.models.length && !models?.length)
    problem = 'No available model fits ' + usage + '. Choose another preset in Manage team.'
  const ready = settings && !!models?.length
  if (
    owner &&
    ![team.lead, team.delivery, team.quality, ...team.reviewers, ...team.builders].some(
      (p) => p?.id === owner,
    )
  )
    problem = 'The assigned person is unavailable. Review the issue before starting.'
  const setup =
    (issue || settings) &&
    !problem &&
    !load &&
    !ready &&
    (checkout.state.phase === 'ready' || checkout.empty)
      ? settings
        ? {
            label: 'Check again',
            open: () => setCatalog(undefined),
            profile: openSettings,
            message:
              catalog?.error ||
              'Your team couldn’t connect to Codex. Check your sign-in and try again.',
          }
        : {
            label: 'Project skills',
            open: openSkills,
            message: 'Add a verification command on its own line in Empirical research.',
          }
      : undefined
  if (setup) problem = setup.message
  const noBuilder = team.builders.length === 0
  const busy =
    (checkout.state.phase !== 'ready' && !checkout.empty) ||
    !!problem ||
    noBuilder ||
    desk.phase === 'writing' ||
    data.trials.some((t) => t.phase === 'running')
  return {
    offer,
    issue,
    code,
    problem,
    setup,
    openBoard,
    team,
    noBuilder,
    hints: prior.hints,
    checkout,
    loading: load || checkout.state.phase === 'checking',
    busy,
    verify: ready ? settings.verify : undefined,
    sharedModel: !!models?.length && models.length < 4,
    starting:
      desk.phase === 'writing' ||
      checkout.state.phase === 'saving' ||
      checkout.state.phase === 'preparing',
    async start(brief: ReturnType<typeof confirmedGoal>, configure: (value: typeof brief) => void) {
      if (busy) return
      if (!ready) return configure(brief)
      if (checkout.empty && !(await checkout.prepareEmpty())) return
      const action = {
        ...chatComparison(brief, settings, models),
        boardIssue: issue?.id,
        boardSnapshot: issue && issueSnapshot(issue),
        crew: team,
      }
      const saved = await run(action)
      if (!saved) return
      const id = saved.tickets.find((t) => originStatus(t, action.origin) === 'linked')?.id
      if (!id) return
      if (data.tickets.some((t) => t.id === id))
        toast.info('Linked to the open goal. No extra run started.')
      return id
    },
  }
}

export function ChatGoal({
  goal,
  reply,
  typed,
  retry,
}: {
  retry: boolean
  goal: NonNullable<ReturnType<typeof useChatGoal>>
  reply: (choice: 'accept' | 'decline') => void
  typed?: 'accept' | 'decline'
}) {
  // Bind a combined setup/start click to the exact conversation and brief.
  // A navigation, changed request, new blocker or failed setup retires it.
  const [authorized, setAuthorized] = useState<string>()
  const target = JSON.stringify([
    goal.offer.answer.id,
    goal.offer.answer.created,
    goal.offer.answer.repo,
    goal.offer.action,
    goal.issue && issueSnapshot(goal.issue),
  ])
  useEffect(() => {
    if (!authorized) return
    if (
      authorized !== target ||
      typed !== 'accept' ||
      goal.checkout.state.phase !== 'ready' ||
      goal.problem ||
      goal.noBuilder
    ) {
      setAuthorized(undefined)
    } else if (!goal.busy && !goal.loading) {
      setAuthorized(undefined)
      if (goal.verify) reply('accept')
    }
  }, [authorized, target, typed, goal, reply])
  return (
    <div
      role="group"
      aria-label="Goal proposal"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-1.5 text-xs"
    >
      {typed !== 'decline' &&
      !goal.checkout.empty &&
      goal.checkout.state.phase !== 'ready' &&
      goal.checkout.state.phase !== 'checking' ? (
        <GoalCheckout
          checkout={goal.checkout}
          start={
            typed === 'accept' && !goal.problem && !goal.noBuilder
              ? () => setAuthorized(target)
              : undefined
          }
          decline={typed === 'accept' ? undefined : () => reply('decline')}
        />
      ) : (
        <>
          <div className="min-w-40 flex-1 wrap-anywhere" role="status">
            <p className="text-[13px] font-medium">
              {retry && typed !== 'decline'
                ? goal.starting
                  ? 'Starting work…'
                  : 'Resume this request'
                : typed === 'decline'
                  ? 'Leave it here'
                  : typed === 'accept'
                    ? 'Confirm this goal'
                    : goal.team.builders.length
                      ? goal.team.builders.map((a) => a.name).join(' and ') + ' will build this'
                      : 'Project team'}
            </p>
            {retry && <ProjectError />}
            <p className="mt-0.5 text-muted-foreground">
              {retry && goal.starting ? (
                'Checking the handoff…'
              ) : goal.checkout.state.phase === 'checking' ? (
                'Checking project…'
              ) : goal.problem ? (
                goal.problem
              ) : goal.noBuilder ? (
                'Bring an engineer onto this project in Project team.'
              ) : goal.busy ? (
                'Waiting for the current operation to finish.'
              ) : goal.loading ? (
                'Checking availability…'
              ) : goal.verify ? (
                <>
                  {goal.checkout.empty &&
                    'We’ll set up local version history in this empty folder. '}
                  We’ll build and test a separate copy. You can ask for changes before anything is
                  merged.
                  {goal.sharedModel &&
                    ' Some teammates will use the same model in separate sessions.'}
                </>
              ) : (
                'Review the project setup before starting.'
              )}
            </p>
            {goal.code && !goal.offer.triage && (
              <Button size="xs" variant="link" onClick={() => goal.openBoard(goal.code)}>
                {goal.code} {goal.issue?.title}
              </Button>
            )}
            <AssignedTeam crew={goal.team} />
            {typed !== 'decline' && !goal.busy && goal.verify && (
              <LifecycleLearning hints={goal.hints} />
            )}
          </div>
          <div className="flex items-center gap-1">
            {typed !== 'accept' && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={goal.starting}
                onClick={() => reply('decline')}
              >
                Not now
              </Button>
            )}
            {typed !== 'decline' &&
              (goal.setup ? (
                <>
                  {goal.setup.profile && (
                    <Button variant="outline" size="sm" onClick={goal.setup.profile}>
                      Settings
                    </Button>
                  )}
                  <Button size="sm" onClick={goal.setup.open}>
                    {goal.setup.label}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  title={goal.verify}
                  disabled={goal.busy || goal.loading}
                  onClick={() => reply('accept')}
                >
                  <Check />
                  {goal.verify ? (retry ? 'Retry start' : 'Yes, go ahead') : 'Set up goal'}
                </Button>
              ))}
          </div>
        </>
      )}
    </div>
  )
}
