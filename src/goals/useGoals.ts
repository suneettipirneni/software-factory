import { assignmentOrigin } from './assignment.ts'
import { acceptanceChecks } from '../../shared/rechecks.ts'
import { turns } from '../../shared/pipelines'
import { useState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { connected, request, flushWrites } from '../workspace/storage'
import type { Goal, loopRequest } from '../../shared/loops'
import type { z } from 'zod'
import type { Task } from '../tasks/types'

export function useGoals(setTasks: React.Dispatch<React.SetStateAction<Task[]>>) {
  const [goals, set] = useState<Goal[]>([])
  const [activity, transition] = useState<'idle' | 'submitting'>('idle')
  const busy = activity === 'submitting'
  const submitting = useRef(false)
  const [error, warn] = useState('')
  const [failure, rejectDecision] = useState<{ proposal: string; message: string }>()
  const decisionError = (id: string) => (failure?.proposal === id ? failure.message : undefined)
  const revision = useRef(0)
  async function load(action: z.infer<typeof loopRequest>) {
    const interactive = action.action !== 'list'
    // Both the Team thread and the Goals view can issue decisions. Keep poll
    // responses and duplicate clicks from superseding an in-flight decision.
    if (submitting.current) return false
    if (interactive) {
      submitting.current = true
      transition('submitting')
    }
    const n = ++revision.current
    try {
      if (
        action.action === 'extend-cycle' ||
        action.action === 'retry-stall' ||
        action.action === 'answer-blocker' ||
        action.action === 'revise-delivery' ||
        (action.action === 'start' && action.input.source)
      )
        await flushWrites()
      const rows =
        action.action === 'extend-cycle' ||
        action.action === 'retry-stall' ||
        action.action === 'answer-blocker' ||
        action.action === 'guide' ||
        action.action === 'require-check' ||
        action.action === 'revise-delivery'
          ? await sendGuide(action)
          : await request<Goal[]>('goals', action)
      if (n !== revision.current) return false
      set(rows)
      rejectDecision((old) =>
        old && rows.some((g) => g.proposal?.id === old.proposal) ? old : undefined,
      )
      warn('')
      setTasks((old) => {
        const known = new Set(old.map((t) => t.job))
        const ids = new Set(old.map((t) => t.id))
        const fresh: Task[] = []
        for (const goal of rows)
          goal.steps.forEach((step, index) => {
            if (known.has(step.job) || ids.has(step.id)) return
            const previous = goal.steps[index - 1]
            const agent = goal.pipeline?.steps[step.slot ?? 0]
            fresh.push({
              id: step.id,
              job: step.job,
              repo: goal.repo,
              branch:
                goal.decisions?.find((d) => d.job === step.job)?.checkout?.git?.branch ?? goal.repo,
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
                turn: index + 1 - goal.steps.slice(0, index).filter((s) => s.blockerId).length,
                limit: turns(
                  goal.guides?.find(
                    (g) => g.extensionFrom !== undefined && g.extensionFrom >= step.cycle,
                  )?.extensionFrom ?? goal.budget,
                  goal.pipeline,
                ),
              },
            })
          })
        return fresh.length ? [...fresh.sort((a, b) => b.createdAt! - a.createdAt!), ...old] : old
      })
      return true
    } catch (e) {
      if (n !== revision.current) return false
      // The launch dialog retains its own failure across background refreshes.
      if (action.action === 'start') throw e
      const message = e instanceof Error ? e.message : 'Could not load goals.'
      if ('proposal' in action) {
        // The review card owns the failure. Toasting here obscures the
        // approval buttons and polling would clear a shared error.
        rejectDecision({ proposal: action.proposal, message })
      } else {
        warn(message)
        if (interactive) toast.error(message)
      }
      return false
    } finally {
      if (interactive) {
        submitting.current = false
        transition('idle')
      }
    }
  }
  const cadence = goals.some((g) => g.status === 'running')
    ? 1200
    : goals.some((g) => g.proposal)
      ? 3500
      : 10000
  useEffect(() => {
    if (!connected || busy) return
    let canceled = false,
      timer: number
    async function refresh() {
      await load({ action: 'list' })
      if (!canceled) timer = window.setTimeout(refresh, cadence)
    }
    void refresh()
    return () => {
      canceled = true
      clearTimeout(timer)
    }
  }, [busy, cadence])
  return { goals, busy, error, decisionError, load }
}

// A dropped HTTP response must never cause a second instruction. Only clear
// the editor if the journal identifies this exact submission, even after the
// next agent has started or another window has sent identical text.
async function sendGuide(
  action: Extract<
    z.infer<typeof loopRequest>,
    {
      action:
        | 'extend-cycle'
        | 'retry-stall'
        | 'answer-blocker'
        | 'guide'
        | 'require-check'
        | 'revise-delivery'
    }
  >,
) {
  const receipt =
    action.action === 'extend-cycle' ||
    action.action === 'retry-stall' ||
    action.action === 'answer-blocker'
      ? action.receipt
      : crypto.randomUUID()
  let rows: Goal[]
  try {
    rows = await request<Goal[]>(
      'goals',
      action.action !== 'revise-delivery' ? { ...action, receipt } : action,
    )
  } catch (error) {
    rows = await request<Goal[]>('goals', { action: 'list' }).catch(() => {
      throw error
    })
    if (!confirmed(rows)) throw error
    return rows
  }
  if (!confirmed(rows)) throw Error('Missing guidance receipt. Check Team before retrying.')
  return rows

  function confirmed(rows: Goal[]) {
    const goal = rows.find((g) => g.id === action.id)
    if (action.action === 'revise-delivery')
      return goal?.guides?.some(
        (g) => g.revision && g.job === action.job && goal.feedback[g.index] === action.guidance,
      )
    const from = action.from
    if (
      !goal ||
      (from &&
        (goal.repo !== from.repo ||
          goal.source?.root !== from.root ||
          goal.source.channel !== from.channel))
    )
      return false
    return goal.guides?.some(
      (g) =>
        g.receipt === receipt &&
        !!g.retry === (action.action === 'retry-stall' || action.action === 'extend-cycle') &&
        g.extensionFrom === (action.action === 'extend-cycle' ? action.budget : undefined) &&
        g.blockerId === (action.action === 'answer-blocker' ? action.blockerId : undefined) &&
        !!g.required === (action.action === 'require-check') &&
        g.promotes === (action.action === 'require-check' ? action.promotes : undefined) &&
        g.job === action.job &&
        g.thread === (from ? 'source' : 'goal') &&
        goal.feedback[g.index] === action.guidance,
    )
  }
}
