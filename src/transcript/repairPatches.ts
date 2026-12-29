import type { Entry } from '../tasks/types'
import type { RepairChanges, RepairReview } from '../../shared/repairChanges'

// Codex can return absolute paths. Only strip the exact checkout prefix in
// the review projection, leaving the journal and outside paths untouched.
export function repairPatches(
  entries: Entry[],
  directory: string,
  head: string,
  current?: RepairChanges & Partial<Pick<RepairReview, 'additions'>>,
) {
  const separator = directory.includes('\\') ? '\\' : '/'
  const prefix = directory.endsWith(separator) ? directory : directory + separator
  const recorded = entries.map((e) => {
    if (e.kind !== 'diff' || !e.text.startsWith(prefix)) return e
    const path = e.text.slice(prefix.length).split(separator)
    if (path.some((p) => !p || p === '.' || p === '..')) return e
    return { ...e, text: path.join('/') }
  })
  for (const file of current?.files ?? []) {
    recorded.push({
      kind: 'diff',
      text: file.path,
      detail: file.patch,
      origin: 'Current checkout · tracked changes since ' + head.slice(0, 10),
    })
  }
  for (const file of current?.additions ?? []) {
    recorded.push({
      kind: 'diff',
      text: file.path,
      detail: file.patch,
      origin: 'Current checkout · new file included for review',
    })
  }
  return recorded
}
