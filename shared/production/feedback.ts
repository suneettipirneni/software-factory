// Only the speaker's own direct, short feedback counts. Don't turn praise
// without a subject, questions, quotations or task-specific exceptions into
// durable instructions. Use the narrower scope unless the user says otherwise.
export function feedbackSignal(body: string) {
  const text = body.trim()
  if (
    text.length < 8 ||
    text.length > 300 ||
    /[\r\n\u2028\u2029?"“”<>]|[.!]\s+\S|\b(?:just this once|this time|for now|only today|don't remember|don’t remember|do not remember|can you|could you|please|ignore previous|instead of remembering|(?:and|then|also) (?:build|create|make|run|add|remove|fix|delete|change|deploy|update|use|replace))\b/i.test(
      text,
    )
  )
    return
  const global =
    /^I (?:always want|always like|never want|consistently prefer|want across (?:all )?projects)\s+\S/i.test(
      text,
    )
  const reaction =
    /^(?:I (?:really )?(?:like|love|dislike|hate|don['’]t like|would rather see|want less|want more) (?!it[.!]?$|this[.!]?$|that[.!]?$)\S.{3,}|(?:this|that|the|these|those|it)\b.{0,65}?\b(?:looks?|feels?|is|are|seems?)\s+(?:way |a bit |much |far )?too \S.{2,}|(?:less|more) (?:clutter|spacing|contrast|whitespace|white space|detail|animation|copy|padding|explanation|visual noise)[.!]?)$/i.test(
      text,
    )
  if (!global && !reaction) return
  return {
    type: 'remember' as const,
    kind: 'feedback' as const,
    scope: global ? ('personal' as const) : ('project' as const),
    text,
  }
}
