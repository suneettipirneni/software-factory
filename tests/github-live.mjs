// Opt-in. Exercise the same read-only CLI calls and draft builder as the workspace.
// Keep PR text, source excerpts and account information out of the journal.
import assert from 'node:assert/strict'
import { github } from '../server/github.ts'
import { parseFiles, patchDraft } from '../src/workspace/githubPatchFiles.ts'

const repo = 'cli/cli'
const read = (input) => github(process.cwd(), { repo, ...input })
const catalog = await read({})
const number = process.argv[2]
const size = (pr) => pr.additions + pr.deletions
const pr = catalog.pulls
  .filter((p) => !number || String(p.number) === number)
  .filter((p) => p.headRefOid && size(p) > 0)
  .sort((a, b) => size(a) - size(b))[0]
assert.ok(pr, 'No open pull request with a text change')
const target = { pull: pr.number, head: pr.headRefOid }
const before = await read(target)
const { files, omitted } = parseFiles(before.patch)
assert.ok(files.length, 'No paths in the pull request diff')
const checks = await read({ checks: pr.number, head: target.head })
const review = await read({ reviews: pr.number, head: target.head })
assert.equal(review.head, target.head)
const draft = patchDraft(before, await read(target), [files[0].path])
assert.ok(draft.instructions.includes(JSON.stringify(files[0].path)))
assert.ok(draft.instructions.includes(before.revision))
console.log(
  JSON.stringify(
    {
      at: new Date().toISOString(),
      url: pr.url,
      head: target.head,
      issues: catalog.issues.length,
      pulls: catalog.pulls.length,
      runs: catalog.runs.length,
      unavailable: catalog.unavailable,
      checks: checks.length,
      threads: review.threads.length,
      files: files.length,
      reported: before.total,
      omitted,
      draftVerified: true,
    },
    null,
    2,
  ),
)
