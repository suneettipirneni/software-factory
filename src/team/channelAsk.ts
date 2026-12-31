import type { RecordItem } from '../../shared/contracts.ts'
import { validChannel } from '../../shared/branchDiscussion.ts'
import { richItems } from './completions.ts'
import { directChat } from './directChat.ts'
import type { Plan } from './discussion.ts'

type Ask =
  { phase: 'local' } | { phase: 'blocked'; reason: string } | { phase: 'ready'; plan: Plan }

export function addressedProfiles(text: string, profiles: string[]) {
  const tokens = richItems(text, { profiles, channels: [], locations: [] })
  const names: string[] = []
  let end = 0
  for (const token of tokens) {
    if (token.kind !== 'profile') continue
    if (!/^[\s,:]*$/.test(text.slice(end, token.start))) break
    names.push(text.slice(token.start + 1, token.end))
    end = token.end
  }
  return { names, end }
}

// Only leading, unambiguous names with a message can address a turn.
export function channelAsk(
  repo: string,
  channel: string,
  body: string,
  agents: RecordItem[],
  connected: boolean,
  busy: boolean,
): Ask {
  const text = body.trim()
  if (!validChannel.test(channel) || !text.startsWith('@')) return { phase: 'local' }
  const profiles = agents.filter(
    (a) => a.kind === 'Agents' && (a.repo === undefined || a.repo === repo),
  )
  const { names, end } = addressedProfiles(
    text,
    profiles.map((a) => a.name),
  )
  const speakers: Plan['speakers'] = []
  for (const name of names) {
    const matches = profiles.filter((p) => p.name === name)
    if (matches.length !== 1)
      return {
        phase: 'blocked',
        reason: 'This name matches multiple agents. Choose a unique name.',
      }
    const chat = directChat('@' + matches[0].id, repo, profiles, connected, busy)
    if (chat.phase !== 'ready')
      return { phase: 'blocked', reason: 'reason' in chat ? chat.reason : 'Profile unavailable.' }
    if (!speakers.some((s) => s.agent.id === matches[0].id)) speakers.push(chat.plan.speakers[0])
    if (speakers.length > 2)
      return { phase: 'blocked', reason: 'Use Start discussion to invite a larger team.' }
  }
  const question = text
    .slice(end)
    .replace(/^[\s,:]+/, '')
    .trim()
  if (!speakers.length || !question) return { phase: 'local' }
  if (question.startsWith('@'))
    return { phase: 'blocked', reason: 'Choose a matching profile for each recipient.' }
  return {
    phase: 'ready',
    plan: { askedIn: channel, repo, speakers, limit: speakers.length === 1 ? 1 : null },
  }
}
