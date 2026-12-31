// Both Electron navigation and the renderer consume this one-shot address.
// Workspace access still requires server validation of the pinned checkout.
export type DiscussionLanding = { root: string; id: string }
export type Landing = string | DiscussionLanding | { tree: 'staged' } | { team: true }

const key = /^[0-9a-f]{24}$/
const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function workspaceAddress(fields: URLSearchParams) {
  if (!key.test(fields.get('root') ?? '')) return
  for (const name of fields.keys()) {
    if (
      !['root', 'workspace', 'repair', 'discussion', 'fix', 'tree', 'team'].includes(name) ||
      fields.getAll(name).length !== 1
    )
      return
  }
  const workspace = fields.get('workspace')
  if (workspace !== null && !key.test(workspace)) return
  const repair = fields.get('repair')
  const root = fields.get('discussion')
  const fix = fields.get('fix')
  if (fields.has('team')) {
    if (
      fields.get('team') !== '1' ||
      fields.has('tree') ||
      repair !== null ||
      root !== null ||
      fix !== null
    )
      return
    return { phase: 'team' as const }
  }
  if (fields.has('tree')) {
    if (
      fields.get('tree') !== 'staged' ||
      !workspace ||
      repair !== null ||
      root !== null ||
      fix !== null
    )
      return
    return { phase: 'tree' as const }
  }
  if (repair !== null) {
    if (!workspace || !id.test(repair) || root !== null || fix !== null) return
    return { phase: 'repair' as const, repair }
  }
  if (root !== null || fix !== null) {
    if (!root || !/^branch-[a-f0-9]{32}$/.test(root) || !fix || !id.test(fix)) return
    return { phase: 'discussion' as const, discussion: { root, id: fix } }
  }
  return { phase: 'workspace' as const }
}
