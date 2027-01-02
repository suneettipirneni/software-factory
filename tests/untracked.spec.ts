import { openView } from './fixtures/openView'
import { expect, test } from '@playwright/test'

test('new file stays local until preview and requires fresh verification to download', async ({
  page,
}) => {
  const id = '1'.repeat(64)
  const revision = '2'.repeat(64)
  const patch =
    'diff --git "a/main.ts" "b/main.ts"\nnew file mode 100644\n--- /dev/null\n+++ "b/main.ts"\n@@ -0,0 +1,1 @@\n+export {}\n'
  const events: string[] = []
  await page.route('**/api/tree', async (route) => {
    const input = route.request().postDataJSON()
    if (input.action === 'export') {
      expect(input).toEqual({ action: 'export', scope: 'untracked', files: [{ id, revision }] })
      events.push('export')
      return route.fulfill({ status: 400, json: { error: 'Review changed content again.' } })
    }
    if (input.id) {
      expect(input.preview).toBe('untracked')
      events.push('preview')
      return route.fulfill({ json: { patch, revision } })
    }
    events.push('list')
    return route.fulfill({
      json: {
        repository: true,
        branch: 'main',
        omitted: 0,
        files: [{ id, scope: 'untracked', status: 'Untracked', path: 'main.ts' }],
      },
    })
  })
  await page.goto('/')
  await openView(page, 'Working tree')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Preview new file')).toBeVisible()
  await expect(button('Export patch')).toBeDisabled()
  expect(events).toEqual(['list'])
  await button('Preview new file').click()
  await button('Mark reviewed').click()
  await page.getByLabel('Select untracked main.ts').click()
  await expect(button('Draft review')).toBeDisabled()
  await button('Hide preview').click()
  expect(events).toEqual(['list', 'preview'])
  await button('Export patch').click()
  await button('Verify and download').click()
  await expect(page.getByText('Review changed content again.')).toBeVisible()
  expect(events).toEqual(['list', 'preview', 'export'])
  await expect(button('Retry download')).toBeEnabled()
})
