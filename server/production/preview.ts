import type { Ticket } from '../../shared/production/contracts.ts'
import { landingGit } from './landerGit.ts'

const maxBytes = 512 * 1024

// Read the approved snapshot, never the mutable checkout. Inspect the Git
// mode and size before loading any content, including for a symlink blob.
export function preview(cwd: string, ticket: Ticket) {
  const commit = previewCommit(cwd, ticket)
  if (commit && !ticket.localApiRequired) return previewDocument(cwd, commit)
}
export function previewCommit(cwd: string, ticket: Ticket): string | undefined {
  const commit =
    ticket.phase === 'queued'
      ? ticket.approval?.commit
      : ticket.phase === 'landed'
        ? ticket.handover?.commit
        : undefined
  if (!commit || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return
  try {
    const parent = landingGit(cwd, ['show', '--no-patch', '--format=%H %P', commit])
      .toString()
      .trim()
    if (parent !== commit + ' ' + ticket.base) return
    return commit
  } catch {
    return
  }
}

// Inspect the immutable Git blob in a staged trial or a prepared approval.
// Never follow a working tree symlink or load a second, mutable resource.
export function previewDocument(
  cwd: string,
  commit: string,
  file: 'index.html' | 'public/index.html' | 'server.mjs' = 'index.html',
) {
  try {
    const listing = landingGit(cwd, ['ls-tree', '--full-tree', '-l', commit, '--', file]).toString()
    const entry = /^100(?:644|755) blob ([a-f0-9]+) +([0-9]+)\t([^\n]+)\n$/.exec(listing)
    if (!entry || entry[3] !== file || Number(entry[2]) > maxBytes) return
    const bytes = landingGit(cwd, ['cat-file', 'blob', entry[1]])
    if (bytes.length !== Number(entry[2]) || bytes.includes(0)) return
    const html = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return html.trim() ? html : undefined
  } catch {
    // A missing object or invalid UTF-8 must not block the approval flow.
    return
  }
}
