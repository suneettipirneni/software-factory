import { useEffect, useReducer, useRef, useState } from 'react'
import { toast } from 'sonner'
import { draftInput, type GoalDraft } from '../../shared/goalDrafts'
import { goalInput, type Goal, type GoalInput } from '../../shared/loops'
import type { useGoals } from './useGoals'
import { consumeDraft, goalDrafts } from './draftStore'
import { launchTransition } from './goalLaunch'

type Control = ReturnType<typeof useGoals>
type Props = {
  draft?: GoalDraft
  control: Control
  project: string
  close: () => void
  started: (g: Goal) => void
}
export function useGoalLaunch({ draft, control, project, close, started }: Props) {
  const [id] = useState(() => draft?.id ?? crypto.randomUUID())
  const [launch, send] = useReducer(launchTransition, {
    phase: 'editing',
    revision: draft?.revision,
  })
  const pending = useRef(false)
  const active = useRef(true)
  const handled = useRef(false)
  const existing = control.goals.find((g) => g.requestId === id && g.repo === project)
  const accepted =
    existing && launchTransition(launch, { type: 'accepted', goal: existing }).phase === 'accepted'
      ? existing
      : undefined
  const conflict = !!existing && !accepted
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (!accepted || handled.current) return
    handled.current = true
    send({ type: 'accepted', goal: accepted })
    consumeDraft(id)
    started(accepted)
  }, [accepted, id, started])
  const submitting = launch.phase === 'submitting'
  const busy =
    launch.phase === 'saving' ||
    submitting ||
    launch.phase === 'accepted' ||
    launch.phase === 'saved'
  async function run(intent: 'save' | 'start', input: GoalInput) {
    if (pending.current || busy || existing || handled.current) return
    if (intent === 'start' && control.busy) return
    let checkpoint: Pick<GoalDraft, 'input' | 'revision'>
    if (launch.phase === 'uncertain') {
      if (intent !== 'start') return
      send({ type: 'retry' })
      checkpoint = launch
    } else {
      const result = (intent === 'save' ? draftInput : goalInput).safeParse(input)
      if (!result.success) {
        const field = result.error.issues[0].path[0]
        send({
          type: 'failed',
          message:
            field === 'checks'
              ? 'Add 1–12 criteria, up to 500 characters per line.'
              : field === 'source'
                ? 'Select up to 12 messages totaling at most 8,000 characters.'
                : 'Check the title, instructions and pipeline.',
        })
        return
      }
      pending.current = true
      send({ type: 'save', intent })
      try {
        const rows = await goalDrafts({
          action: 'save',
          id,
          revision: launch.revision,
          input: result.data,
        })
        if (!active.current || handled.current) return
        const saved = rows.find((row) => row.id === id && row.input.repo === project)
        if (!saved || JSON.stringify(saved.input) !== JSON.stringify(result.data))
          throw Error('Draft receipt does not match. Reopen Drafts before continuing.')
        checkpoint = saved
        send({ type: 'persisted', draft: saved })
        if (intent === 'save') {
          toast.success('Draft saved in Goals', { id })
          close()
          return
        }
      } catch (error) {
        if (!active.current || handled.current) return
        send({
          type: 'failed',
          cause: error,
          message:
            error instanceof Error
              ? error.message
              : 'Could not save the draft. Check Drafts and retry.',
        })
        return
      } finally {
        pending.current = false
      }
    }
    pending.current = true
    try {
      const ok = await control.load({
        action: 'start',
        requestId: id,
        draftRevision: checkpoint.revision,
        input: checkpoint.input,
      })
      if (!ok)
        send({
          type: 'failed',
          message: 'Draft saved. Another action is in progress. Retry when ready.',
        })
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) send({ type: 'disconnected' })
      else
        send({
          type: 'failed',
          message: error instanceof Error ? error.message : 'Failed to start goal.',
        })
    } finally {
      pending.current = false
    }
  }
  return { launch, busy, run, conflict }
}
