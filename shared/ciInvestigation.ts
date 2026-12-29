import { z } from 'zod'
import { ciTopic } from './ciTopic.ts'
import { failureLimit } from './ciSnapshot.ts'
import { runSource } from './github.ts'

// Snapshots use stable ID order. Preserve the operator's selection order
// separately because that order is visible in the admitted prompt.
export const ciInvestigation = z
  .strictObject({
    topic: ciTopic,
    order: z.array(z.int().positive()).min(1).max(failureLimit),
    partial: z.boolean(),
  })
  .refine(({ topic, order }) => {
    const ids = new Set(order)
    return (
      ids.size === order.length &&
      order.length === topic.jobs.length &&
      topic.jobs.every((job) => ids.has(job.id))
    )
  }, 'Investigation order must contain each selected job exactly once.')
export type CiInvestigation = z.infer<typeof ciInvestigation>

function quoted(name: string, limit: number) {
  return JSON.stringify(name.length <= limit ? name : name.slice(0, limit - 1) + '…')
}

function context({ topic, order, partial }: CiInvestigation) {
  const url = runSource(topic)
  const sections = order.map((id) => {
    const job = topic.jobs.find((job) => job.id === id)!
    return [
      'Job ' + id + ' ' + quoted(job.name, 170) + ' · ' + quoted(job.conclusion, 40),
      url + '/job/' + id,
      ...job.steps.map(
        (s) => 'Step ' + s.number + ' ' + quoted(s.name, 135) + ' · ' + quoted(s.conclusion, 40),
      ),
      !job.steps.length ? 'No failed step reported in loaded metadata.' : '',
      job.omitted ? 'Partial step list. Check the job on GitHub for the remaining steps.' : '',
    ]
      .filter(Boolean)
      .join('\n')
  })
  return [
    topic.repo + ' · run ' + topic.run + ' · attempt ' + topic.attempt + ' · head ' + topic.head,
    url + '/attempts/' + topic.attempt,
    'Workflow ' + quoted(topic.name, 140) + ' · branch ' + quoted(topic.headBranch, 140),
    partial ? 'Partial job list. Only selected failures are included.' : '',
    ...sections,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function investigationContext(pin: CiInvestigation): string {
  return context(ciInvestigation.parse(pin))
}

// Check additional text separately. A quoted workflow or step name inside
// the verified block can itself contain a URL or text resembling a record.
const locator =
  /·\s*run\s+\d+\s*·\s*attempt\b|\b(?:job|step)\s+\d+\s+"|github\.com\/[^\s/]+\/[^\s/]+\/actions\/runs\//i
function fenced(prefix: string) {
  let fence: string | undefined
  for (const line of prefix.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (!marker) continue
    if (!fence) fence = marker
    else if (marker.startsWith(fence) && line.trim() === marker) fence = undefined
  }
  return !!fence
}

export function matchesInvestigation(pin: CiInvestigation, instructions: string): boolean {
  const parsed = ciInvestigation.safeParse(pin)
  if (!parsed.success || typeof instructions !== 'string') return false
  const block = context(parsed.data)
  const start = instructions.indexOf(block)
  if (start < 0 || start !== instructions.lastIndexOf(block)) return false
  const before = instructions.slice(0, start)
  const after = instructions.slice(start + block.length)
  return (
    (!before || before.endsWith('\n')) &&
    (!after || after.startsWith('\n')) &&
    !fenced(before) &&
    !locator.test(before) &&
    !locator.test(after)
  )
}
