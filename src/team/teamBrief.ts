// Opens a local preview only. Live staffing, quoted text and an assignment
// to build a team-related product still go through their existing routes.
export function teamBrief(text: string) {
  const message = text
    .trim()
    .replace(
      /^(?:hey (?:team|folks)[,!]?\s+)?(?:(?:can|could|would) (?:you|we) |please,? |let['’]s )*/i,
      '',
    )
  const ask =
    /^(?:put together|assemble|generate|auto[- ]?generate|suggest|recommend|staff|form|pick|build|create) (?:(?:me|us) )?(?:a |the |our |my )?(?:project |development |engineering )?(?:team|crew)(?:[.!?]?$|(?:\s+(?:for|to build|to work on|that can build)\s+|:\s*)([\s\S]+)$)/i.exec(
      message,
    )
  if (!ask) return
  return (ask[1] ?? '').trim().replace(/[?!.]$/, '')
}
