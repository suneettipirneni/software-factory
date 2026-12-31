import type { Task } from '../tasks/types.ts'

// Only the editable operator fields can cross into a new goal. Never use
// entries[0]: it may include a playbook, external evidence and agent policy.
export function sessionBrief(task: Task, project: string) {
  if (
    task.repo !== project ||
    task.source !== 'Codex' ||
    !task.job ||
    task.following ||
    task.outcome !== 'completed' ||
    (task.stage !== 'Done' && task.stage !== 'Review') ||
    task.goal ||
    task.side ||
    task.handoff ||
    task.automation ||
    task.report ||
    task.delegation ||
    task.investigation ||
    task.requires?.length ||
    task.replaces ||
    task.browser ||
    task.title.length > 120 ||
    (task.instructions?.length ?? 0) > 16000
  )
    return
  const checks = task.acceptance?.map((c) => c.text) ?? []
  if (checks.length > 12 || checks.some((text) => text.length > 500 || /[\r\n]/.test(text))) return
  return {
    project,
    session: task.id,
    job: task.job,
    seed: { title: task.title, instructions: task.instructions ?? '', checks },
  }
}
