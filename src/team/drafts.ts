import { requestsSpecialists } from '../../shared/production/confirmation.ts'
import { teamDraft, type TeamDraft, type TeamPost } from '../../shared/contracts.ts'
import { locationText } from './sourceBrief.ts'

export type Destination = Pick<TeamDraft, 'repo' | 'channel' | 'parent'>
export function draftId({ repo, channel, parent }: Destination) {
  return JSON.stringify([repo, channel, parent ?? null])
}
export function draftParent(draft: Destination, posts: TeamPost[]) {
  return posts.find(
    (p) =>
      p.id === draft.parent && p.repo === draft.repo && p.channel === draft.channel && !p.parent,
  )
}
// A crash can land between the post write and the draft cleanup. Equal text
// alone is never proof of delivery, so warn instead of deleting the draft.
export function possiblePost(draft: TeamDraft, posts: TeamPost[]) {
  return posts.some(
    (p) =>
      p.author === 'You' &&
      p.repo === draft.repo &&
      p.channel === draft.channel &&
      p.parent === draft.parent &&
      p.created >= draft.updated &&
      (p.body === draft.body.trim() ||
        p.body === 'Guidance for the next turn\n\n' + draft.body.trim() ||
        (/^(?:Guidance|Required check) after SF-S?\d+ → [^\n]+\n\n/.test(p.body) &&
          p.body.slice(p.body.indexOf('\n\n') + 2) === draft.body.trim())),
  )
}

export function attached(body: string, locations?: string[]) {
  const refs = [...new Set(locations)].filter((ref) => body.includes(locationText(ref)))
  return refs.length ? refs : undefined
}
export function loadDrafts(rows: TeamDraft[]): TeamDraft[] {
  return rows
    .filter((row) => row.body.trim())
    .map((row) => ({ ...row, id: draftId(row), locations: attached(row.body, row.locations) }))
}

export type DraftAnswer = NonNullable<TeamDraft['answerTo']>

type Action =
  | {
      type: 'edit'
      target: Destination
      body: string
      locations?: string[]
      answerTo?: DraftAnswer | null
      quoted?: TeamDraft['quoted'] | null
      continuation?: TeamDraft['continuation'] | null
      proposalId?: string
      goalTarget?: string
    }
  | { type: 'target'; draft: TeamDraft; goalTarget?: string }
  | { type: 'address'; draft: TeamDraft; answerTo?: DraftAnswer }
  | { type: 'discard' | 'posted' | 'move'; draft: TeamDraft }
export type DraftResult =
  { phase: 'changed' | 'unchanged'; rows: TeamDraft[] } | { phase: 'rejected'; reason: string }

