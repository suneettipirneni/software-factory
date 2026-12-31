export const choiceInstructions =
  'When a clarification has a few clear alternatives, ask just the question on one line ending in ?, followed by 2–4 short, distinct answers on separate lines starting with "- ". Use plain text, no tags or commentary. Example:\nWho should approve?\n- Staff only\n- Anyone\nFor open-ended questions, omit the list.'

// Only a standalone question followed by a complete list is interactive.
// Never turn an offer, a code block, or part of a longer report into a form.
export function parseQuestion(text: string) {
  if (text.length > 500) return
  const [question, ...lines] = text.trim().split(/\r?\n/)
  if (!/^[\p{L}\p{N}][^?<>[\]`]{2,158}\?$/u.test(question) || /^want me to /i.test(question)) return
  if (lines[0] === '') lines.shift()
  if (lines.length < 2 || lines.length > 4) return
  const choices: string[] = []
  const seen = new Set<string>()
  for (const line of lines) {
    if (!line.startsWith('- ')) return
    const label = line.slice(2).trim()
    if (!/^[\p{L}\p{N}\p{Sc}][^<>[\]`?\p{Cc}\p{Cf}]{0,63}$/u.test(label)) return
    const key = label.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    choices.push(label)
  }
  return { question, choices }
}
