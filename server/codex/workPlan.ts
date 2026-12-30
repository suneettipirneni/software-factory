import type { Step } from '../../shared/loops.ts'
import { z } from 'zod'

const input = z.strictObject({
  steps: z.array(z.string().trim().min(1).max(180)).min(2).max(10),
  completed: z.number().int().min(0).max(10),
})

export const workPlanTool = {
  type: 'function',
  name: 'factory_plan',
  description:
    'Publish the current work plan in the local session. Send the full ordered list of short, user-visible milestones and the number of consecutive steps actually completed. The next step is active. Update at milestones and after verification. No private reasoning, command output, credentials or external actions.',
  inputSchema: z.toJSONSchema(input),
}

type Receipt = { success: boolean; text: string }
export type PlanStep = { step: string; status: 'pending' | 'inProgress' | 'completed' }
type State = { phase: 'draft' } | { phase: 'active' | 'complete'; snapshot: string }

// Tool calls may be replayed after an update. Acknowledge the original
// receipt without rewinding progress. A new call can revise a plan.
export function workPlan(publish: (steps: PlanStep[]) => void) {
  let state: State = { phase: 'draft' }
  const receipts = new Map<string, string>()
  return (id: string, raw: unknown): Receipt => {
    const parsed = input.safeParse(raw)
    if (
      !parsed.success ||
      parsed.data.completed > parsed.data.steps.length ||
      new Set(parsed.data.steps).size !== parsed.data.steps.length
    )
      return {
        success: false,
        text: 'Send 2–10 distinct milestones and a completed count within that list.',
      }
    const { steps, completed } = parsed.data
    const snapshot = JSON.stringify(parsed.data)
    const known = receipts.get(id)
    if (known)
      return known === snapshot
        ? { success: true, text: 'Already recorded.' }
        : { success: false, text: 'Use a new call to revise the plan.' }
    if (receipts.size >= 100) return { success: false, text: 'Plan update limit reached.' }
    receipts.set(id, snapshot)
    if (state.phase === 'draft' || state.snapshot !== snapshot) {
      state = { phase: completed === steps.length ? 'complete' : 'active', snapshot }
      publish(
        steps.map((step, i) => ({
          step,
          status: i < completed ? 'completed' : i === completed ? 'inProgress' : 'pending',
        })),
      )
    }
    return {
      success: true,
      text: completed + ' of ' + steps.length + ' milestones recorded as complete.',
    }
  }
}

export function hasOpenMilestones(step: Step) {
  return step.role === 'Builder' && !!step.milestones?.some((m) => m.status !== 'completed')
}
