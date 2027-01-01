import { toast } from 'sonner'
import type { DraftRequest } from '../../shared/goalDrafts'
import { connected, flushWrites, headers, request, workspaceId } from '../workspace/storage'
import { draftClient } from './draftClient'

// The root pin becomes available during hydration. Switching checkout reloads the page.
let client: ReturnType<typeof draftClient> | undefined
function drafts() {
  return (client ??= draftClient(
    connected ? headers['X-Factory-Root'] : 'offline',
    workspaceId,
    (action) => request('goal-drafts', action),
    (id) => toast.dismiss(id),
  ))
}

export function watchDrafts(refresh: () => void) {
  return drafts().watchDrafts(refresh)
}

export function consumeDraft(id: string) {
  drafts().consumeDraft(id)
}

export async function goalDrafts(action: DraftRequest) {
  if (action.action === 'save') await flushWrites()
  return drafts().goalDrafts(action)
}
