import { excludedFiles, type RepairProof } from '../shared/repairChanges.ts'
import type { LocalState } from '../shared/contracts.ts'
import type { Goal } from '../shared/loops.ts'
import type { RepairContext } from '../shared/repairs.ts'
import { repairReview } from './repairChanges.ts'

type Task = LocalState['tasks'][number]

export function verifyRepairDecisions(
  recording: Task[],
  goals: Goal[],
  cwd: string,
  scope: string,
  guard: () => void,
) {
  // Validate the whole batch before starting any asynchronous reads. A
  // malformed second decision must not strand a rejected first promise.
  const checks: { repair: RepairContext; proof: RepairProof }[] = []
  for (const row of recording) {
    const goal = row.goal && goals.find((g) => g.id === row.goal && g.repo === row.repo)
    if (!goal || !goal.repair) {
      if (row.repairProof) throw Error('This delivery is not a repair.')
      continue
    }
    const { repairProof: proof } = row
    if (!proof || goal.repair.target !== scope || goal.status !== 'review')
      throw Error('Refresh the repair changes in the original checkout before approving.')
    checks.push({ repair: goal.repair, proof })
  }
  if (!checks.length) return
  return Promise.all(
    checks.map(async ({ repair, proof }) => {
      const current = await repairReview(cwd, repair, guard, proof.selected)
      if (current.revision !== proof.revision)
        throw Error(
          'The repair changed. Refresh the files and verify the new changes before approving.',
        )
      if (excludedFiles(current) > 0 && !proof.acknowledged)
        throw Error('Include the remaining files or acknowledge the exclusions before approving.')
    }),
  )
}
