import { apiPreview } from './apiPreview.ts'
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "connect-src 'none'",
  "object-src 'none'",
  "worker-src 'none'",
].join('; ')
const head = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">`

// In srcdoc the browser resolves even "#section" against the embedding URL.
// Handle the default action after app listeners, without requesting a URL or
// changing history. Actual navigation remains restricted by the outer CSP.
const fragments = `<script>
addEventListener('DOMContentLoaded', () => {
  addEventListener('click', event => {
    if (event.defaultPrevented) return
    const link = event.composedPath().find(node => node instanceof Element && node.matches('a[href],area[href]'))
    if (!link) return
    event.preventDefault()
    const href = link.getAttribute('href').trim()
    if (!href.startsWith('#') || href.length === 1) return
    let id
    try { id = decodeURIComponent(href.slice(1)) } catch { return }
    const target = document.getElementById(id)
    if (!target) return
    if (!target.hasAttribute('tabindex') && target.tabIndex < 0) {
      target.setAttribute('tabindex', '-1')
      target.addEventListener('blur', () => {
        if (target.getAttribute('tabindex') === '-1') target.removeAttribute('tabindex')
      }, { once: true })
    }
    target.focus({ preventScroll: true })
    target.scrollIntoView()
  })
}, { once: true })
document.currentScript.remove()
</script>`

// A sandboxed page can still navigate its own frame. A trusted outer
// document constrains that frame's destinations while permitting srcdoc.
// Both levels need allow-forms for submit events, including Enter. The CSP
// on both documents forbids actual submission, even if JS doesn't cancel it.
// Keep the two documents in separate opaque origins without same-origin.
export function frameSource(html: string, localApi = false) {
  const inner = (head + (localApi ? apiPreview : '') + fragments + html)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  return (
    head +
    `<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block;background:white}</style><iframe title="App content" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" srcdoc="${inner}"></iframe>`
  )
}
