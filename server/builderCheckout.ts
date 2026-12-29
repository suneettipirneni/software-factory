import type { BuilderCheckout } from '../shared/builderCheckout.ts'
import type { Goal } from '../shared/loops.ts'
import { goalPhase } from '../shared/loops.ts'
import { revisionOf } from './revisions.ts'
import { checkoutStatus } from './workingTree.ts'

export function waitingBuilder(goals: Goal[], proposal: unknown, project: string) {
  const goal = goals.find(
    (g) => g.proposal?.id === proposal && g.repo === project && goalPhase(g) === 'approval',
  )
  if (!goal?.proposal) throw Error('This handoff changed. Review the latest proposal.')
  return goal
}

export async function builderCheckout(
  directory: string,
  proposal: string,
): Promise<BuilderCheckout> {
  const { tree, revision } = await checkoutStatus(directory)
  const result: BuilderCheckout = {
    proposal,
    directory,
    revision: revisionOf([directory, proposal, revision]),
  }
  if (tree.repository) {
    result.git = {
      branch: tree.branch,
      head: tree.head,
      commit: tree.commit,
      omitted: tree.omitted,
      staged: tree.files.filter((f) => f.scope === 'staged').length,
      unstaged: tree.files.filter((f) => f.scope === 'unstaged').length,
      untracked: tree.files.filter((f) => f.scope === 'untracked').length,
      conflicts: tree.files.filter((f) => f.status === 'Conflict').length,
    }
  }
  return result
}
