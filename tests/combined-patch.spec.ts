import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startFactory } from '../server/service'

test('review and download a mixed delivery and replay the actual download in a clean worktree', async ({
  page,
}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'factory-delivery-')))
  const dir = join(root, 'source')
  const target = join(root, 'replay')
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=QA',
        '-c',
        'user.email=qa@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      {
        cwd: root,
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        stdio: 'pipe',
      },
    )
  const previous = process.env.FACTORY_DB
  process.env.FACTORY_DB = ':memory:'
  let server: Awaited<ReturnType<typeof startFactory>> | undefined
  try {
    git('init', '-b', 'main', dir)
    const write = (name: string, text: string) => writeFileSync(join(dir, name), text)
    write('cart.ts', 'export const subtotal = 99\n')
    write('README.md', 'Cart\n')
    git('-C', dir, 'add', '.')
    git('-C', dir, 'commit', '-m', 'Baseline')
    git('-C', dir, 'worktree', 'add', '--detach', target, 'HEAD')
    write('README.md', 'Cart totals\n')
    git('-C', dir, 'add', 'README.md')
    write('cart.ts', 'export const subtotal = 100\n')
    write(
      'cart.test.ts',
      "import { subtotal } from './cart.ts'\nif (subtotal !== 100) throw Error('Wrong total')\n",
    )
    const index = readFileSync(join(dir, '.git/index'))
    server = await startFactory(
      dir,
      0,
      resolve('dist'),
      resolve('tests/fixtures/codex'),
      0,
      join(root, 'trees'),
    )
    await page.goto(server.url)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await page.getByTitle('Projects & worktrees', { exact: true }).click()
    await click('Preview Git status for source on main')
    const status = page.getByRole('region', { name: 'Git status' })
    await expect(status.locator('dd')).toHaveText(['1', '1', '1', '0'])
    expect(readFileSync(join(dir, '.git/index'))).toEqual(index)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'checkout-preview.png') })
    await page.keyboard.press('Escape')
    await page.getByTitle('Working tree', { exact: true }).click()
    await click('Select tracked')
    await click('View staged README.md')
    await click('Mark reviewed')
    await click('View unstaged cart.ts')
    await click('Mark reviewed')
    await click('View untracked cart.test.ts')
    await click('Preview new file')
    await click('Mark reviewed')
    await page.getByLabel('Select untracked cart.test.ts').click()
    await click('Export patch')
    await expect(page.getByRole('dialog')).toContainText('3 combined files')
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/mixed-export.png' })
    const received = page.waitForEvent('download', { timeout: 10000 })
    await click('Verify and download')
    const patch = join(root, 'delivery.patch')
    await (await received).saveAs(patch)
    expect(readFileSync(join(dir, '.git/index'))).toEqual(index)
    git('-C', target, 'apply', '--check', patch)
    git('-C', target, 'apply', patch)
    for (const file of ['README.md', 'cart.ts', 'cart.test.ts']) {
      expect(readFileSync(join(target, file))).toEqual(readFileSync(join(dir, file)))
    }
    execFileSync(process.execPath, ['--experimental-strip-types', 'cart.test.ts'], { cwd: target })
    if (process.env.FACTORY_EVIDENCE)
      writeFileSync(join(process.env.FACTORY_EVIDENCE, 'mixed.patch'), readFileSync(patch))

    // Exercise the first-class worktree path separately from the patch download.
    await click('Export patch')
    await page.getByRole('tab', { name: 'New worktree' }).click()
    const branch = page.getByLabel('New branch', { exact: true })
    await branch.fill('main')
    await click('Create and stage')
    await expect(page.getByRole('dialog')).toContainText('Choose a new branch')
    await branch.fill('repair/cart-total')
    await expect(page.getByRole('dialog')).not.toContainText('Choose a new branch')
    await page.setViewportSize({ width: 320, height: 760 })
    const dialog = page.getByRole('dialog')
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'transfer-320.png') })
    const done = page.waitForResponse(
      (r) => r.url().endsWith('/api/projects') && r.request().postDataJSON().action === 'transfer',
    )
    await click('Create and stage')
    const result = await (await done).json()
    expect(result.transfer).toEqual({ phase: 'staged' })
    const checkout = result.choices.find((item: { id: string }) => item.id === result.selected)
    expect(checkout.path.startsWith(join(root, 'trees') + '/')).toBe(true)
    await expect(dialog).toContainText('Staged on repair/cart-total')
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'transfer-staged-320.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'transfer-ready.png') })
    await expect(page.getByRole('button', { name: 'Create and stage' })).toHaveCount(0)
    expect(readFileSync(join(dir, '.git/index'))).toEqual(index)
    expect(
      git('-C', checkout.path, 'diff', '--cached', '--name-only').toString().trim().split('\n'),
    ).toEqual(['README.md', 'cart.test.ts', 'cart.ts'])
    expect(git('-C', checkout.path, 'diff', '--name-only').length).toBe(0)
    for (const file of ['README.md', 'cart.ts', 'cart.test.ts'])
      expect(readFileSync(join(checkout.path, file))).toEqual(readFileSync(join(dir, file)))
    execFileSync(process.execPath, ['--experimental-strip-types', 'cart.test.ts'], {
      cwd: checkout.path,
    })
    const switched = page.waitForEvent('domcontentloaded')
    await click('Open worktree')
    await switched
    await page.getByTitle('Working tree', { exact: true }).click()
    await expect(page.getByRole('button', { name: 'View staged cart.test.ts' })).toBeVisible()
    await expect(page.locator('.tree-heading')).toContainText('repair/cart-total')
    await click('View staged cart.test.ts')
    await expect(page.locator('.tree-patch')).toContainText('Wrong total')
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: join(process.env.FACTORY_EVIDENCE, 'transfer-open.png') })
  } finally {
    server?.close()
    if (previous === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = previous
    rmSync(root, { recursive: true, force: true })
  }
})