// Never remove a newer edit on a delayed post acknowledgement. A move is a
// single snapshot, so an orphan cannot replace an unfinished channel draft.
export function updateDrafts(rows: TeamDraft[], event: Action, now: number): DraftResult {
  const target = event.type === 'edit' ? event.target : event.draft
  const id = draftId(target)
  const current = rows.find((row) => row.id === id)
  if (event.type !== 'edit' && current !== event.draft)
    return { phase: 'rejected', reason: 'This draft has changed. Open the latest version.' }
  if (event.type === 'target') {
    const row = {
      ...event.draft,
      goalTarget: event.goalTarget,
      chatOnly: event.goalTarget ? undefined : (true as const),
      updated: Math.max(now, event.draft.updated + 1),
    }
    if (!teamDraft.safeParse(row).success)
      return { phase: 'rejected', reason: 'Reopen the goal before continuing.' }
    return { phase: 'changed', rows: [row, ...rows.filter((other) => other.id !== id)] }
  }
  const rest = rows.filter((row) => row.id !== id)
  if (
    event.type === 'discard' ||
    event.type === 'posted' ||
    (event.type === 'edit' && !event.body.trim())
  ) {
    return current ? { phase: 'changed', rows: rest } : { phase: 'unchanged', rows }
  }
  if (!current && rows.length >= 200)
    return { phase: 'rejected', reason: 'Draft limit reached. Post or discard a draft first.' }
  const { repo, channel } = target
  const parent = event.type === 'move' ? undefined : target.parent
  const next = draftId({ repo, channel, parent })
  if (event.type === 'move' && (!target.parent || rest.some((row) => row.id === next)))
    return {
      phase: 'rejected',
      reason: 'This channel already has a draft. Finish it before moving this reply.',
    }
  const body = event.type === 'edit' ? event.body : event.draft.body
  const locations = attached(
    body,
    event.type === 'edit' ? (event.locations ?? current?.locations) : current?.locations,
  )
  if (
    body.length > 9000 ||
    (locations && (locations.length > 12 || locations.some((ref) => !ref || ref.length > 450)))
  )
    return { phase: 'rejected', reason: 'Shorten the message or remove source locations.' }
  let answerTo: DraftAnswer | undefined
  if (event.type === 'address') answerTo = event.answerTo
  if (event.type === 'edit')
    answerTo = event.answerTo === undefined ? current?.answerTo : (event.answerTo ?? undefined)
  if (answerTo && (!parent || answerTo.repo !== repo))
    return { phase: 'rejected', reason: 'Open the original thread to answer this question.' }
  const quoted =
    event.type === 'edit' && parent && !answerTo
      ? event.quoted === undefined
        ? current?.quoted
        : event.quoted
      : undefined
  // Only text edits carry a channel target forward. Moving or addressing
  // a draft changes its destination and drops any previous routing hint.
  let continuation: TeamDraft['continuation']
  if (event.type === 'edit') {
    continuation =
      event.continuation === undefined ? current?.continuation : (event.continuation ?? undefined)
    if (continuation && event.quoted)
      return {
        phase: 'rejected',
        reason: 'Clear the channel reply target before quoting a message.',
      }
  }
  // Explicit staffing supersedes a pending proposal without consuming it.
  // Once a user picks Just chat, later edits cannot re-arm this draft.
  const editing = event.type === 'edit' && !answerTo && !quoted
  const chatOnly = editing && current?.chatOnly
  const staffing = editing && !chatOnly && !locations && requestsSpecialists(body)
  const proposalId =
    event.type === 'edit' && !answerTo && !locations && !staffing && !chatOnly
      ? current
        ? current.proposalId
        : event.proposalId
      : undefined
  const goalTarget =
    editing && !chatOnly && !proposalId
      ? (current?.goalTarget ??
        (!current || (staffing && !requestsSpecialists(current.body))
          ? event.goalTarget
          : undefined))
      : undefined
  const row: TeamDraft = {
    ...(chatOnly ? { chatOnly: true } : {}),
    ...(goalTarget ? { goalTarget } : {}),
    ...(proposalId ? { proposalId } : {}),
    ...(continuation !== undefined ? { continuation } : {}),
    ...(quoted ? { quoted } : {}),
    ...(answerTo ? { answerTo } : {}),
    id: next,
    repo,
    channel,
    parent,
    body,
    locations,
    updated: Math.max(now, (current?.updated ?? -1) + 1),
  }
  if ((continuation !== undefined || proposalId || goalTarget) && !teamDraft.safeParse(row).success)
    return { phase: 'rejected', reason: 'Reopen the channel to continue this conversation.' }
  return { phase: 'changed', rows: [row, ...rest] }
}

export type Delivery = { phase: 'posting' | 'retry'; draft: TeamDraft }
export type DeliveryEvent = { type: 'post' | 'failed' | 'saved' | 'retry'; draft: TeamDraft }
export function delivery(state: Delivery | undefined, event: DeliveryEvent): Delivery | undefined {
  if (event.type === 'post') return state ?? { phase: 'posting', draft: event.draft }
  if (!state || event.draft !== state.draft) return state
  if (event.type === 'retry')
    return state.phase === 'retry' ? { ...state, phase: 'posting' } : state
  if (state.phase !== 'posting') return state
  return event.type === 'saved' ? undefined : { phase: 'retry', draft: event.draft }
}

// Only a confirmed journal write earns a receipt. A late timeout must
// never dismiss the next message's confirmation.
export function saveReceipt(
  current: TeamDraft | undefined,
  event: { type: 'saved' | 'expired'; draft: TeamDraft } | { type: 'edited'; id: string },
) {
  if (event.type === 'edited') return current?.id === event.id ? undefined : current
  if (event.type === 'saved') return event.draft
  return current === event.draft ? undefined : current
}
