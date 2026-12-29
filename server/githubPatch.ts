import { createHash } from 'node:crypto'
import { z } from 'zod'
import { stalePatch, type PullPatch } from '../shared/github.ts'

const sha = z.string().regex(/^[a-f0-9]{40}$/)
const metadata = z.object({
  number: z.number().int().positive(),
  url: z.string(),
  headRefOid: sha,
  baseRefOid: sha,
  changedFiles: z.number().int().nonnegative(),
})

// The CLI reads by PR number. Bracket the diff with identity reads so a push
// or a change of base cannot label one patch with a different revision.
export async function readPullPatch(
  read: (args: string[]) => Promise<string>,
  repo: string,
  pull: number,
  head?: string,
): Promise<PullPatch> {
  const selector = [String(pull), '--repo', 'github.com/' + repo]
  async function inspect() {
    const raw = await read([
      'pr',
      'view',
      ...selector,
      '--json',
      'number,url,headRefOid,baseRefOid,changedFiles',
    ])
    let info: z.infer<typeof metadata>
    try {
      info = metadata.parse(JSON.parse(raw))
    } catch {
      throw Error('Could not verify the patch revision. Refresh the repository.')
    }
    if (
      info.number !== pull ||
      info.url.toLowerCase() !== 'https://github.com/' + repo.toLowerCase() + '/pull/' + pull ||
      (head && info.headRefOid !== head)
    )
      throw Error(stalePatch)
    return { repo, pull, head: info.headRefOid, base: info.baseRefOid, total: info.changedFiles }
  }
  const before = await inspect()
  const patch = await read(['pr', 'diff', ...selector, '--color', 'never'])
  const after = await inspect()
  if (before.base !== after.base || before.head !== after.head || before.total !== after.total)
    throw Error(stalePatch)
  const revision = createHash('sha256')
    .update(JSON.stringify(before))
    .update('\0')
    .update(patch)
    .digest('hex')
  return { ...before, patch, revision }
}
