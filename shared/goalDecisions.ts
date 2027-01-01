import type { Goal, Step } from './loops.ts'
import { latestWorkNote, teamUpdate } from './teamUpdate.ts'

// Resolve against the original journal assignment. A later copy of the
// question in a transcript or a Team quote is never a source of guidance.
export function goalDecisions(goal: Goal) {
  const guides = goal.guides ?? []
  return guides
    .flatMap((guide) => {
      if (!guide.blockerId || guide.required || guide.revision) return []
      const matches = goal.steps.filter((step) => step.job === guide.job)
      const step = matches[0]
      if (
        matches.length !== 1 ||
        step.outcome !== 'completed' ||
        step.blockerId !== guide.blockerId
      )
        return []
      if (
        guides.some(
          (other) =>
            other !== guide &&
            (other.receipt === guide.receipt ||
              other.index === guide.index ||
              other.blockerId === guide.blockerId),
        )
      )
        return []
      const note = teamUpdate.safeParse(latestWorkNote(step.teamUpdates)).data
      const text = goal.feedback[guide.index]
      if (
        !note ||
        note.kind !== 'blocker' ||
        note.id !== guide.blockerId ||
        note.repo !== goal.repo ||
        note.job !== step.job ||
        note.source !== step.id ||
        note.author !== (step.agent || step.role) ||
        !Number.isInteger(guide.index) ||
        !text?.trim()
      )
        return []
      return [{ step, question: note.body, author: note.author, text, guide }]
    })
    .sort((a, b) => a.guide.index - b.guide.index)
}

export type GoalDecision = ReturnType<typeof goalDecisions>[number]

// A receipt attests to brief inclusion only. It does not certify that an
// agent followed the decision, nor that any acceptance criterion passed.
export function decisionBriefs(goal: Goal, decision: GoalDecision): Step[] {
  const offset = goal.steps.indexOf(decision.step)
  if (offset < 0) return []
  const receipt = decision.guide.receipt
  return goal.steps
    .slice(offset + 1)
    .filter(
      (step, i) =>
        step.decisionReceipts?.includes(receipt) || (i === 0 && step.answerReceipt === receipt),
    )
}
