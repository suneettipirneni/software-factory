import { referenceHeader } from '../../shared/reference.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import { visibleTo } from '../../shared/libraryScope.ts'
import type { Admission } from './admissions.ts'

// Only a new turn that introduces Knowledge needs a new proof. A follow-up
// inherits the original prompt and its receipts, even after a note is deleted.
function selection(input: Admission) {
  if (input.id) return { phase: 'follow-up' } as const
  const ids = input.session?.references ?? []
  const receipts = input.session?.referenceReceipts ?? []
  if (!ids.length && !receipts.length) return { phase: 'empty' } as const
  if (!input.origin || ids.length !== receipts.length || new Set(ids).size !== ids.length)
    throw Error('Missing or inconsistent Knowledge references. Refresh the preview and retry.')
  return { phase: 'verify', ids, receipts, repo: input.origin.repo } as const
}

export function assertReferenceSelection(input: Admission, readLibrary: () => RecordItem[]) {
  const request = selection(input)
  if (request.phase !== 'verify') return
  const { ids, receipts, repo } = request
  const selected = new Set(ids)
  const notes = new Map<string, RecordItem>()
  for (const record of readLibrary()) {
    if (!selected.has(record.id)) continue
    if (notes.has(record.id) || record.kind !== 'Knowledge' || !visibleTo(record, repo))
      throw Error(
        'A Knowledge reference is unavailable in this project. Refresh the preview and retry.',
      )
    notes.set(record.id, record)
  }

  let previousEnd = 0
  for (const [index, id] of ids.entries()) {
    const note = notes.get(id)
    const receipt = receipts[index]
    if (
      !id.trim() ||
      !note ||
      receipt.id !== id ||
      receipt.name !== note.name ||
      receipt.repo !== note.repo ||
      receipt.savedAt !== note.savedAt ||
      receipt.version !== (note.history?.length ?? 0) + 1
    )
      throw Error('A Knowledge reference changed or was removed. Refresh the preview and retry.')
    // Offsets count JS UTF-16 code units, exactly as in the original prompt.
    const { start, end } = receipt
    const header = referenceHeader(receipt.version, note.name)
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start - header.length < previousEnd ||
      !input.prompt.endsWith(header, start) ||
      end <= start ||
      end > input.prompt.length ||
      input.prompt.slice(start, end) !== note.body
    )
      throw Error(
        'The prompt no longer matches its Knowledge references. Refresh the preview and retry.',
      )
    previousEnd = end
  }
}
