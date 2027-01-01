import { changeDrafts } from './changeDrafts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import { flushWrites, request } from '../workspace/storage'
import type { ProductionAction, ProductionState } from '../../shared/production/contracts'
import { originStatus } from '../../shared/production/intake'
import { deskTransition, needsRefresh, type Screen } from './desk'

function download(script: string) {
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'check.mjs'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function useProduction(project?: string, localWriter = false) {
  const [requests, updateRequest] = useReducer(changeDrafts, new Map())
  const [desk, dispatch] = useReducer(deskTransition, {
    phase: 'idle',
    token: 0,
    screen: 'Work',
    project,
  })
  if (project !== desk.project) dispatch({ type: 'checkout', project })
  // Stop and resume swap buttons. Restore keyboard focus only for the
  // originating command, never over a new selection in another conversation.
  const focus = useRef<
    { token: number; id: string; button: Element; selector: string } | undefined
  >(undefined)
  useLayoutEffect(() => {
    const prior = focus.current
    if (!prior || desk.phase === 'writing') return
    focus.current = undefined
    if (
      prior.token !== desk.token ||
      (document.activeElement !== document.body && document.activeElement !== prior.button)
    )
      return
    if (
      prior.button instanceof HTMLButtonElement &&
      prior.button.isConnected &&
      prior.button.getClientRects().length
    ) {
      prior.button.focus()
      return
    }
    const controls = document.querySelectorAll<HTMLButtonElement>('[' + prior.selector + ']')
    Array.from(controls)
      .find(
        (button) =>
          button.getAttribute(prior.selector) === prior.id && button.getClientRects().length,
      )
      ?.focus()
  }, [desk])
  const sequence = useRef(0)
  const pending = useRef<{ abort: AbortController; read: boolean } | undefined>(undefined)
  const data = desk.data
  const run = useCallback(
    async (action: ProductionAction, next?: Screen, background = false) => {
      if (!project) return
      const read = action.type === 'read'
      if (pending.current && (!pending.current.read || read)) return
      if (!read && !data) return
      // A user action supersedes a background read. A write must finish before another request.
      pending.current?.abort.abort()
      const abort = new AbortController()
      pending.current = { abort, read }
      const token = ++sequence.current
      const button = document.activeElement
      const selector =
        action.type === 'pause' || action.type === 'resume'
          ? 'data-work-toggle'
          : 'data-work-command'
      if (
        (action.type === 'cancel' ||
          action.type === 'retry' ||
          action.type === 'pause' ||
          action.type === 'resume') &&
        button?.getAttribute(selector) === action.id
      )
        focus.current = { token, id: action.id, button, selector }
      dispatch({ type: 'request', token, read, background })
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
        // A pause or resume may have succeeded before the transport failed.
        // Reconcile once, never issue a second command.
        if (!abort.signal.aborted && (action.type === 'pause' || action.type === 'resume')) {
          refreshed = await request<ProductionState>(
            'production',
            { project, action: { type: 'read' } },
            abort.signal,
          ).catch(() => undefined)
          const phase = refreshed?.tickets.find((t) => t.id === action.id)?.phase
          if (
            !abort.signal.aborted &&
            refreshed &&
            data &&
            refreshed.revision > data.revision &&
            (action.type === 'pause'
              ? phase === 'paused'
              : phase === 'researching' || phase === 'building')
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
  // A retained macOS window may have stopped polling while all work was
  // paused. Supersede a stale poll, but always let an operator write finish.
  const deferredRefresh = useRef(false)
  useEffect(() => {
    const reactivate = () => {
      if (pending.current && !pending.current.read) {
        deferredRefresh.current = true
        return
      }
      pending.current?.abort.abort()
      pending.current = undefined
      deferredRefresh.current = false
      void run({ type: 'read' }, undefined, true)
    }
    if (deferredRefresh.current && desk.phase !== 'writing') reactivate()
    window.addEventListener('factory:resumed', reactivate)
    return () => window.removeEventListener('factory:resumed', reactivate)
  }, [run, desk.phase])

  useEffect(() => {
    if (desk.phase === 'idle') void run({ type: 'read' })
    const reconnect = desk.phase === 'reconnecting'
    // A rejected command for one ticket must not stop peer updates.
    if (
      (!reconnect && desk.phase !== 'ready' && desk.phase !== 'error') ||
      !data ||
      !needsRefresh(data)
    )
      return
    // A lost update can be retried safely. Never replay a write or goal launch.
    const refresh = () => void run({ type: 'read' }, undefined, true)
    const timer = setTimeout(
      refresh,
      reconnect ? Math.min(15000, 900 * 2 ** (desk.missedReads ?? 1)) : 1800,
    )
    if (reconnect || data.landing.queue.length) {
      window.addEventListener('online', refresh)
      window.addEventListener('focus', refresh)
    }
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [desk, run, data])
  // The local session list can report a newly started writer before the
  // next service poll. Only the service can release its own hold.
  const visible = useMemo(
    () =>
      localWriter && desk.data && !desk.data.writerActive
        ? { ...desk, data: { ...desk.data, writerActive: true } }
        : desk,
    [desk, localWriter],
  )
  return {
    requests,
    updateRequest,
    desk: visible,
    run,
    visit: (screen: Screen, target?: string) =>
      dispatch({
        type: 'visit',
        screen,
        ...(screen === 'Trials' ? { trialId: target } : { memoryId: target }),
      }),
  }
}
