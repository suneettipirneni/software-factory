import { useCallback, useEffect, useReducer, useRef } from 'react'
import { flushWrites, request } from '../workspace/storage'
import type { ProductionAction, ProductionState } from '../../shared/production/contracts'
import { originStatus } from '../../shared/production/intake'
import { deskTransition, type Screen } from './desk'

function download(script: string) {
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'check.mjs'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function useProduction(project?: string) {
  const [desk, dispatch] = useReducer(deskTransition, {
    phase: 'idle',
    token: 0,
    screen: 'Work',
    project,
  })
  if (project !== desk.project) dispatch({ type: 'checkout', project })
  const sequence = useRef(0)
  const pending = useRef<{ abort: AbortController; read: boolean } | undefined>(undefined)
  const data = desk.data
  const run = useCallback(
    async (action: ProductionAction, next?: Screen) => {
      if (!project) return
      const read = action.type === 'read'
      if (pending.current && (!pending.current.read || read)) return
      if (!read && !data) return
      // A user action supersedes a background read. A write must finish before another request.
      pending.current?.abort.abort()
      const abort = new AbortController()
      pending.current = { abort, read }
      const token = ++sequence.current
      dispatch({ type: 'request', token, read })
      try {
        // A new message can still be queued locally when its goal is submitted.
        if (
          action.type === 'remember' ||
          (action.type === 'intake' && action.origin?.kind === 'team')
        ) {
          await flushWrites()
          if (abort.signal.aborted) return
        }
        const result = await request<ProductionState | { script: string }>(
          'production',
          { project, action, revision: read ? undefined : data?.revision },
          abort.signal,
        )
        if (abort.signal.aborted) return
        if ('script' in result) {
          if (!data || action.type !== 'export')
            throw Error('Unexpected export. Check the landing queue.')
          download(result.script)
          dispatch({ type: 'success', token, data })
        } else {
          if (action.type === 'intake' && action.conversational && action.origin?.kind === 'team') {
            const origin = action.origin
            if (!result.tickets.some((t) => originStatus(t, origin) === 'linked'))
              throw Error('No goal was returned for this reply. Review the request and retry.')
          }
          dispatch({ type: 'success', token, data: result, screen: next })
          if (!data || result.revision >= data.revision) return result
        }
      } catch (error) {
        let refreshed: ProductionState | undefined
        if (
          !abort.signal.aborted &&
          action.type === 'intake' &&
          action.conversational &&
          action.origin?.kind === 'team'
        ) {
          // The service may have committed before the response was lost. Only read
          // here. Never spend the same confirmation on another automatic launch.
          const origin = action.origin
          refreshed = await request<ProductionState>(
            'production',
            { project, action: { type: 'read' } },
            abort.signal,
          ).catch(() => undefined)
          if (abort.signal.aborted) return
          if (
            refreshed &&
            refreshed.revision >= (data?.revision ?? 0) &&
            refreshed.tickets.some((t) => originStatus(t, origin) === 'linked')
          ) {
            dispatch({ type: 'success', token, data: refreshed })
            return refreshed
          }
        }
        if (!abort.signal.aborted)
          dispatch({
            type: 'failure',
            token,
            refreshed,
            error:
              error instanceof Error
                ? refreshed && error.message === 'Project data changed. Refresh before continuing.'
                  ? 'Project data changed. Review the refreshed plan and retry.'
                  : error.message
                : 'Goal data unavailable. Check the local service.',
          })
      } finally {
        if (pending.current?.abort === abort) pending.current = undefined
      }
    },
    [project, data],
  )

  useEffect(
    () => () => {
      pending.current?.abort.abort()
      pending.current = undefined
    },
    [project],
  )
  useEffect(() => {
    if (desk.phase === 'idle') void run({ type: 'read' })
    if (desk.phase !== 'ready' || !data) return
    // A comparison can finish while its owner is reading a session or browsing another pane.
    const running =
      data.tickets.some((t) => t.phase === 'researching' || t.phase === 'building') ||
      data.trials.some((t) => t.phase === 'running')
    if (!running) return
    const timer = setTimeout(() => void run({ type: 'read' }), 1800)
    return () => clearTimeout(timer)
  }, [desk, run, data])
  return {
    desk,
    run,
    visit: (screen: Screen, target?: string) =>
      dispatch({
        type: 'visit',
        screen,
        ...(screen === 'Trials' ? { trialId: target } : { memoryId: target }),
      }),
  }
}
