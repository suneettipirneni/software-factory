import type { Report } from '../../shared/contracts'
export type { Report }
export function packages(report: Report) {
  const result: { title: string; body: string; selected: boolean }[] = []
  let intro = '',
    fence = false
  for (const line of report.body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const match = !fence && line.match(/^#{2,3}\s+(.+)/)
    if (match) result.push({ title: match[1].trim(), body: '', selected: true })
    else if (result.length) result[result.length - 1].body += line + '\n'
    else intro += line + '\n'
  }
  if (!result.length) return [{ title: report.title, body: report.body, selected: true }]
  return result.map((p) => ({
    ...p,
    body: [intro.trim(), p.body.trim()].filter(Boolean).join('\n\n'),
  }))
}
