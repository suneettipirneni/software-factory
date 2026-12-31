import { z } from 'zod'
import { basename } from 'node:path'
import { reviewPhase } from '../../shared/production/productReview.ts'
import type { ProductionState } from '../../shared/production/contracts.ts'
import { eligibleForApproval } from './approval.ts'
import { localApiEnabled, startLocalApi, apiRequest } from './localApi.ts'
import { previewDocument, previewCommit } from './preview.ts'

const target = {
  ticket: z.string().min(1),
  commit: z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
  session: z.uuid(),
}
const input = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('open'), ...target }),
  z.strictObject({ type: z.literal('fetch'), ...target, request: apiRequest }),
  z.strictObject({ type: z.literal('close'), ...target }),
])

// Each launch is bound to the reviewed commit. A newer approval cannot
// inherit the database or accept a late request from an earlier preview.
export function appPreview(
  cwd: string,
  read: (project: string) => ProductionState | undefined,
  check: () => void,
) {
  const project = 'local/' + basename(cwd)
  type Active = {
    id: string
    ticket: string
    commit: string
    controller: AbortController
    api?: Awaited<ReturnType<typeof startLocalApi>>
  }
  let active: Active | undefined
  let closed = false
  function stop(current: Active) {
    current.controller.abort()
    if (current === active) active = undefined
  }
  function validate(current: Active) {
    check()
    const state = read(project)
    const ticket = state?.tickets.find((t) => t.id === current.ticket)
    const commit =
      ticket?.phase === 'queued'
        ? ticket.approval?.commit
        : ticket?.phase === 'landed'
          ? ticket.handover?.commit
          : undefined
    if (
      closed ||
      !state ||
      !ticket?.localApiRequired ||
      !localApiEnabled() ||
      !commit ||
      commit !== current.commit ||
      reviewPhase(ticket) !== 'passed' ||
      (ticket.phase === 'queued' && !eligibleForApproval(state, ticket))
    ) {
      stop(current)
      throw Error('This version is no longer available for interactive preview.')
    }
    return ticket
  }
  return {
    close() {
      closed = true
      if (active) stop(active)
    },
    async handle(raw: unknown) {
      const action = input.parse(raw)
      if (action.type === 'open') {
        const current: Active = {
          id: action.session,
          commit: action.commit,
          ticket: action.ticket,
          controller: new AbortController(),
        }
        const ticket = validate(current)
        const commit = previewCommit(cwd, ticket)
        if (!commit) throw Error('The reviewed commit is unavailable.')
        const server = previewDocument(cwd, commit, 'server.mjs')
        const html = previewDocument(cwd, commit, 'public/index.html')
        if (!html || !server) throw Error('This version has no supported app preview.')
        if (active) stop(active)
        active = current
        try {
          current.api = await startLocalApi(server, html, current.controller.signal)
          current.controller.signal.throwIfAborted()
          validate(current)
          return { html }
        } catch {
          stop(current)
          throw Error('Could not start the isolated app. Reopen the preview to try again.')
        }
      }
      const current = active
      if (
        !current ||
        current.id !== action.session ||
        current.ticket !== action.ticket ||
        current.commit !== action.commit
      ) {
        if (action.type === 'close') return {}
        throw Error('This preview expired. Restart to try again.')
      }
      if (action.type === 'close') {
        stop(current)
        return {}
      }
      if (!current.api) throw Error('The preview is starting.')
      validate(current)
      const response = await current.api.invoke(action.request)
      current.controller.signal.throwIfAborted()
      return response
    },
  }
}
