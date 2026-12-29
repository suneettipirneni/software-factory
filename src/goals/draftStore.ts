import { goalDraft, type DraftRequest } from '../../shared/goalDrafts'
import { request, flushWrites } from '../workspace/storage'

export async function goalDrafts(action: DraftRequest) {
  if (action.action === 'save') await flushWrites()
  return goalDraft.array().parse(await request('goal-drafts', action))
}
