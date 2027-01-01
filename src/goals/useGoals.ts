import { recheckMatches } from '../../shared/reviewRevision'
import { goalTask } from './goalTask.ts'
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
        action.action === 'recheck-delivery' ||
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
        action.action === 'recheck-delivery' ||
        action.action === 'revise-delivery'
          ? await sendGuide(action)
          : action.action === 'cancel-turn'
            ? await cancelTurn(action)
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
            fresh.push(goalTask(goal, index))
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
    const reactivate = () => void load({ action: 'list' })
    window.addEventListener('factory:resumed', reactivate)
    return () => {
      window.removeEventListener('factory:resumed', reactivate)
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
        | 'recheck-delivery'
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
      action.action !== 'revise-delivery' && action.action !== 'recheck-delivery'
        ? { ...action, receipt }
        : action,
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
    if (action.action === 'recheck-delivery') return recheckMatches(goal, action)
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

// The job is the idempotency key. After a lost reply read the exact
// assignment once. Never send a second interrupt against the current slot.
async function cancelTurn(action: Extract<z.infer<typeof loopRequest>, { action: 'cancel-turn' }>) {
  try {
    return await request<Goal[]>('goals', action)
  } catch (error) {
    const rows = await request<Goal[]>('goals', { action: 'list' }).catch(() => {
      throw error
    })
    const matches = rows
      .filter((g) => g.id === action.id)
      .flatMap((g) => g.steps.filter((s) => s.job === action.job))
    if (matches.length !== 1 || matches[0].cancellation !== 'cancelled') throw error
    return rows
  }
}
