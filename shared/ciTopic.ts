import { z } from 'zod'
import { failed } from './github.ts'
import { githubTopic } from './githubTopic.ts'

const id = z.int().positive()
const label = z
  .string()
  .max(1024)
  .refine((s) => !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(s))
const name = label.regex(/\S/)
const conclusion = z.string().regex(/^[a-zA-Z_]{1,64}$/)
const step = z.strictObject({ number: id, name, conclusion: conclusion.refine(failed) })
const job = z
  .strictObject({
    id,
    name,
    conclusion,
    steps: z
      .array(step)
      .max(5)
      .refine((rows) => rows.every((s, i) => !i || s.number > rows[i - 1].number)),
    omitted: z.int().nonnegative(),
  })
  .refine((j) => failed(j.conclusion) || j.steps.length > 0)

export const ciTopic = z.strictObject({
  repo: githubTopic.shape.repo,
  run: id,
  attempt: id,
  head: z.string().regex(/^[a-f0-9]{40}$/),
  name,
  headBranch: label,
  jobs: z
    .array(job)
    .min(1)
    .max(6)
    .refine((rows) => rows.every((j, i) => !i || j.id > rows[i - 1].id)),
})
export type CiTopic = z.infer<typeof ciTopic>

// Match the compact Team key convention. Mutable labels and conclusions
// are compared separately so conflicting snapshots cannot create two roots.
export function ciTopicId(project: string, topic: CiTopic) {
  const { repo, run, attempt, head, jobs } = ciTopic.parse(topic)
  const key = JSON.stringify([
    project,
    repo.toLowerCase(),
    run,
    attempt,
    head,
    jobs.map((j) => j.id),
  ])
  let hash = 0x6c62272e07bb014262b821756295c58dn
  for (const byte of new TextEncoder().encode(key))
    hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * 0x1000000000000000000013bn)
  return 'ci-' + hash.toString(16).padStart(32, '0')
}
