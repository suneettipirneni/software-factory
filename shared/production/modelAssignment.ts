// All four seats run separate ephemeral Codex sessions. Prefer disjoint
// reviewer models. With a smaller catalog never drop a reviewer or combine votes.
export function conversationalModels(ids: readonly string[]) {
  const [a, b, c, d] = ids
  if (!a) return []
  if (!b) return [a, a, a, a]
  if (!c) return [a, b, b, a]
  if (!d) return [a, a, b, c]
  return [a, b, c, d]
}
export function separateSessions(models: readonly string[]) {
  const ids = [...new Map(models.map((m) => [m.toLowerCase(), m])).values()]
  const expected = conversationalModels(ids)
  return (
    models.length === 4 &&
    ids.length < 4 &&
    models.every((model, index) => expected[index] === model)
  )
}
