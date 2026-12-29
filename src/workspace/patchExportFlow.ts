import {
  combinedBlock,
  maxExportFiles,
  type PatchSelection,
  type TreeFile,
} from '../../shared/tree.ts'

type Selection = { phase: 'blocked'; reason: string } | { phase: 'ready'; request: PatchSelection }
export function selection(
  files: TreeFile[],
  reviews: Record<string, string>,
  all = files,
): Selection {
  if (!files.length) return { phase: 'blocked', reason: 'Select a file to export.' }
  const scope = files.every((f) => f.scope === files[0].scope) ? files[0].scope : 'combined'
  if (scope === 'combined') {
    const reason = combinedBlock(files, all)
    if (reason) return { phase: 'blocked', reason }
  }
  if (files.length > maxExportFiles)
    return { phase: 'blocked', reason: 'Select up to ' + maxExportFiles + ' files.' }
  if (files.some((f) => f.status === 'Conflict'))
    return { phase: 'blocked', reason: 'Deselect unresolved conflicts.' }
  if (files.some((f) => f.status === 'Type changed'))
    return { phase: 'blocked', reason: 'Deselect changes to file types before exporting.' }
  const missing = files.filter((f) => !reviews[f.id])
  if (missing.length)
    return {
      phase: 'blocked',
      reason: 'Review each selected text patch first. ' + missing.length + ' remaining.',
    }
  return {
    phase: 'ready',
    request: {
      action: 'export',
      scope,
      files: files.map((f) => ({ id: f.id, revision: reviews[f.id] })),
    },
  }
}
export type ExportState =
  { phase: 'idle' | 'confirm' | 'verifying' } | { phase: 'failed'; message: string }
type Action =
  { type: 'open' | 'verify' | 'cancel' | 'downloaded' } | { type: 'failed'; message: string }
export function transition(state: ExportState, event: Action): ExportState {
  switch (event.type) {
    case 'open':
      return state.phase === 'idle' ? { phase: 'confirm' } : state
    case 'verify':
      return state.phase === 'confirm' || state.phase === 'failed' ? { phase: 'verifying' } : state
    case 'cancel':
      return { phase: 'idle' }
    case 'downloaded':
      return state.phase === 'verifying' ? { phase: 'idle' } : state
    case 'failed':
      return state.phase === 'verifying' ? { phase: 'failed', message: event.message } : state
  }
}
