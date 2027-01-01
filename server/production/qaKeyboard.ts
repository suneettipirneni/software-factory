import type { Frame, Page } from 'playwright-core'

// A single physical hold. The active element can change between keydowns.
export async function holdKey(page: Page, key: 'Enter' | 'Escape') {
  try {
    for (let n = 0; n < 6; n++) {
      await page.keyboard.down(key)
      await page.waitForTimeout(n === 0 ? 340 : 55)
    }
  } finally {
    await page.keyboard.up(key)
  }
}

// The disposable narrow page is still at its initial state. Check the first
// keyboard action there so the desktop journey starts with fresh app data.
// Moving focus alone is fine. Catch a second native button actually firing
// while the first is still present and disabled, before the user lets go.
export async function checkFocusTransfer(page: Page, app: Frame, name: () => Promise<string>) {
  await page.keyboard.press('Tab')
  const label = (await name()).trim()
  if (!label || /["“”`*]/.test(label)) return
  const probe = await app.evaluateHandle(() => {
    const first = document.activeElement
    if (!(first instanceof HTMLButtonElement) || first.form || first.disabled) return
    let activated = false
    let crossed = false
    document.addEventListener(
      'click',
      (event) => {
        if (!event.isTrusted || event.detail !== 0 || !(event.target instanceof HTMLButtonElement))
          return
        if (event.target === first) activated = true
        else if (activated && first.isConnected && first.disabled) crossed = true
      },
      true,
    )
    return () => crossed
  })
  try {
    if (!(await probe.evaluate((read) => typeof read === 'function'))) return
    await holdKey(page, 'Enter')
    if ((await probe.evaluate((read) => read?.())) === true) return label
  } finally {
    await probe.dispose()
  }
}
