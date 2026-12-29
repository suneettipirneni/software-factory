import type { Page, Request } from 'playwright-core'
import type { BrowserDiagnostic } from '../shared/browser.ts'

// Bind one bounded buffer to a preview, independent of who has control.
// Console arguments, exception messages and request URLs can contain user data.
export function browserDiagnostics(page: Page, origin: string) {
  const rows: BrowserDiagnostic[] = []
  let sequence = 0
  function record(kind: BrowserDiagnostic['kind'], summary: string, location?: string) {
    const last = rows.at(-1)
    const at = Date.now()
    if (last && last.kind === kind && last.summary === summary && last.location === location) {
      last.count++
      last.at = at
      return
    }
    rows.push({ id: ++sequence, kind, summary, location, at, count: 1 })
    if (rows.length > 40) rows.shift()
  }
  function resource(request: Request, status: string) {
    if (!request.url().startsWith(origin + '/')) return
    const type = request.resourceType()
    const method = request.method()
    const verb = /^(GET|HEAD|POST|PUT|PATCH|OPTIONS|DELETE)$/.test(method) ? method : 'Request'
    record('network', verb + ' ' + type + ' · ' + status)
  }
  page.on('requestfailed', (request) => resource(request, 'Request failed'))
  page.on('response', (response) => {
    if (response.status() >= 400) resource(response.request(), 'HTTP ' + response.status())
  })
  page.on('console', (message) => {
    const type = message.type()
    if (type !== 'warning' && type !== 'error') return
    const { lineNumber, columnNumber, url } = message.location()
    const location =
      url.startsWith(origin + '/') && lineNumber >= 0 && columnNumber >= 0
        ? 'Line ' + (lineNumber + 1) + ', column ' + (columnNumber + 1)
        : undefined
    record('console', type === 'warning' ? 'Console warning' : 'Console error', location)
  })
  page.on('pageerror', (error) => {
    const name =
      /^(TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AggregateError)$/.test(
        error.name,
      )
        ? error.name
        : 'Error'
    const line = error.stack
      ?.split('\n')
      .find((s) => s.trimStart().startsWith('at ') && s.includes(origin + '/'))
    const location = line?.match(/:(\d{1,8}):(\d{1,8})\)?$/)
    record(
      'exception',
      'Uncaught ' + name,
      location ? 'Line ' + location[1] + ', column ' + location[2] : undefined,
    )
  })
  return () => rows.map((row) => ({ ...row }))
}

export function diagnosticReport(rows: BrowserDiagnostic[]) {
  if (!rows.length) return 'No browser issues recorded since opening this preview.'
  return [
    'Recent browser issues since opening this preview, newest first. Recheck after changes.',
    ...rows
      .slice(-12)
      .reverse()
      .map(
        (row) =>
          new Date(row.at).toISOString() +
          ' · ' +
          row.summary +
          (row.location ? ' · ' + row.location : '') +
          (row.count > 1 ? ' ×' + row.count : ''),
      ),
  ].join('\n')
}
