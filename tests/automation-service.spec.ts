import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startFactory } from '../server/service'
import { openStore } from '../server/storage'

test('real scheduler to operator review, explicit CLI fixture launch, recovery and no replay', async ({
  page,
}) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'factory-schedule-')))
  const workspace = join(temp, 'project')
  const file = join(temp, 'state.sqlite')
  const old = process.env.FACTORY_DB
  process.env.FACTORY_DB = file
  let service: Awaited<ReturnType<typeof startFactory>> | undefined
  const start = () => startFactory(workspace, 0, resolve('dist'), resolve('tests/fixtures/codex'))
  try {
    mkdirSync(workspace)
    const db = openStore(workspace, file)
    const repo = 'local/project'
    const due = Date.now() - 90000
    try {
      db.save({
        key: 'library',
        value: [
          {
            id: 'build',
            kind: 'Agents',
            name: 'Builder',
            body: 'Check the code.',
            effort: 'medium',
          },
          {
            id: 'check',
            kind: 'Playbooks',
            name: 'Release readiness',
            body: 'Report release risks.',
            profile: 'Builder',
          },
          {
            id: 'release',
            kind: 'Automations',
            name: 'Monday review',
            repo,
            body: 'check',
            enabled: true,
            next: due,
            cadence: 'Once',
          },
        ],
      })
    } finally {
      db.close()
    }
    service = await start()
    const inspect = () => {
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        const jobs = db.prepare('select id, access from jobs').all()
        const tickets = db.prepare('select body from tickets').all()
        const library = JSON.parse(
          db.prepare("select body from state where name='library'").get()!.body as string,
        )
        const receipts = db.prepare('select job from session_admissions').all()
        const tasks = JSON.parse(
          (db.prepare("select body from state where name='tasks'").get()?.body as string) || '[]',
        )
        return { jobs, tickets, library, receipts, tasks }
      } finally {
        db.close()
      }
    }
    const openHistory = async () => {
      await page.goto(service!.url)
      await page.getByTitle('Automations', { exact: true }).click()
      return page.getByRole('region', { name: 'Automation history' })
    }
    const history = await openHistory()
    await expect(history.locator('.automation-run')).toHaveCount(1)
    await history.getByRole('button', { name: 'Skip run for Monday review' }).click()
    await expect(history).toContainText('Skipped')
    await expect.poll(() => inspect().tasks[0]?.decision).toBe('Skipped')
    await page.reload()
    await page.getByTitle('Automations', { exact: true }).click()
    await expect(history).toContainText('Skipped')
    await expect(history.locator('[data-phase="Skipped"]')).toHaveCount(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/restorable.png' })
    await history.getByRole('button', { name: 'Restore to queue for Monday review' }).click()
    await history.getByRole('button', { name: 'Review draft for Monday review' }).click()
    const before = inspect()
    expect(before.jobs).toHaveLength(0)
    expect(before.tickets).toHaveLength(1)
    const ticket = JSON.parse(before.tickets[0].body as string)
    expect(ticket.automation.due).toBe(due)
    expect(before.library.find((item: { id: string }) => item.id === 'release').enabled).toBe(false)
    await page.getByRole('button', { name: 'Run with Codex' }).click()
    await expect(page.locator('.inspector .log')).toContainText('ready')
    await expect(page.locator('.inspector')).toContainText('SF-S1')
    await page.getByTitle('Automations', { exact: true }).click()
    await expect(history).toContainText('Needs review')
    await expect.poll(() => inspect().tasks[0]?.outcome).toBe('completed')
    expect(inspect().receipts).toHaveLength(0)
    await page.goto('about:blank')
    service.close()
    service = await start()
    const reopened = await openHistory()
    await expect(reopened.locator('.automation-run')).toHaveCount(1)
    await expect(reopened).toContainText('Needs review')
    await reopened.getByRole('button', { name: 'Open run for Monday review' }).click()
    await expect(page.locator('.inspector .log')).toContainText('ready')
    const after = inspect()
    expect(after.jobs).toEqual([{ id: ticket.dispatchId, access: 'read-only' }])
    expect(after.tickets).toHaveLength(1)
    if (process.env.FACTORY_EVIDENCE)
      await page.screenshot({ path: process.env.FACTORY_EVIDENCE + '/reopened.png' })
  } finally {
    service?.close()
    if (old === undefined) delete process.env.FACTORY_DB
    else process.env.FACTORY_DB = old
    rmSync(temp, { recursive: true, force: true })
  }
})
