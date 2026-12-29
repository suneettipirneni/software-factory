// Opt-in public read. Record selectors and validation only, never issue bodies.
import assert from 'node:assert/strict'
import { github } from '../server/github.ts'
import { topicFor } from '../shared/githubTopic.ts'
import { githubTarget } from '../src/workspace/githubTarget.ts'

const repo = 'cli/cli'
const list = await github(process.cwd(), { repo })
for (const kind of ['issues', 'pull']) {
  const row = (kind === 'issues' ? list.issues : list.pulls)[0]
  assert.ok(row, 'No candidate for ' + kind)
  const target = githubTarget(row.url)
  assert.equal(target.phase, 'item')
  const result = await github(process.cwd(), target.query)
  assert.equal(result.issues.length + result.pulls.length, 1)
  const item = (kind === 'issues' ? result.issues : result.pulls)[0]
  assert.equal(item.url, row.url)
  const topic = topicFor(repo, kind, item)
  assert.ok(topic)
  console.log(
    JSON.stringify({ url: item.url, state: item.state, head: topic.head, verified: true }),
  )
}
