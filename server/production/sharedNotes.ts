import { z } from 'zod'
import type { Ticket } from '../../shared/production/contracts.ts'

const name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u)
const request = z.union([
  z.strictObject({ document: z.literal('') }),
  z.strictObject({ document: name }),
  z.strictObject({
    document: name,
    revision: z.int().nonnegative(),
    message: z.string().trim().min(1).max(2000),
  }),
])

// Public, non-executable, issue-scoped working notes. Updating one document
// never locks another. Losing a race returns the winner to the writer.
export function issueDocuments(
  ticket: Ticket,
  author: string,
  sanitize: (text: string) => string | undefined,
  saved: (title: string) => void,
) {
  function apply(input: unknown) {
    const read = request.safeParse(input)
    if (!read.success)
      return {
        sent: false,
        error:
          'Use a short document name and its current revision. Keep the note under 2,000 characters.',
      }
    const action = read.data
    const notes = ticket.sharedNotes ?? []
    if (!action.document)
      return { documents: notes.map(({ name, revision, by }) => ({ name, revision, by })) }
    const name = action.document
    if (sanitize(name) !== name) return { sent: false, error: 'Choose a public document name.' }
    const current = notes.find((n) => n.name.toLowerCase() === name.toLowerCase())
    const latest = current ?? { name, revision: 0 }
    if (!('message' in action)) return { document: latest }
    if (action.revision !== latest.revision)
      return { sent: false, conflict: true, document: latest }
    const text = action.message.replaceAll('\r\n', '\n')
    if (!current && notes.length >= 16)
      return { sent: false, error: 'Update an existing note instead.' }
    if (
      text
        .split('\n')
        .some((line) => line.trim() && sanitize(line) !== line.trim().replace(/\s+/g, ' '))
    )
      return {
        sent: false,
        error:
          'Use short paragraphs of public text without credentials, paths, code or raw output.',
      }
    if (current?.text === text) return { sent: true, document: current }
    const document = { name: latest.name, revision: latest.revision + 1, by: author, text }
    const before = ticket.sharedNotes
    ticket.sharedNotes = current
      ? notes.map((n) => (n === current ? document : n))
      : [...notes, document]
    try {
      saved(document.name)
    } catch {
      ticket.sharedNotes = before
      return {
        sent: false,
        error: 'Could not save this revision. Read the note before trying again.',
      }
    }
    return { sent: true, document }
  }
  return apply
}
