import type { Frame, Page } from 'playwright-core'

// A status change can replace a button under the pointer between the two
// clicks. Keep all DOM references and page text inside the disposable frame.
// A protected replacement may receive a click but leave state unchanged.
export async function checkPointerTransfer(page: Page, app: Frame, x: number, y: number) {
  const probe = await app.evaluateHandle(() => {
    let first: HTMLButtonElement | undefined
    let before: string | undefined
    function observe(event: MouseEvent) {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      const button = event.target.closest('button')
      if (!button || button.disabled) return
      if (!first) first = button
      else if (
        !first.isConnected &&
        first !== button &&
        first.textContent?.trim() !== button.textContent?.trim()
      )
        before = document.body.innerText
    }
    document.addEventListener('click', observe, true)
    return () => {
      document.removeEventListener('click', observe, true)
      return before !== undefined && before !== document.body.innerText
    }
  })
  try {
    await page.mouse.dblclick(x, y)
    return (await probe.evaluate((read) => read())) === true
  } finally {
    await probe.dispose()
  }
}
