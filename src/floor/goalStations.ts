import type { ProductionState } from '../../shared/production/contracts.ts'
import type { ReviewItem } from '../production/reviews.ts'
import type { Zone } from './floorView.ts'

export type GoalStation = Pick<ReviewItem, 'kind' | 'title' | 'action' | 'id'> & { stage: Zone }

// Project work shares the phase picker with sessions, but has no session ID
// or transcript. A batch has one operator decision regardless of queue size.
export function goalStations(data: ProductionState | undefined, decisions: ReviewItem[]) {
  const result: GoalStation[] = decisions.map((d) => ({ ...d, stage: 'Review' }))
  if (!data) return result
  for (const t of data.tickets) {
    if (t.phase !== 'building' && t.phase !== 'researching') continue
    result.push({
      kind: 'ticket',
      id: t.id,
      title: t.title,
      action: t.phase === 'building' ? 'Building' : 'Researching',
      stage: t.phase === 'building' ? 'Building' : 'Planning',
    })
  }
  for (const trial of data.trials) {
    if (trial.phase === 'running')
      result.push({
        kind: 'trial',
        id: trial.id,
        title: trial.reason,
        action: 'Skill trial',
        stage: 'Testing',
      })
  }
  return result
}
