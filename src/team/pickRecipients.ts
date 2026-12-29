import type { RecordItem } from '../../shared/contracts.ts'
import { addressedProfiles } from './channelAsk.ts'
import { directChat } from './directChat.ts'

export function profileChoices(repo: string, agents: RecordItem[]) {
  const visible = agents.filter(
    (a) => a.kind === 'Agents' && (a.repo === undefined || a.repo === repo),
  )
  return visible.filter(
    (a) =>
      visible.filter((b) => b.name === a.name).length === 1 &&
      directChat('@' + a.id, repo, visible, true, false).phase === 'ready',
  )
}

type Snapshot = { draft: string; profiles: Pick<RecordItem, 'id' | 'name'>[] }
type Picker = { phase: 'closed' } | { phase: 'choosing'; snapshot: Snapshot; selected: string[] }
type Action =
  | { type: 'open'; snapshot: Snapshot }
  | { type: 'toggle'; id: string }
  | { type: 'reverse' | 'close' }
export function pickRecipients(state: Picker, event: Action): Picker {
  if (event.type === 'close') return { phase: 'closed' }
  if (event.type === 'open') {
    const { profiles, draft } = event.snapshot
    const names = addressedProfiles(
      draft.trimStart(),
      profiles.map((a) => a.name),
    ).names
    const selected = [...new Set(names.map((name) => profiles.find((p) => p.name === name)!.id))]
    return { phase: 'choosing', snapshot: event.snapshot, selected }
  }
  if (state.phase === 'closed') return state
  if (event.type === 'reverse')
    return state.selected.length === 2
      ? { ...state, selected: [...state.selected].reverse() }
      : state
  if (event.type !== 'toggle' || !state.snapshot.profiles.some((a) => a.id === event.id))
    return state
  if (state.selected.includes(event.id))
    return { ...state, selected: state.selected.filter((id) => id !== event.id) }
  if (state.selected.length >= 2) return state
  return { ...state, selected: [...state.selected, event.id] }
}

// Applying only edits the visible Slate draft. The ordinary Ask action still
// resolves the current project profiles and gates the model call.
export function prepareRecipients(state: Picker, current: Snapshot) {
  if (state.phase === 'closed') return { phase: 'closed' } as const
  const { draft, profiles } = current
  if (
    draft !== state.snapshot.draft ||
    JSON.stringify(profiles) !== JSON.stringify(state.snapshot.profiles)
  )
    return { phase: 'blocked', reason: 'Draft or profiles changed. Reopen the picker.' } as const
  const catalog = profiles.map((a) => a.name)
  const text = draft.trimStart()
  const { end } = addressedProfiles(text, catalog)
  const names = state.selected.map((id) => profiles.find((a) => a.id === id)!.name)
  const prefix = names.map((name) => '@' + name).join(' ')
  const question = end ? text.slice(end).replace(/^[:,]? /, '') : draft
  if (names.length > 2) return { phase: 'blocked', reason: 'Choose up to two agents.' } as const
  if (question.trimStart().startsWith('@'))
    return { phase: 'blocked', reason: 'Edit the unknown mention in your message first.' } as const
  const body = prefix ? prefix + ' ' + question : question
  if (body.length > 9000)
    return { phase: 'blocked', reason: 'Shorten your message to fit the mentions.' } as const
  const parsed = addressedProfiles(body, catalog)
  if (JSON.stringify(parsed.names) !== JSON.stringify(names) || parsed.end !== prefix.length)
    return {
      phase: 'blocked',
      reason: 'A longer profile name matches your text. Edit the first word.',
    } as const
  return { phase: 'ready', body, names } as const
}
