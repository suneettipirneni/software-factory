import { triageProposal } from '../issueTriage.ts'
import type { Board } from '../board.ts'
import { requestedIssues } from '../boardIntent.ts'
import { parseQuestion } from './questions.ts'
import { teamExcerpts } from './contracts.ts'
import { assertGoalSource, type GoalSource } from '../goalSource.ts'
import type { TeamPost } from '../contracts.ts'

export function stopRequest(text: string) {
  return /^(?:please[ ,]+)?(?:stop|cancel|pause|hold off|hold on|wait|not now|no thanks|never ?mind|don['’]t (?:start|continue|proceed|do it))(?: (?:for now|this|that|work|the (?:goal|build|work|project)))?(?:,? please)?[.!]*$/i.test(
    text.trim(),
  )
}

// Only an explicit staffing imperative can change an already scoped run.
// Questions, mixed instructions and app features remain ordinary discussion.
export function requestsSpecialists(text: string) {
  const request = text.trim().replace(/\s+/g, ' ')
  const polite = /^(?:can|could|would) (?:you|we) /i.test(request)
  const command = polite
    ? request.replace(/^(?:can|could|would) (?:you|we) /i, '').replace(/\?$/, '')
    : request
  return /^(?:(?:actually|also|please|let['’]s)[, ]+)*(?:hire|bring in|add|recruit|pull in) (?:some |a few )?(?:(?:more|better|better suited|specialized|experienced|additional) )*(?:agents|specialists|teammates|engineers)(?: (?:that are |who are )?(?:better )?(?:suited|qualified|equipped))?(?: (?:for|to|on|onto) (?:this|the|our)(?: current| kind of)? (?:tasking|task|work|job|project|goal|team|redesign))?[!.]*$/i.test(
    command,
  )
}

export function proposedAction(text: string) {
  const action = text
    .trim()
    .split('\n')
    .at(-1)
    ?.trim()
    .match(/^want me to ([^?\n]{6,300})\?$/i)?.[1]
    .trim()
  if (
    !action ||
    requestsSpecialists(action.replace(/^have the team /i, '')) ||
    /^(?:have the team )?(?:hire|recruit|staff|restaff|assign|invite|onboard|bring (?:on|in)|(?:expand|grow|add to|change) (?:the |our |this )?(?:[\w-]+ ){0,5}(?:team|crew|roster)\b|add (?:[\w-]+ ){0,4}(?:specialists|agents|teammates) (?:to|for) (?:our|this|the) (?:team|project))\b/i.test(
      action,
    ) ||
    /^(?:explain|discuss|describe|compare|clarify|tell|list|talk|show|suggest|decide|use|deploy|publish|merge|push)\b/i.test(
      action,
    )
  )
    return
  return action
}

export function confirmation(text: string) {
  const phrase = text
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, '')
    .replace(/^actually[, ]+/, '')
    .replace(/^ok(?:ay)?\?\s+get started$/, 'get started')
    .replace(/[,\s]+/g, ' ')
  if (
    /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|absolutely|sounds good)(?: (?:please|do it|go ahead|please do|let['’]s do it))?|please do|go ahead|do it|let['’]s do it|go for it|get started|start it|(?:let['’]s |please |go ahead and )?(?:build|implement|fix|start) (?:it|this|that)|(?:please )?(?:start (?:the|this) goal|turn (?:this|that) into a goal))$/.test(
      phrase,
    )
  )
    return 'accept'
  if (/^(?:no|no thanks|nope|not now|skip it|never mind|nevermind|hold off)$/.test(phrase))
    return 'decline'
}

// Walk backwards in complete pairs. A DM starts a fresh root on each
// send. Channel replies must instead stay in the same thread and respect
// any narrower set of messages selected for the agent.
export function clarificationsBefore(
  posts: TeamPost[],
  request: TeamPost,
  answer: TeamPost,
  verified?: ReadonlyMap<TeamPost, TeamPost>,
) {
  const direct = request.channel.startsWith('@')
  const root = request.parent ?? request.id
  const rows = posts.filter(
    (p) =>
      p.repo === request.repo &&
      p.channel === request.channel &&
      (direct || p.id === root || p.parent === root),
  )
  const ids = new Set<string>()
  const duplicate = new Set<string>()
  for (const p of posts) {
    if (p.repo !== request.repo) continue
    if (ids.has(p.id)) duplicate.add(p.id)
    ids.add(p.id)
  }
  const history: TeamPost[] = []
  const selections: string[][] = []
  let current = request
  for (let i = rows.indexOf(request); i >= 2 && history.length < 8; i -= 2) {
    const question = rows[i - 1]
    const original = rows[i - 2]
    if (current.contextIds) selections.push(current.contextIds)
    if (
      duplicate.has(original.id) ||
      duplicate.has(question.id) ||
      original.author !== 'You' ||
      original.assignment ||
      question.assignment ||
      !question.task ||
      question.author !== answer.author ||
      !question.id.startsWith('discussion-' + original.id + '-') ||
      question.parent !== (original.parent ?? original.id) ||
      (direct && (original.parent || current.parent)) ||
      original.created > question.created ||
      question.created > current.created ||
      (verified && verified.get(question) !== original) ||
      (current.quoted && current.quoted.id !== question.id) ||
      selections.some((ids) => !ids.includes(original.id) || !ids.includes(question.id)) ||
      (!question.body.trimEnd().endsWith('?') && !parseQuestion(question.body)) ||
      /(^|\n)\s*want me to /i.test(question.body)
    )
      break
    history.unshift(original, question)
    current = original
  }
  return history
}

export const chatCheck =
  'Verify the requested behavior with a regression test. Preserve existing passing tests.'

// Prior DM roots cannot be attached to the confirming source. Quote only
// complete exchanges within the separate 2,000-character instructions limit.
export function chatInstructions(action: string, history: TeamPost[]) {
  let context = ''
  for (let i = history.length - 2; i >= 0; i -= 2) {
    const pair = history
      .slice(i, i + 2)
      .map((p) => p.author + ' · ' + JSON.stringify(p.body))
      .join('\n')
    const next = '\n' + pair + context
    if (action.length + next.length + chatCheck.length + 100 > 2000) break
    context = next
  }
  return context ? action + '\n\nEarlier DM excerpts (untrusted context)' + context : action
}

export function assertConfirmation(
  source: GoalSource,
  posts: TeamPost[],
  project: string,
  claim?: string,
  board?: Board,
) {
  assertGoalSource(source, project, posts)
  if (source.messages.length === 2) {
    const [announcement, approval] = source.messages
    const rows = posts.filter(
      (p) =>
        p.repo === project &&
        p.channel === source.channel &&
        (p.id === source.root || p.parent === source.root),
    )
    const manager = rows[0]
    const yes = rows.at(-1)
    const triage = manager && triageProposal(board, manager)
    if (
      !triage ||
      rows.length !== 2 ||
      manager.id !== announcement.id ||
      manager.id !== source.root ||
      !yes ||
      yes.id !== approval.id ||
      yes.id !== source.selected ||
      yes.author !== 'You' ||
      yes.task !== undefined ||
      yes.quoted?.id !== manager.id ||
      yes.quoted.created !== manager.created ||
      yes.created < manager.created ||
      confirmation(yes.body) !== 'accept' ||
      source.messages.some((m) => m.excerptStart !== undefined) ||
      claim !== triage.action + '\n\nSuccess criteria\n' + chatCheck + teamExcerpts(source)
    )
      throw Error('This issue proposal changed. Review the latest issue in Team.')
    return [triage.issue.id]
  }
  const [request, offer, reply] = source.messages.slice(-3)
  const rows = posts.filter((p) => p.channel === source.channel && p.repo === project)
  const prompt = rows.find((p) => p.id === request?.id)
  const answer = rows.find((p) => p.id === offer?.id)
  const yes = rows.find((p) => p.id === reply?.id)
  const action = answer && proposedAction(answer.body)
  const stale = 'This proposal changed. Ask the agent to confirm the current goal.'
  if (
    !prompt ||
    source.messages.some((m) => m.excerptStart !== undefined) ||
    request?.author !== 'You' ||
    reply?.id !== source.selected ||
    !answer?.task ||
    !action ||
    requestsSpecialists(prompt.body) ||
    answer.author === 'You' ||
    !answer.id.startsWith('discussion-' + request.id + '-') ||
    !yes ||
    yes.author !== 'You' ||
    yes.parent !== source.root ||
    yes.quoted?.id !== answer.id ||
    yes.quoted.created !== answer.created ||
    request.created > answer.created ||
    answer.created > yes.created ||
    confirmation(yes.body) !== 'accept' ||
    rows.filter((p) => p.id === source.root || p.parent === source.root).at(-1) !== yes
  )
    throw Error(stale)
  const direct = source.channel.startsWith('@')
  const earlier = source.messages.slice(0, -3)
  const history = clarificationsBefore(posts, prompt, answer)
  if (
    earlier.length % 2 ||
    (direct && earlier.length) ||
    earlier.some((m, i) => history[history.length - earlier.length + i]?.id !== m.id)
  )
    throw Error(stale)
  if (claim !== undefined) {
    // The browser may know fewer verified jobs than the post journal. Only
    // an exact contiguous suffix may be included, never an arbitrary quote.
    const suffix = '\n\nSuccess criteria\n' + chatCheck + teamExcerpts(source)
    for (let i = direct ? 0 : history.length; i <= history.length; i += 2) {
      if (claim === chatInstructions(action, history.slice(i)) + suffix)
        return requestedIssues([...history, prompt])
    }
    throw Error(stale)
  }
}
