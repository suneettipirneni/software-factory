export type Format = 'bold' | 'italic' | 'code' | 'block' | 'quote' | 'bullet' | 'number' | 'strike'
export type Selection = { body: string; start: number; end: number }

export function formatDraft(
  draft: Selection,
  format: Format,
): (Selection & { phase: 'ready' }) | { phase: 'invalid' | 'too-long' } {
  const { body, start, end } = draft
  if (start < 0 || end < start || end > body.length) return { phase: 'invalid' }
  const before = body.slice(0, start)
  const selected = body.slice(start, end)
  const after = body.slice(end)
  const line = !before || before.endsWith('\n') ? '' : '\n'
  let left: string
  let right: string
  let content = selected
  if (format === 'bullet' || format === 'number') {
    const marker = (index: number) => (format === 'bullet' ? '- ' : String(index + 1) + '. ')
    left = line + marker(0)
    content = selected
      .split('\n')
      .map((text, i) => (i ? marker(i) + text : text))
      .join('\n')
    right = !after || after.startsWith('\n') ? '' : '\n'
  } else if (format === 'quote') {
    left = line + '> '
    content = selected.replaceAll('\n', '\n> ')
    right = !after || after.startsWith('\n') ? '' : '\n'
  } else if (format === 'block' || (format === 'code' && selected.includes('\n'))) {
    const fence = '`'.repeat(
      Math.max(3, ...Array.from(selected.matchAll(/`+/g), ([run]) => run.length + 1)),
    )
    left = line + fence + '\n'
    right = '\n' + fence + (!after || after.startsWith('\n') ? '' : '\n')
  } else {
    const token = {
      strike: '~~',
      bold: '**',
      italic: '_',
      code: selected.includes('`') ? '``' : '`',
    }[format]
    const unwrap = before.endsWith(token) && after.startsWith(token)
    if (unwrap)
      return {
        phase: 'ready',
        body: before.slice(0, -token.length) + content + after.slice(token.length),
        start: start - token.length,
        end: end - token.length,
      }
    left = right = token
  }
  const result = before + left + content + right + after
  if (result.length > 9000) return { phase: 'too-long' }
  return {
    phase: 'ready',
    body: result,
    start: start + left.length,
    end: start + left.length + content.length,
  }
}
