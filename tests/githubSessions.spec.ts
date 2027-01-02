import { openView } from './fixtures/openView'
import { expect, test } from '@playwright/test'
import type { Task } from '../src/tasks/types'

function session(id: number, title: string, link: string, repo = 'local/web'): Task {
  return {
    id,
    title,
    repo,
    agent: 'Codex',
    stage: 'Review',
    source: 'Local',
    branch: 'main',
    seconds: 0,
    entries: [
      { kind: 'user', text: 'Please investigate ' + link },
      { kind: 'assistant', text: 'See https://github.com/org/a/issues/7 for comparison.' },
    ],
  }
}
test('GitHub links respect the item, repository and saved project, including hidden batch selections', async ({
  page,
}) => {
  const tasks = [
    session(700, 'Web triage', 'https://github.com/org/a/issues/7'),
    session(701, 'Review rollout', 'https://github.com/org/a/pull/7'),
    session(702, 'Other repository', 'https://github.com/org/b/issues/7'),
    session(703, 'API triage', 'https://github.com/org/a/issues/7', 'local/api'),
    session(704, 'Longer number', 'https://github.com/org/a/issues/71'),
  ]
  let starts = 0
  await page.route('**/api/start', (route) => {
    starts++
    return route.abort()
  })
  await page.route('**/api/state', (route) =>
    route.fulfill({ json: route.request().postDataJSON().key ? {} : { tasks } }),
  )
  await page.route('**/api/github', (route) => {
    const repo = route.request().postDataJSON().repo || 'org/a'
    function item(number: number, kind: string) {
      return {
        number,
        title: 'Example ' + number,
        body: 'Reproduce ' + number,
        url: 'https://github.com/' + repo + '/' + kind + '/' + number,
        author: null,
        labels: [],
        assignees: [],
      }
    }
    return route.fulfill({
      json: {
        repo,
        pulls: [item(7, 'pull')],
        issues: [item(7, 'issues'), item(8, 'issues')],
        runs: [],
        unavailable: [],
      },
    })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const related = page.locator('.gh-grid .gh-related')
  async function connect() {
    await openView(page, 'GitHub')
    await button('Connect').click()
    await expect(related.locator('button')).toHaveCount(1)
    await expect(related).toContainText('Review rollout')
    await expect(related).toContainText('In review')
    await button('Draft Codex review').click()
    await expect(page.getByRole('alertdialog')).toContainText('Review rollout')
    await button('Cancel').click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Issues' }).click()
  }
  await page.goto('/')
  await connect()
  await expect(related.locator('button')).toHaveCount(2)
  await page.getByTitle('Repository', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'local/web', exact: true }).click()
  await connect()
  await expect(related.locator('button')).toHaveCount(1)
  await page.reload()
  await connect()
  await expect(related.locator('button')).toHaveCount(1)
  await expect(related).toContainText('Web triage')
  await button('Create issue draft').click()
  await expect(page.getByRole('alertdialog')).toContainText('Web triage')
  await button('Cancel').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveCount(0)
  await page.getByLabel('Select issue #7', { exact: true }).click()
  await page.getByLabel('Search GitHub').fill('#8')
  await page.getByLabel('Select issue #8', { exact: true }).click()
  await expect(related).toHaveCount(0)
  await button('Draft investigation').click()
  await expect(page.getByRole('alertdialog')).toContainText('Web triage')
  await button('Draft anyway').click()
  await expect(page.getByLabel('Instructions', { exact: true })).toHaveValue(
    /org\/a\/issues\/7[\s\S]*org\/a\/issues\/8/,
  )
  await page.keyboard.press('Escape')
  await page.getByLabel('GitHub repository').fill('org/b')
  await button('Connect').click()
  await expect(related.locator('button')).toHaveCount(1)
  await expect(related).toContainText('Other repository')
  await related.getByRole('button').click()
  await expect(page.locator('.inspector h2')).toHaveText('Other repository')
  expect(starts).toBe(0)
})
