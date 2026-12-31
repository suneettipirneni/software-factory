import type { Frame } from 'playwright-core'
import type { QaLayout } from '../../shared/production/contracts.ts'

// Only the initial narrow layout is sampled. Neither real-device behavior nor
// states reached later in the desktop journey are inferred from this check.
export async function narrowLayout(app: Frame): Promise<QaLayout> {
  await app.waitForLoadState('load')
  await app.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  const flags = await app.evaluate(() => {
    if (window.innerWidth !== 320) return
    const responsive = Array.from(document.querySelectorAll('meta[name="viewport" i]')).some(
      (node) =>
        /(?:^|[,;\s])width\s*=\s*device-width(?:$|[,;\s])/i.test(
          node.getAttribute('content') ?? '',
        ),
    )
    const language = Boolean(document.documentElement.lang.trim())
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 2

    // Ignore inline links, icon groups, obscured controls and decorative
    // duplicates. Check a sole action or an explicitly primary/submit button.
    const buttons = Array.from(
      document.querySelectorAll(
        'button, input[type="submit"], input[type="button"], [role="button"]',
      ),
    ).filter((node) => {
      if (
        node.closest(':disabled,[aria-disabled="true"],[inert]') ||
        !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        return false
      const r = node.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return r.width > 0 && r.height > 0 && !!hit && node.contains(hit)
    })
    const small = buttons.some((node) => {
      if (
        buttons.length > 1 &&
        !node.matches('.primary,[data-variant="primary"],[type="submit"],form button:not([type])')
      )
        return false
      const r = node.getBoundingClientRect()
      return Math.min(r.width, r.height) < 24
    })
    return [!responsive, !language, overflow, small]
  })

  // The document is untrusted. Construct the report here from fixed codes.
  const labels: QaLayout['warnings'] = ['viewport', 'language', 'overflow', 'small-controls']
  if (
    !Array.isArray(flags) ||
    flags.length !== labels.length ||
    labels.some((_, i) => typeof flags[i] !== 'boolean')
  )
    throw Error('Narrow layout check unavailable.')
  return { width: 320, warnings: labels.filter((_, i) => flags[i]) }
}
