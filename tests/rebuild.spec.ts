import { expect } from '@playwright/test'
import { test as workspace } from './fixtures/workspace'
import { mkdtemp, symlink, cp, rename, rm } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'

// Vite empties the output directory before publishing the next build.
// Give this test a private copy so other open Factory apps aren't affected.
const test = workspace.extend({
  rendererDir: async ({}, use) => {
    const root = await mkdtemp(join(tmpdir(), 'factory-rebuild-'))
    try {
      await symlink(resolve('server'), join(root, 'server'), 'dir')
      const dist = join(root, 'dist')
      await cp(resolve('dist'), dist, { recursive: true })
      await use(dist)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
})
test('an unvisited route and a Team draft survive replacing the build directory', async ({
  page,
  rendererDir,
}) => {
  const failures: [string, number][] = []
  const responses: string[] = []
  page.on('response', (r) => {
    if (r.url().includes('/assets/')) {
      responses.push(r.url())
      if (!r.ok()) failures.push([r.url(), r.status()])
    }
  })
  const shot = async (name: string) => {
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({
        path: join(process.env.FACTORY_EVIDENCE, 'rebuild-' + name + '.png'),
      })
  }
  const open = (name: string) => page.getByTitle(name, { exact: true }).click()
  await page.goto('/')
  await open('Team')
  const message = 'Keep the operator decision in the next review.'
  const editor = page.getByLabel('Team message')
  await editor.fill(message)
  await expect(editor).toHaveText(message)
  await shot('before')
  expect(responses.some((url) => url.includes('/assets/Goals-'))).toBe(false)
  expect(dirname(rendererDir).startsWith(join(tmpdir(), 'factory-rebuild-'))).toBe(true)
  await rename(rendererDir, join(dirname(rendererDir), 'removed-build'))
  await open('Goals')
  await expect(page.getByRole('button', { name: 'New goal', exact: true })).toBeVisible({
    timeout: 8000,
  })
  await shot('during')
  expect(responses.some((url) => url.includes('/assets/Goals-'))).toBe(true)
  await open('Team')
  await expect(editor).toHaveText(message)
  await shot('after')
  expect(failures).toEqual([])
})
