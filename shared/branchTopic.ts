import { z } from 'zod'

const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const ref = z
  .string()
  .max(512)
  .refine(
    (value) =>
      !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp} ~^:?*\[\\]/u.test(value) &&
      !value.includes('..') &&
      !value.includes('@{') &&
      !value.endsWith('.') &&
      value.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.lock')),
  )
const path = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (value) =>
      !/[\0\p{Cs}]/u.test(value) &&
      !/^[A-Za-z]:[\\/]/.test(value) &&
      !value.startsWith('\\') &&
      !/(?:^|[\\/])(?:\.\.|\.git)(?:[\\/]|$)/i.test(value) &&
      value.split('/').every((part) => part && part !== '.'),
  )

// Preserve exact Git names, escaping visual line breaks and direction changes
// that JSON alone leaves intact. No path is ever interpreted as an instruction.
export function branchContext(value: unknown) {
  return JSON.stringify(value).replace(
    /[\u007f-\u009f\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
}

export const branchTopic = z
  .strictObject({
    branch: z.union([z.literal('HEAD'), ref.refine((name) => name.startsWith('refs/heads/'))]),
    head: oid,
    base: ref.refine((name) => name.startsWith('refs/heads/') || name.startsWith('refs/remotes/')),
    tip: oid,
    ancestor: oid,
    paths: z
      .array(path)
      .max(20)
      .refine((paths) => new Set(paths).size === paths.length)
      .transform((paths) => paths.slice().sort()),
  })
  .refine(
    (topic) => topic.head.length === topic.tip.length && topic.tip.length === topic.ancestor.length,
    'Commit IDs must use the same Git object format.',
  )
  .refine(
    (topic) => branchContext(topic).length <= 6000,
    'Select fewer paths to fit this Team message.',
  )

export type BranchTopic = z.infer<typeof branchTopic>

// Match the compact local key format used by GitHub discussions. Hashing
// keeps long selections within Team's 180-character source limit. Lookup
// checks the full snapshot independently, never relying on a hash alone.
export function branchTopicId(project: string, topic: BranchTopic) {
  const { branch, head, base, tip, ancestor, paths } = branchTopic.parse(topic)
  const key = JSON.stringify([project, branch, head, base, tip, ancestor, paths])
  let hash = 0x6c62272e07bb014262b821756295c58dn
  for (const byte of new TextEncoder().encode(key))
    hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * 0x1000000000000000000013bn)
  return 'branch-' + hash.toString(16).padStart(32, '0')
}
