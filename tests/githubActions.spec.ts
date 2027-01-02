import { openView } from './fixtures/openView'
import { test, expect, type Page } from '@playwright/test'
import type { WorkflowRun, WorkflowSnapshot } from '../shared/github'
const runs: WorkflowRun[] = ['Alpha', 'Beta'].map((name, i) => ({
  name,
  repo: 'org/web',
  head: String(i + 1).repeat(40),
  run: i + 1,
  attempt: 3,
  headBranch: 'dev',
  status: 'completed',
  conclusion: 'failure',
}))
function snapshot(r: WorkflowRun): WorkflowSnapshot {
  const { repo, head, run, attempt } = r
  const jobs = ['lint', 'unit', 'build'].map((suffix, i) => {
    const status = 'completed',
      conclusion = i === 2 ? 'success' : 'failure'
    return {
      id: 20 + i,
      name: r.name + ' ' + suffix,
      status,
      conclusion,
      stepCount: 60,
      steps: [
        { name: 'setup', number: 1, status, conclusion: 'success' },
        { number: 2, name: suffix + ' step', status, conclusion },
      ],
    }
  })
  return { repo, head, run, attempt, total: 85, jobs }
}
async function prepare(
  page: Page,
  response: (run: WorkflowRun) => Promise<WorkflowSnapshot | string>,
) {
  await page.route('**/api/github', async (route) => {
    const body = route.request().postDataJSON()
    if (!body.run)
      return route.fulfill({
        json: { repo: 'org/web', runs, issues: [], pulls: [], unavailable: [] },
      })
    const run = runs[body.run - 1]
    expect(body).toEqual({ repo: run.repo, run: run.run, head: run.head, attempt: run.attempt })
    const result = await response(run)
    return typeof result === 'string'
      ? route.fulfill({ status: 403, json: { error: result } })
      : route.fulfill({ json: result })
  })
  await page.goto('/')
  await openView(page, 'GitHub')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await page.getByRole('tab', { name: 'Actions' }).click()
}
test('Actions scopes the editable draft to the selected attempt and ignores late verification after switching runs', async ({
  page,
}) => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  let calls = 0
  await prepare(page, async (run) => {
    if (run.run === 1 && ++calls === 2) await wait
    return snapshot(run)
  })
  const draft = page.getByRole('button', { name: /Draft investigation/ })
  await page.getByLabel('Select Alpha lint').check()
  await draft.click()
  await expect(page.getByText(/Checking run…/)).toBeVisible()
  await page.locator('.gh-list').getByRole('button', { name: /Beta/ }).click()
  await expect(page.getByLabel('Select Beta lint')).not.toBeChecked()
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/github') && r.request().postDataJSON().run === 1,
  )
  release()
  await (await response).finished()
  await expect(draft).toBeDisabled()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Select Beta build')).toBeDisabled()
  await expect(page.getByText(/Partial results/)).toBeVisible()
  await expect(page.getByText(/Showing 2 of 60 steps/).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open job Beta unit' })).toHaveAttribute(
    'href',
    'https://github.com/org/web/actions/runs/2/job/21',
  )
  await page.getByLabel('Select Beta unit').check()
  await draft.click()
  const input = page.getByLabel('Instructions', { exact: true })
  await expect(input).toBeEditable()
  await expect(input).toHaveValue(/Beta unit/)
  await expect(input).toHaveValue(/unit step/)
  await expect(input).toHaveValue(/runs\/2\/attempts\/3/)
  await expect(input).toHaveValue(new RegExp(runs[1].head))
  await expect(input).not.toHaveValue(/Alpha|Beta lint|setup|Beta build/)
})
test('Actions retries access errors, refuses reruns and invalidates details after repo edits', async ({
  page,
}) => {
  let calls = 0
  await prepare(page, async (run) => {
    if (++calls === 1) return 'Check gh auth status.'
    return { ...snapshot(run), attempt: calls === 3 ? 4 : run.attempt }
  })
  await expect(page.getByText('Check gh auth status.')).toBeVisible()
  await page.getByRole('button', { name: 'Retry jobs' }).click()
  await page.getByLabel('Select Alpha lint').check()
  await page.getByRole('button', { name: /Draft investigation/ }).click()
  await expect(page.getByText(/run head or attempt changed/)).toBeVisible()
  await expect(page.getByLabel('Session title', { exact: true })).toHaveCount(0)
  await page.getByLabel('GitHub repository').fill('other/repo')
  await expect(page.getByText(/Connect or refresh the repository/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry jobs' })).toHaveCount(0)
})
