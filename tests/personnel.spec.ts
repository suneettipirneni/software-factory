import { test } from './fixtures/workspace'
import { expect } from '@playwright/test'
test('staffing and scoped training use saved people without starting agent work', async ({
  page,
}) => {
  const starts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/start')) starts.push(r.url())
  })
  await page.goto('/')
  const team = page.getByTitle('Team', { exact: true })
  await team.click()
  const builder = page.locator('[data-profile-id="build-api"]')
  const name = (await builder.getAttribute('title'))!.slice(8)
  const field = page.getByLabel('Team message', { exact: true })
  async function send(text: string, summary: string) {
    await field.fill(text)
    await expect(page.getByRole('region', { name: 'Team changes' })).toContainText(summary)
    await field.press('Enter')
    await expect(field).toHaveText('')
  }
  await send('Can you take ' + name + ' off the project?', 'Off this project')
  await expect(builder).toContainText('Off project')
  await send('Please bring ' + name + ' back onto the team', 'Prioritize')
  await send('Train ' + name + ' on SQLite and React globally', 'All projects')
  await send('Teach ' + name + ' SQLite: test restart recovery before shipping', 'This project')
  await expect(
    page.getByRole('button', { name: 'Updated skills · ' + name + ' · SQLite · This project' }),
  ).toBeVisible()
  await send('Hire another backend engineer', 'New backend engineer')
  await page.reload()
  await team.click()
  await field.fill('Remove the backend engineer from this project')
  const picker = page.getByRole('region', { name: 'Team changes' })
  await expect(picker.getByRole('button').filter({ hasText: 'Backend engineer' })).toHaveCount(2)
  await picker.getByRole('button').filter({ hasText: name }).click()
  await expect(picker).toContainText('Off this project')
  await field.press('Enter')
  await expect(builder).toContainText('Off project')
  await expect(field).toHaveText('')
  await send('Add ' + name + ' to the project', 'Prioritize')
  await page.getByTitle('Project team').click()
  await page.getByRole('radio', { name: 'Directory' }).click()
  await expect(page.getByLabel('Assignment for ' + name, { exact: true })).toHaveValue('include')
  await page.getByText('SQLite · Project', { exact: true }).click()
  await expect(
    page.getByText('test restart recovery before shipping', { exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await send('Remove SQLite from ' + name + '’s skills', 'Remove from')
  expect(starts).toEqual([])
})

test('import a personal Markdown skill, find its owner and revoke it', async ({ page }, info) => {
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const name = (await page.locator('[data-profile-id="build-api"]').getAttribute('title'))!.slice(8)
  await page.getByTitle('Project team').click()
  await page.getByRole('radio', { name: 'Directory' }).click()
  const search = page.getByLabel('Find a specialist')
  await search.fill(name + ' Backend engineer')
  await page.getByText('Add skill', { exact: true }).filter({ visible: true }).click()
  // The delayed read must not replace a newer edit to the same form.
  await page.evaluate(() => {
    const read = File.prototype.text
    File.prototype.text = function () {
      if (this.name !== 'slow.md') return read.call(this)
      return new Promise((resolve) =>
        window.addEventListener('finish-file', () => resolve('# Too late'), { once: true }),
      )
    }
  })
  const input = page.getByLabel('Import Markdown instructions').filter({ visible: true })
  await input.setInputFiles({
    name: 'slow.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Too late'),
  })
  const title = page.getByLabel('Skill name', { exact: true }).filter({ visible: true })
  await title.fill('Keep my draft')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-file')))
  await expect(title).toHaveValue('Keep my draft')
  const file = '# Trace review\nKeep one span for every slow database query.'
  await page
    .getByLabel('Import Markdown instructions')
    .filter({ visible: true })
    .setInputFiles({ name: 'SKILL.md', mimeType: 'text/markdown', buffer: Buffer.from(file) })
  await expect(
    page.getByLabel('Skill name', { exact: true }).filter({ visible: true }),
  ).toHaveValue('Trace review')
  await search.fill('not my person')
  await search.fill(name + ' Backend engineer')
  await expect(page.getByLabel('Skill instructions').filter({ visible: true })).toHaveValue(file)
  await page.getByLabel('Skill scope').filter({ visible: true }).selectOption('global')
  await page.getByRole('button', { name: 'Install skill' }).click()
  const remove = page.getByLabel('Remove global Trace review from ' + name)
  await expect(remove).toBeVisible()
  await page.getByText('Add skill', { exact: true }).filter({ visible: true }).click()
  await search.fill('Trace review')
  await expect(remove).toBeVisible()
  await page.screenshot({ path: info.outputPath('profile.png') })
  await remove.click()
  await page.getByRole('button', { name: 'Remove skill', exact: true }).click()
  await expect(remove).toHaveCount(0)
})
