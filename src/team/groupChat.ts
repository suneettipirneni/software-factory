import { teammateMentions } from '../../shared/teammateMentions.ts'
import { validChannel } from '../../shared/branchDiscussion.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import { agentRole } from '../../shared/pipelines.ts'
import { staffingTerms } from '../../shared/production/staffing.ts'
import { directChat } from './directChat.ts'
import type { Discussion, Plan } from './discussion.ts'

export const roomMention = /^@(?:here|channel|everyone)[,\s:]+\S/i

const address =
  /^(?:(?:hey|hi|hello|morning|yo|ok|okay)[ ,!]+)?(?:@(?:here|channel|everyone)|team|folks|everyone|everybody|gang|y['’]?all|all(?=[,!:]))(?:[,!:.\s]+|$)/i
const work =
  /^(?:(?:please|can you|can we|could you|would you|let['’]s|go ahead and|i want (?:you|the team) to)[, ]+)*(?:implement|build|fix|add|change|create|turn|make|start|kick off|take on|ship|deploy|merge|publish|set up|open|update|remove|delete|refactor|design|rewrite)\b/i

// Only an operator addressing the room can expand the audience.
// A teammate can bring an existing participant forward in the order.
export function roomIntent(body: string): 'quiet' | 'single' | 'group' {
  const text = body.trim()
  if (!text || (/^[@>\x60]/.test(text) && !roomMention.test(text))) return 'single'
  const question = text.replace(address, '')
  const addressed = question !== text
  if (
    /\b(?:no (?:reply|response|replies) (?:needed|required)|please (?:do not|don['’]t) (?:reply|respond))[.!]*$/i.test(
      question,
    )
  )
    return 'quiet'
  if (
    addressed &&
    /^(?:thanks|thank you|cheers|ty)(?: (?:all|everyone|team))?(?:[,! ]+(?:that (?:answered it|helps|helped)|got it|we['’]re good))?[.!]*$/i.test(
      question,
    )
  )
    return 'quiet'
  if (
    !question ||
    work.test(question) ||
    /^(?:chat|channel|members?|name|settings|profile|can (?!you|we|anyone))\b/i.test(question) ||
    /\b(?:don['’]t|do not|no need|just one|only one|single (?:answer|reply)|no second opinion)\b/i.test(
      question,
    ) ||
    /^(?:hi|hello|good (?:morning|night)|thanks|thank you|cheers)[.! ]*$/i.test(question)
  )
    return 'single'
  if (
    addressed ||
    /^(?:anyone|anybody)\s+(?:have|know|seen|want|got|up for|else|able|around)\b/i.test(question) ||
    /\b(?:any (?:thoughts|ideas|takers|objections)|weigh in|chime in|(?:get|want|need) a second opinion|what do (?:you (?:all|guys)|folks|we|y['’]?all) think|does anyone|can anyone|who (?:here|knows|can))\b/i.test(
      question,
    ) ||
    /\bthoughts\s*\?$/i.test(question)
  )
    return 'group'
  return 'single'
}

// Generic role words influence ranking but shouldn't add a seat of their own.
const generic = new Set(
  'manager engineer engineering reviewer tester testing design product and the to of in on for a app apps systems planning strategy web test'.split(
    ' ',
  ),
)

// Each specialist sees the question and the earlier answers. Everyone
// after the first can stay quiet when their perspective is already covered.
export function groupPlan(
  repo: string,
  channel: string,
  body: string,
  agents: RecordItem[],
  recent: string[] = [],
): Plan | undefined {
  if (!validChannel.test(channel) || channel === 'goals') return
  const terms = staffingTerms(body)
  const literal = new Set(body.toLowerCase().match(/[a-z0-9]+/g))
  const candidates = agents
    .flatMap((agent) => {
      if (agent.kind !== 'Agents' || (agent.repo && agent.repo !== repo)) return []
      const chat = directChat('@' + agent.id, repo, agents, true, false)
      if (chat.phase !== 'ready') return []
      const keywords = new Set(
        [agent.jobTitle, ...(agent.expertise ?? [])]
          .join(' ')
          .toLowerCase()
          .match(/[a-z0-9]+/g),
      )
      const direct = new Set<string>()
      let score = 0
      for (const word of keywords) {
        if (literal.has(word)) {
          score += 5
          if (!generic.has(word)) direct.add(word)
        } else if (terms.has(word)) score++
      }
      return [{ speaker: chat.plan.speakers[0], role: agentRole(agent), score, direct }]
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        recent.indexOf(a.speaker.agent.id) - recent.indexOf(b.speaker.agent.id),
    )
  const first = candidates[0]?.score
    ? candidates[0]
    : (candidates.find((c) => c.role === 'Lead') ?? candidates[0])
  if (!first) return
  const others = candidates.filter(
    (c) => c !== first && c.speaker.agent.name !== first.speaker.agent.name,
  )
  const speakers = [first.speaker]
  const covered = new Set(first.direct)
  // Include an additional person for each explicitly requested specialty.
  // The same skill shared by several people only needs one perspective.
  for (const candidate of others) {
    if (speakers.length === 10) break // existing saved discussion roster capacity
    if (![...candidate.direct].some((term) => !covered.has(term))) continue
    if (speakers.some((s) => s.agent.name === candidate.speaker.agent.name)) continue
    speakers.push(candidate.speaker)
    for (const word of candidate.direct) covered.add(word)
  }
  if (speakers.length === 1) {
    const second =
      others.find((c) => c.score && c.role !== first.role) ??
      others.find((c) => c.score) ??
      others.find((c) => c.role !== first.role) ??
      others[0]
    if (!second) return
    speakers.push(second.speaker)
  }
  return { repo, askedIn: channel, limit: speakers.length, speakers }
}

export function isGroup(turn: Discussion) {
  return (
    turn.root.channelMode === 'group' &&
    turn.askedIn === turn.root.channel &&
    validChannel.test(turn.root.channel) &&
    turn.root.channel !== 'goals' &&
    !turn.thread &&
    turn.limit === turn.speakers.length &&
    turn.limit > 1
  )
}

// Keep the verified prefix intact so the stored turn chain remains replayable.
// A ping cannot add a session or repeat someone who has already spoken.
export function groupOrder(turn: Discussion, answer: string) {
  if (!isGroup(turn) || !answer.includes('@')) return turn.speakers
  const pending = turn.speakers.slice(turn.turns + 1)
  const order = teammateMentions(
    answer,
    turn.speakers.map((s) => s.agent),
  ).map((a) => a.id)
  const called = order.flatMap((id) => pending.filter((s) => s.agent.id === id))
  if (!called.length) return turn.speakers
  return [
    ...turn.speakers.slice(0, turn.turns + 1),
    ...called,
    ...pending.filter((s) => !called.includes(s)),
  ]
}
