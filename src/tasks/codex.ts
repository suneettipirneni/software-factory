import { sessionPrompt } from '../../shared/sessionResult.ts'
import { request as post, headers } from '../workspace/storage'
import { useEffect, useState, useRef } from 'react'
import type { Task, Entry } from './types'
import type { Request } from '../../server/harness'
import { confirmLaunch } from './eventReader'
import { followJournal } from './followJournal'
import type { Connection } from '../../shared/contracts'
export type { Connection }
export type Launch = Request & {
  automation?: Extract<NonNullable<Task['automation']>, { trigger: 'manual' }>
  parent?: number
  queueId?: number
  delegation?: Task['delegation']
  investigation?: import('../../shared/ciInvestigation').CiInvestigation
  references?: string[]
  referenceReceipts?: Task['referenceReceipts']
  handoff?: Task['handoff']
  title: string
  profile: string
  profileId?: string
  profileRole?: import('../../shared/loops').Role
  repo: string
  instructions: string
  playbook?: string
}
type Link =
  | { phase: 'loading' | 'offline'; info?: undefined }
  | { phase: 'connected' | 'checking'; info: Connection }
  | { phase: 'failed'; info?: Connection; message: string }

export function useConnection() {
  const [link, set] = useState<Link>({ phase: 'loading' })
  const attempt = useRef(0)
  async function check(info?: Connection) {
    const id = ++attempt.current
    set(info ? { phase: 'checking', info } : { phase: 'loading' })
    try {
      const result = await post<Connection>('info', info ? { refresh: true } : {})
      if (attempt.current === id) set({ phase: 'connected', info: result })
    } catch (error) {
      if (attempt.current === id)
        set({
          phase: 'failed',
          info,
          message: error instanceof Error ? error.message : 'Cannot reach the local service.',
        })
    }
  }
  useEffect(() => {
    if (document.querySelector('meta[name="factory-server"]')) void check()
    else set({ phase: 'offline' })
    return () => {
      attempt.current++
    }
  }, [])
  return {
    info: link.info,
    pending: link.phase === 'checking' || link.phase === 'loading',
    error: link.phase === 'failed' ? link.message : undefined,
    retry: () => void check(link.info),
  }
}
export type ConnectionCheck = ReturnType<typeof useConnection>
export async function run(
  input: Request & Partial<Launch> & { dispatchId?: string; retryReview?: boolean },
  previous?: Task,
) {
  const payload = {
    retryReview: input.retryReview,
    queueId: input.queueId,
    session: input.title
      ? {
          title: input.title,
          automation: input.automation,
          parent: input.parent,
          profileId: input.profileId,
          profileRole: input.profileRole,
          references: input.references,
          referenceReceipts: input.referenceReceipts,
          instructions: input.instructions,
          delegation: input.delegation,
          investigation: input.investigation,
          playbook: input.playbook,
          handoff: input.handoff,
        }
      : undefined,
    origin: input.origin,
    requestId: input.dispatchId || crypto.randomUUID(),
    prompt: input.prompt.trim(),
    access: input.access,
    effort: input.effort,
    model: input.model,
    browser: input.browser,
    side: input.side,
    id: previous?.job,
  }
  const { id } = await confirmLaunch(
    payload.requestId,
    () => post<{ id: string }>('start', payload),
    (id, signal) => events(id, 0, signal),
  )
  const entries: Entry[] = [...(previous?.entries || []), sessionPrompt(payload.prompt, previous)]
  return {
    job: id,
    resumedFrom: undefined,
    startedAt: Date.now(),
    lastEvent: Date.now(),
    outcome: 'running' as const,
    snooze: undefined,
    plan: undefined,
    decision: undefined,
    repairProof: undefined,
    evidence: undefined,
    failureNote: undefined,
    visualDecision: undefined,
    acceptance: previous?.acceptance?.map((c) => ({ ...c, done: false })),
    stage: 'Planning' as const,
    entries,
    access: input.access,
    effort: input.effort,
    model: input.model,
    browser: input.browser?.id,
    side: input.side,
    following: true,
    resumable: false,
    base: entries.length,
  }
}
export function stop(id: string) {
  return post('stop', { id })
}
function events(id: string, offset: number, signal: AbortSignal) {
  return fetch('/api/events', {
    method: 'POST',
    headers,
    body: JSON.stringify({ id, offset }),
    signal,
  })
}
export function follow(task: Task, update: Parameters<typeof followJournal>[1]) {
  const job = task.job
  if (!job) throw Error('Missing job ID.')
  return followJournal(task, update, (offset, signal) => events(job, offset, signal))
}
