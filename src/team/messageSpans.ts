// Keep backticks in the editable text so selection and copy use journal offsets.
// An unfinished fence is still code while the author types.
export function codeSpans(body: string) {
  const spans = []
  let opening: RegExpExecArray | undefined
  for (const run of body.matchAll(/`+|^ {0,3}~{3,}/gm)) {
    if (!opening) opening = run
    else if (opening[0].trim() === run[0].trim()) {
      spans.push({ start: opening.index, end: run.index + run[0].length, kind: 'code' })
      opening = undefined
    }
  }
  if (opening) {
    const newline = body.indexOf('\n', opening.index)
    const end = opening[0].length < 3 && newline >= 0 ? newline : body.length
    spans.push({ start: opening.index, end, kind: 'code' })
  }
  return spans
}

// Keep the editor and sent messages from treating Markdown link labels and
// destinations as bare codes, even if a label happens to be a local issue.
export function linkSpans(body: string) {
  return Array.from(
    body.matchAll(
      /!?\[[^\]\n]*\](?:\((?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])|<a\s[^>]*>.*?<\/a>|<[^<>\n]+>/gi,
    ),
    (match) => ({ start: match.index, end: match.index + match[0].length }),
  )
}
