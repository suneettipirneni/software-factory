import { test as base } from '@playwright/test'
import { copyFile, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { GitHubReader } from '../../server/ciLaunch'
import { legacyLibrary } from '../../src/workspace/agentProfiles'
import { startFactory } from '../../server/service'

// These established workflows address profiles by their original saved names.
// Keep new suites on the real first-run defaults. An individual describe can
// opt either way with test.use({ legacyAgents: true | false }).
const savedRosterSuites = new Set([
  'agent-flows.spec.ts',
  'automatic-review.spec.ts',
  'browser-team.spec.ts',
  'cancel-turn.spec.ts',
  'channel-ask.spec.ts',
  'channel-replies.spec.ts',
  'direct-chat.spec.ts',
  'discussion-setup.spec.ts',
  'extend-cycle.spec.ts',
  'github-discussion.spec.ts',
  'goal-blocker.spec.ts',
  'recent-answers.spec.ts',
  'stalled-goal.spec.ts',
  'team-delivery.spec.ts',
  'team-draft-reload.spec.ts',
  'team-rerun.spec.ts',
  'thread-ask.spec.ts',
  'thread-progress.spec.ts',
  'workspace.spec.ts',
])

// Clearing tasks alone does not reset a workspace. On reconnect the renderer
// restores turns from the goal ledger and any unacknowledged admissions.
export const test = base.extend<{
  legacyAgents: boolean | undefined
  seedRoster: void
  withRecording: boolean
  withArtifact: boolean
  githubRead: GitHubReader | undefined
  rendererDir: string
}>({
  legacyAgents: [undefined, { option: true }],
  seedRoster: [
    async ({ legacyAgents, request, baseURL }, use, info) => {
      if (legacyAgents ?? savedRosterSuites.has(basename(info.file))) {
        if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1')
          throw Error('A local test workspace is required.')
        const saved = await request.post('/api/state', {
          headers: { Origin: new URL(baseURL).origin, 'X-Factory': '1' },
          data: { key: 'library', value: legacyLibrary() },
        })
        if (!saved.ok()) throw Error('Unable to seed saved profiles: ' + (await saved.text()))
      }
      await use()
    },
    { auto: true },
  ],
  withRecording: false,
  withArtifact: false,
  rendererDir: resolve('dist'),
  githubRead: [undefined, { option: true }],
  baseURL: async ({ githubRead, rendererDir, withArtifact, withRecording, browser }, use) => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'factory-browser-')))
    const { FACTORY_DB, FACTORY_PROJECTS } = process.env
    let server: Awaited<ReturnType<typeof startFactory>> | undefined
    try {
      process.env.FACTORY_DB = ':memory:'
      process.env.FACTORY_PROJECTS = ''
      if (withRecording) {
        const context = await browser.newContext({
          recordVideo: { dir: directory, size: { width: 320, height: 200 } },
          viewport: { width: 320, height: 200 },
        })
        const preview = await context.newPage()
        const video = preview.video()!
        try {
          await preview.setContent(
            '<button onclick="document.body.textContent=String(0)">Clear cart</button>',
          )
          await preview.getByRole('button').click()
          await preview.screenshot()
        } finally {
          await context.close()
        }
        await video.saveAs(join(directory, 'cart.webm'))
      }
      if (withArtifact) await copyFile('desktop/icon.png', join(directory, 'example.png'))
      await writeFile(join(directory, 'README.md'), '# Software Factory\n')
      await writeFile(
        join(directory, 'package.json'),
        JSON.stringify({ packageManager: 'pnpm@12.31.0', scripts: { test: 'node --test' } }),
      )
      server = await startFactory(
        directory,
        0,
        rendererDir,
        resolve('tests/fixtures/codex'),
        undefined,
        undefined,
        githubRead,
      )
      await use(server.url)
    } finally {
      server?.close()
      if (FACTORY_DB === undefined) delete process.env.FACTORY_DB
      else process.env.FACTORY_DB = FACTORY_DB
      if (FACTORY_PROJECTS === undefined) delete process.env.FACTORY_PROJECTS
      else process.env.FACTORY_PROJECTS = FACTORY_PROJECTS
      await rm(directory, { recursive: true, force: true })
    }
  },
})
