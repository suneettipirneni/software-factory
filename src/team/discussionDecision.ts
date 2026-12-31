import { teamUpdate } from '../../shared/teamUpdate.ts'
import type { Task } from '../tasks/types.ts'

export function adaptiveDirection(turn: number, peer: string, invited: boolean) {
  return [
    'Turn ' +
      turn +
      '. Stop if a human decision is needed. Use factory_team_update with kind blocker and ask the operator a concise question. Do not address the next speaker when blocked.',
    invited
      ? 'Address @' +
        peer +
        ' for the next invited perspective. Share your finding without inventing a question.'
      : 'Finish with your conclusion for the operator as soon as this is resolved or there is no new evidence. Only if you found new evidence and another teammate can resolve a specific remaining issue, share that evidence, then end with a separate line "@' +
        peer +
        ', <specific question>?" instead of an offer. Never repeat a question or extend a settled discussion.',
  ].join(' ')
}

// Only a fresh final answer can ask the next named participant a question.
// Quoted messages, work logs and supporting notes never authorize more work.
function question(answer: string, peer: string) {
  const line = answer.split('\n').at(-1)?.trim() ?? ''
  const address = '@' + peer
  if (!line.startsWith(address) || !/^[,: ]/.test(line.slice(address.length))) return
  const text = line.slice(address.length).replace(/^[,: ]+/, '')
  if (!text.endsWith('?') || !/\p{L}/u.test(text)) return
  return text
}

function normalized(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function discussionBlocked(task: Task, answer: string) {
  for (const entry of task.entries.slice(task.base ?? 0)) {
    if (!entry.teamUpdate) continue
    const update = teamUpdate.safeParse(entry.teamUpdate).data
    if (
      update?.kind === 'blocker' &&
      update.job === task.job &&
      update.source === task.id &&
      update.repo === task.repo &&
      update.author === task.profile &&
      update.body === entry.text
    )
      return true
  }
  return /^\s*(?:\*\*)?(?:blocked|blocker|i(?:['’]m| am) blocked|we(?:['’]re| are) blocked)\b/im.test(
    answer,
  )
}

export function discussionDecision(
  task: Task,
  answer: string,
  peer: string,
  history: string,
  invited: boolean,
) {
  if (discussionBlocked(task, answer)) return 'blocked'
  // Everyone the operator invited gets a first look, unless a decision is needed.
  if (invited) return 'continue'
  const next = question(answer, peer)
  if (!next) return 'finished'
  const earlier = ' ' + normalized(history) + ' '
  const repeated = earlier.includes(' ' + normalized(next) + ' ')
  const evidence = normalized(answer.slice(0, answer.lastIndexOf('@' + peer)))
  if (repeated || !evidence || earlier.includes(' ' + evidence + ' ')) return 'stalled'
  return 'continue'
}
