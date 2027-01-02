import type { TeamPost } from '../../shared/contracts.ts'
import { threadSelection } from '../goals/teamBrief.ts'

// Opens a local preview only. Live staffing, quoted text and an assignment
// to build a team-related product still go through their existing routes.
export function teamBrief(text: string) {
  const direct = staffingRequest(text)
  if (direct !== undefined) return direct

  // A closing question can refer to the idea in this very message. Keep
  // its constraints together instead of fetching an unrelated older topic.
  const message = text.trim()
  const head = message.slice(0, -1)
  const boundary = Math.max(
    head.lastIndexOf('.'),
    head.lastIndexOf('!'),
    head.lastIndexOf('?'),
    head.lastIndexOf('\n'),
  )
  if (boundary < 0) return
  const description = message.slice(0, boundary + 1).trim()
  if (
    description.length > 6000 ||
    !/^(?:i(?:['’]m| am| run| have| want| need)|we(?:['’]re| are| run| have| want| need)|my|our|the app|customers|users)\b/i.test(
      description,
    )
  )
    return
  const request = staffingRequest(message.slice(boundary + 1))
  if (request !== undefined && (usesProjectBrief(request) || conversationalReference.test(request)))
    return description
}

const conversationalReference =
  /^(?:this|that|it|(?:this|that) (?:app|idea)|what we (?:just )?(?:discussed|talked about)|(?:the |these )?requirements (?:above|we (?:just )?discussed)|the above)$/i

function staffingRequest(text: string) {
  const message = text
    .trim()
    .replace(
      /^(?:hey (?:team|folks)[,!]?\s+)?(?:(?:can|could|would) (?:you|we) |please,? |let['’]s )*/i,
      '',
    )
    .replace(
      /^staff ((?:this|the|our|my|the current) (?:project|repo|repository|codebase|workspace))[.!?]?$/i,
      'suggest a team for $1',
    )
    .replace(
      /^who (?:do (?:we|i) need|would you recommend|should (?:we|i) bring (?:in|on)) for ((?:this|the|our|my) (?:project|repo|workspace)|this|that|what we (?:just )?discussed)\??$/i,
      'suggest a team for $1',
    )
    .replace(/^put ((?:(?:a|the|our|my) )?(?:team|crew)) together\b/i, 'put together $1')
    .replace(/^what team do (?:i|we) need\b/i, 'suggest a team')
    .replace(
      /^who would you put on (this|our|the) (?:team|project)\??$/i,
      'suggest a team for this project',
    )
    .replace(
      /^(?:i|we) need (?:a|an) (?=(?:development |engineering )?(?:team|crew)\b)/i,
      'suggest a ',
    )
  const ask =
    /^(?:put together|spin up|set up|assemble|generate|auto[- ]?gen(?:erate)?|suggest|recommend|staff|form|pick|build|create) (?:(?:me|us) )?(?:a |the |our |my )?(?:project |development |engineering )?(?:team|crew)(?:[.!?]?$|(?:\s+(?:for|based on|using|to build|to work on|that can build)\s+|:\s*)([\s\S]+)$)/i.exec(
      message,
    )
  if (!ask) return
  return (ask[1] ?? '').trim().replace(/[?!.]$/, '')
}

// Only the fixed labels from the active checkout's overview are used.
// Descriptions, paths and README instructions never enter the draft.
export function projectBrief(overview: readonly string[], stack: readonly string[] = []) {
  const labels = new Map<string, string>()
  for (const raw of [...overview, ...stack]) {
    const label = raw.trim()
    const key = label.toLowerCase()
    if (!label || labels.has(key)) continue
    if (key === 'website' && labels.has('web')) continue
    labels.set(key, key === 'desktop' ? 'desktop app' : key === 'web' ? 'web app' : label)
  }
  const scope = new Intl.ListFormat('en').format([...labels.values()])
  return scope ? 'Plan for the detected stack including ' + scope + '.' : ''
}

export function usesProjectBrief(brief: string) {
  return (
    !brief ||
    /^(?:(?:this|the|our|my|current|the current) )?(?:project|repo|repository|codebase|workspace)(?:['’]s)? (?:requirements|overview|stack)$/i.test(
      brief,
    ) ||
    /^(?:the )?(?:requirements|stack|overview) (?:of|for|in) (?:this|the|our|my|the current) (?:project|repo|repository|codebase|workspace)$/i.test(
      brief,
    ) ||
    /^(?:this|the|our|my|current|the current) (?:project|repo|repository|codebase|workspace)$/i.test(
      brief,
    )
  )
}

// Resolve a conversational reference only when the operator actually sends.
// The result stays in the editable local preview and cannot staff a goal.
export function resolveTeamBrief(
  brief: string,
  posts: TeamPost[],
  repo: string,
  channel: string,
  parent?: string,
  projectSummary = '',
) {
  if (usesProjectBrief(brief)) return projectSummary
  if (!conversationalReference.test(brief)) return brief
  const local = posts.filter((p) => p.repo === repo && p.channel === channel)
  const roots = local.filter((p) => !p.parent && p.author === 'You')
  const anchor = parent ? roots.find((p) => p.id === parent) : roots.at(-1)
  if (!anchor) return ''
  const usable = (p: TeamPost) =>
    !p.localOnly &&
    p.author === 'You' &&
    !p.memoryReceipt &&
    !p.skillReceipt &&
    !p.guideFor &&
    !p.reaction &&
    !p.boardReply &&
    !p.quoted &&
    p.task === undefined &&
    !p.assignment &&
    !p.github &&
    !p.ci &&
    !p.branch &&
    !p.triageIssue &&
    !p.locations?.length &&
    !!p.body.trim() &&
    teamBrief(p.body) === undefined
  if (!usable(anchor)) return ''
  const thread = threadSelection(anchor, posts)
  if (!thread) return ''
  const allowed = new Set(
    local
      .filter((p) => (p.id === anchor.id || p.parent === anchor.id) && usable(p))
      .map((p) => p.id),
  )
  const requirements = thread.options.filter((p) => allowed.has(p.id)).map((p) => p.body.trim())

  // A thread is an explicit boundary. In open chat people often append
  // requirements across several turns. Walk only the contiguous additions,
  // never skipping over a filtered post or importing sibling threads.
  if (!parent) {
    const preceding: string[] = []
    let size = requirements.join('\n').length
    const unique = new Set<string>()
    const ambiguous = new Set<string>()
    for (const p of posts) {
      if (p.repo !== repo) continue
      if (unique.has(p.id)) ambiguous.add(p.id)
      unique.add(p.id)
    }
    for (let i = roots.length - 1; i > 0; i--) {
      const current = roots[i]
      if (
        !/^(?:also|and|plus|in addition|it (?:should|needs to|must)|we (?:also )?need (?:it|them) to)\b/i.test(
          current.body.trim(),
        )
      )
        break
      const previous = roots[i - 1]
      if (!usable(previous) || ambiguous.has(previous.id) || previous.created > current.created)
        break
      const body = previous.body.trim()
      size += body.length + 1
      if (size > 6000) return ''
      preceding.push(body)
    }
    requirements.unshift(...preceding.reverse())
  }
  const result = requirements.join('\n')
  return result.length <= 6000 ? result : ''
}
