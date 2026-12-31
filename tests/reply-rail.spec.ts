import { expect, test } from '@playwright/test'

for (const scale of [1, 2]) {
  test.describe('reply connectors at ' + scale + 'x', () => {
    test.use({ deviceScaleFactor: scale })
    test('the elbow and spine share one opacity layer with no gaps', async ({ page }) => {
      const repo = 'local/messaging'
      const team = ['You', 'Lead', 'You', 'Lead'].map((author, i) => ({
        id: String(i),
        created: Date.now() + i,
        author,
        repo,
        channel: 'general',
        parent: i ? '0' : undefined,
        body: [
          'What is next?',
          'Check the refund path.',
          'Which test?',
          'The discount regression.',
        ][i],
      }))
      await page.route('**/api/info', async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), project: repo } })
      })
      await page.route('**/api/state', (route) =>
        route.fulfill({
          json: route.request().postDataJSON().key ? { revision: '1' } : { team, tasks: [] },
        }),
      )
      await page.goto('/')
      await page.getByTitle('Team', { exact: true }).click()
      const rails = page.locator('.reply-rail')
      await expect(rails).toHaveCount(3)
      const rows = await rails.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { top, bottom } = node.getBoundingClientRect()
          return {
            top,
            bottom,
            alpha: getComputedStyle(node).opacity,
            elbow: getComputedStyle(node, '::before').borderLeftColor,
            spine: getComputedStyle(node, '::after').content,
          }
        }),
      )
      for (const [i, r] of rows.entries()) {
        expect(r.alpha).toBe('0.32')
        expect(r.elbow).not.toContain('rgba')
        if (i) expect(r.top).toBeCloseTo(rows[i - 1].bottom, 1)
        expect(r.spine === 'none').toBe(i === 2)
      }
      if (process.env.FACTORY_EVIDENCE)
        await page
          .locator('.team-conversation')
          .screenshot({ path: process.env.FACTORY_EVIDENCE + '/rail-' + scale + '.png' })
    })
  })
}

test('the channel title animates changes once and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      if (this.matches('.team-location [data-slot="changing-text"]'))
        this.setAttribute('data-motion-seen', this.textContent || '')
      return animate.apply(this, args)
    }
  })
  await page.goto('/')
  await page.getByTitle('Team', { exact: true }).click()
  const title = page.locator('.team-location h3')
  await page
    .locator('.team-channels')
    .getByRole('button', { name: 'engineering', exact: true })
    .click()
  await expect(title).toHaveText('#engineering')
  await expect(title.locator('[data-motion-seen]')).toHaveAttribute(
    'data-motion-seen',
    '#engineering',
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.team-channels').getByRole('button', { name: 'general', exact: true }).click()
  await expect(title).toHaveText('#general')
  await expect(title.locator('[data-motion-seen]')).toHaveAttribute(
    'data-motion-seen',
    '#engineering',
  )
})
