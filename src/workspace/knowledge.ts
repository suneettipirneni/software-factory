import type { RecordItem } from '../../shared/contracts.ts'

export type Revision = NonNullable<RecordItem['history']>[number]

/** Keep the current version in the original name/body fields for existing projects. */
function snapshot({ name, body, savedAt, restoredFrom }: RecordItem): Revision {
  return { name, body, savedAt, restoredFrom }
}

export function revisions(record: RecordItem): Revision[] {
  return [...(record.history ?? []), snapshot(record)]
}

export function saveReference(
  current: RecordItem | undefined,
  draft: RecordItem,
  now: number,
): RecordItem {
  if (draft.kind !== 'Knowledge') throw Error('Only references support revisions.')
  if (!current || current.id !== draft.id) {
    // A duplicate starts with its own timeline, even if the form copied every field.
    return { ...draft, history: [], savedAt: now, restoredFrom: undefined }
  }
  if (current.name === draft.name && current.body === draft.body) return current
  return {
    ...current,
    name: draft.name,
    body: draft.body,
    history: revisions(current),
    savedAt: now,
    restoredFrom: undefined,
  }
}

export function restoreReference(current: RecordItem, version: number, now: number): RecordItem {
  const selected = current.history?.[version - 1]
  if (current.kind !== 'Knowledge' || !selected) throw Error('Choose an earlier version.')
  return {
    ...current,
    name: selected.name,
    body: selected.body,
    history: revisions(current),
    savedAt: now,
    restoredFrom: version,
  }
}

export function duplicateName(data: RecordItem[], draft: RecordItem) {
  const name = draft.name.trim().toLowerCase()
  return data.some(
    (item) =>
      item.kind === draft.kind &&
      item.id !== draft.id &&
      (!item.repo || !draft.repo || item.repo === draft.repo) &&
      item.name.trim().toLowerCase() === name,
  )
}
