import { test as base } from '@playwright/test'
import { copyFile, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { GitHubReader } from '../../server/ciLaunch'
import { startFactory } from '../../server/service'

// Clearing tasks alone does not reset a workspace. On reconnect the renderer
// restores turns from the goal ledger and any unacknowledged admissions.
export const test = base.extend<{
  withRecording: boolean
  withArtifact: boolean
  githubRead: GitHubReader | undefined
  rendererDir: string
}>({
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
