import { browserDraft, type IssueChannel } from './browserBrief'
import type { RecordItem } from '../../shared/contracts'
import { useEffect, useReducer, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { TeamDraft } from '../../shared/contracts'
import { stored, persist, flushWrites } from '../workspace/storage'
import {
  delivery,
  draftId,
  loadDrafts,
  saveReceipt,
  updateDrafts,
  type Delivery,
  type DeliveryEvent,
  type Destination,
  type DraftAnswer,
} from './drafts'
import { prepareDiscussion, type SourceBrief } from './sourceBrief'

export function useDrafts() {
  const [drafts, render] = useState(() => loadDrafts(stored<TeamDraft[]>('teamDrafts', [])))
  const rows = useRef(drafts)
  const [pending, refresh] = useState(new Map<string, Delivery>())
  const sending = useRef(pending)
  const [receipt, notify] = useReducer(saveReceipt, undefined)
  useEffect(() => {
    if (!receipt) return
    const timer = window.setTimeout(() => notify({ type: 'expired', draft: receipt }), 1800)
    return () => window.clearTimeout(timer)
  }, [receipt])
  function commit(event: Parameters<typeof updateDrafts>[1]) {
    const result = updateDrafts(rows.current, event, Date.now())
    if (result.phase === 'rejected') {
      if (event.type !== 'posted') toast.error(result.reason)
      return false
    }
    if (result.phase === 'changed') {
      if (event.type === 'edit') notify({ type: 'edited', id: draftId(event.target) })
      rows.current = result.rows
      render(result.rows)
      persist('teamDrafts', result.rows)
    }
    return true
  }
  function editDraft(
    target: Destination,
    body: string,
    answerTo?: DraftAnswer | null,
    quoted?: TeamDraft['quoted'] | null,
    continuation?: TeamDraft['continuation'] | null,
    proposalId?: string,
    goalTarget?: string,
  ) {
    if (sending.current.has(draftId(target))) return false
    return commit({
      type: 'edit',
      target,
      body,
      answerTo,
      quoted,
      continuation,
      proposalId,
      goalTarget,
    })
  }
  function addressDraft(draft: TeamDraft, answerTo?: DraftAnswer) {
    if (sending.current.has(draft.id)) return false
    return commit({ type: 'address', draft, answerTo })
  }
  function stageIssues(repo: string, channel: IssueChannel, report: string, agents: RecordItem[]) {
    const target = { repo, channel }
    const id = draftId(target)
    if (sending.current.has(id)) {
      toast.error('Finish saving the previous message first.')
      return false
    }
    const prior = rows.current.find((row) => row.id === id)?.body ?? ''
    const body = browserDraft(repo, channel, agents, report, prior)
    return prior === body || commit({ type: 'edit', target, body })
  }
  function stageBrief(brief: SourceBrief) {
    const target = { repo: brief.project, channel: 'engineering' }
    const id = draftId(target)
    if (sending.current.has(id)) return false
    const old = rows.current.find((r) => r.id === id)
    const plan = prepareDiscussion(brief, old?.body ?? '', old?.locations ?? [])
    return (
      plan.phase === 'ready' &&
      commit({ type: 'edit', target, body: plan.body, locations: plan.locations })
    )
  }
  function transition(event: DeliveryEvent) {
    const id = event.draft.id
    const prior = sending.current.get(id)
    const next = delivery(prior, event)
    if (next === prior) return false
    const map = new Map(sending.current)
    if (next) map.set(id, next)
    else map.delete(id)
    sending.current = map
    refresh(map)
    return true
  }
  // The post is already in the Team journal. Retrying here can only flush
  // writes, never repeat the message, guidance command or discussion launch.
  async function acknowledge(draft: TeamDraft) {
    try {
      await flushWrites()
    } catch {
      transition({ type: 'failed', draft })
      return
    }
    if (transition({ type: 'saved', draft }) && commit({ type: 'posted', draft }))
      notify({ type: 'saved', draft })
  }
  function posting(draft: TeamDraft) {
    if (!rows.current.includes(draft) || !transition({ type: 'post', draft })) return false
    return true
  }
  function retryDraft(draft: TeamDraft) {
    if (transition({ type: 'retry', draft })) void acknowledge(draft)
  }
  return {
    drafts,
    pending,
    receipt,
    stageIssues,
    stageBrief,
    editDraft,
    targetDraft: (draft: TeamDraft, goalTarget?: string) =>
      !sending.current.has(draft.id) && commit({ type: 'target', draft, goalTarget }),
    addressDraft,
    posting,
    acknowledge,
    retryDraft,
    discardDraft: (draft: TeamDraft) => commit({ type: 'discard', draft }),
    moveDraft: (draft: TeamDraft) => commit({ type: 'move', draft }),
  }
}
