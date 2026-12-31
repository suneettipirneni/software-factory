// Match a whole leading name, including multi-word profiles. Mentions in
// the body may name assignees and must not silently change the speaker.
export function boardAddress(text: string, names: string[]) {
  const message = text.trim()
  if (!message.startsWith('@')) return { message }
  const prefix = message.slice(1)
  const name = names
    .filter((name) => name && prefix.startsWith(name) && /^[\s,:]/.test(prefix.slice(name.length)))
    .sort((a, b) => b.length - a.length)[0]
  if (!name) return { message }
  return { name, message: prefix.slice(name.length).replace(/^[\s,:]+/, '') }
}

// A request to implement ISS-4 belongs in the normal proposal flow. A request
// about the board goes to the manager. Use the same classification before
// routing a message and before accepting any actions returned for it.
export function boardIntent(text: string, names?: string[]): 'read' | 'change' | undefined {
  const message = names
    ? boardAddress(text, names).message
    : text
        .trim()
        .replace(/^@[\w.-]+[, :]+/, '')
        .trim()
  if (
    !message ||
    message.length > 3000 ||
    /\b(?:merge|deploy|publish|push|commit|github|jira|linear)\b/i.test(message)
  )
    return
  const board =
    /\b(?:kanban|backlog|sprints?|epics?|(?:ISS|EP|SP)-\d+|(?:our|the|project) board|issue tracker)\b/i.test(
      message,
    )
  const polite = message.replace(
    /^(?:(?:could|can|would|will) (?:you|we) |please[ ,]+|let['’]s |also )+/i,
    '',
  )
  if (
    (board ||
      /\b(?:tickets|issues|tasks|stories|sub-?issues|milestones|issue labels)\b/i.test(message)) &&
    /^(?:what|who|which|where|when|why|show|list|summarize|how|is|are|tell|give me (?:a |an )?(?:list|status|summary|update))\b/i.test(
      polite,
    )
  )
    return 'read'
  if (/\b(?:do not|don['’]t|never|without|avoid)\b/i.test(message)) return
  if (
    board &&
    /^(?:bulk (?:edit|update|assign|close|move)|reopen|resolve|label|unlabel|tag|untag|unlink|(?:clear|remove) (?:the )?(?:labels?|tags?|milestone|due date|parent|blockers?|dependencies|dependency)|create|open|make|add|move|put|file|log|track|mark|assign|reassign|unassign|prioritize|set|estimate|plan|schedule|start (?:sprint|SP-\d+|(?:the|our) sprint)|close|finish|complete|end|rename|block|unblock|update|edit|comment|link|triage|organize|sort|give|pull|bring)\b/i.test(
      polite,
    )
  )
    return 'change'
  if (
    /^(?:reopen|close|label|tag|resolve|bulk (?:update|edit)) (?:the |all )?(?:issues?|tickets?|sub-?issues?)\b/i.test(
      polite,
    )
  )
    return 'change'
  if (
    /^(?:create|open|file|log|track|add|make|prioritize|assign)\s+(?:(?:a|an|new|the|urgent|high.priority|low.priority|this|as|bug|feature|user|for)\s+){0,5}(?:tickets?|issues?|tasks?|stor(?:y|ies)|bugs?)\b/i.test(
      polite,
    )
  )
    return 'change'
}

export function requestedIssues(history: { author: string; body: string }[]) {
  return [
    ...new Set(
      history
        .filter((p) => p.author === 'You')
        .flatMap((p) => p.body.toUpperCase().match(/\bISS-\d+\b/g) ?? []),
    ),
  ]
}
