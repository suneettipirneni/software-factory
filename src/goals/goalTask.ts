import { assignmentOrigin } from './assignment.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import { turns } from '../../shared/pipelines.ts'
import type { Goal } from '../../shared/loops.ts'
import type { Task } from '../tasks/types.ts'

export function goalTask(goal: Goal, index: number): Task {
  const step = goal.steps[index]
  const previous = goal.steps[index - 1]
  const retry = goal.verificationRetry
  const extraTurns = retry && goal.steps.slice(0, index).some((s) => s.job === retry.job) ? 4 : 0
  const agent = goal.pipeline?.steps[step.slot ?? 0]
  return {
    id: step.id,
    job: step.job,
    repo: goal.repo,
    branch: goal.decisions?.find((d) => d.job === step.job)?.checkout?.git?.branch ?? goal.repo,
    createdAt: step.started,
    startedAt: step.started,
    lastEvent: step.started,
    title: (step.agent || step.role) + ' · ' + goal.title,
    access: goal.write && step.role === 'Builder' ? 'workspace-write' : 'read-only',
    model: agent?.model,
    effort: agent?.effort || (step.role === 'Reviewer' ? 'high' : 'medium'),
    profile: step.agent || step.role,
    profileId: agent?.agent,
    profileRole: step.role,
    agent: 'Codex',
    source: 'Codex',
    stage: 'Planning',
    following: true,
    seconds: 0,
    entries: [{ kind: 'user', text: step.prompt }],
    base: 1,
    goal: goal.id,
    goalRole: step.role,
    goalCycle: step.cycle,
    acceptance: acceptanceChecks(goal, step.cycle, index).map((text) => ({
      text,
      done: false,
    })),
    handoff: {
      from: assignmentOrigin(goal, index).from,
      previous: previous?.id,
      channel: 'goals',
      topic: goal.title,
      turn:
        index +
        1 -
        goal.steps.slice(0, index).filter((s) => s.blockerId || s.cancellation === 'cancelled')
          .length,
      limit:
        extraTurns +
        turns(
          goal.guides?.find((g) => g.extensionFrom !== undefined && g.extensionFrom >= step.cycle)
            ?.extensionFrom ??
            goal.budget ??
            step.cycle,
          goal.pipeline,
        ),
    },
  }
}
