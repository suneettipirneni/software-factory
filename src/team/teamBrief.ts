import type { TeamPost } from '../../shared/contracts.ts'
import { threadSelection } from '../goals/teamBrief.ts'

// Opens a local preview only. Live staffing, quoted text and an assignment
// to build a team-related product still go through their existing routes.
export function teamBrief(text: string) {
  const message = text
    .trim()
    .replace(
      /^(?:hey (?:team|folks)[,!]?\s+)?(?:(?:can|could|would) (?:you|we) |please,? |let['’]s )*/i,
      '',
    )
  const ask =
    /^(?:put together|assemble|generate|auto[- ]?generate|suggest|recommend|staff|form|pick|build|create) (?:(?:me|us) )?(?:a |the |our |my )?(?:project |development |engineering )?(?:team|crew)(?:[.!?]?$|(?:\s+(?:for|to build|to work on|that can build)\s+|:\s*)([\s\S]+)$)/i.exec(
      message,
    )
  if (!ask) return
  return (ask[1] ?? '').trim().replace(/[?!.]$/, '')
}

// Resolve a conversational reference only when the operator actually sends.
// The result stays in the editable local preview and cannot staff a goal.
export function resolveTeamBrief(
  brief: string,
  posts: TeamPost[],
  repo: string,
  channel: string,
  parent?: string,
) {
  if (
    !/^(?:this|that|it|this project|that project|what we (?:just )?discussed|the above)$/i.test(
      brief,
    )
  )
    return brief
  const anchor = posts.findLast(
    (p) =>
      p.repo === repo &&
      p.channel === channel &&
      (parent ? p.id === parent : !p.parent && p.author === 'You'),
  )
  if (!anchor || anchor.parent || anchor.author !== 'You') return ''
  const usable = posts.filter(
    (p) =>
      p.repo === repo &&
      p.channel === channel &&
      (p.id === anchor.id || p.parent === anchor.id) &&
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
      teamBrief(p.body) === undefined,
  )
  if (!usable.includes(anchor)) return ''
  const thread = threadSelection(anchor, posts)
  if (!thread) return ''
  const allowed = new Set(usable.map((p) => p.id))
  const requirements = thread.options
    .filter((p) => allowed.has(p.id))
    .map((p) => p.body.trim())
    .join('\n')
  return requirements.length <= 6000 ? requirements : ''
}
