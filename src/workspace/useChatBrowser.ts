import { useReducer, useLayoutEffect, useRef, useState } from 'react'
import { browserTransition, type Comment } from './chatBrowser'
import type { Preview } from '../../shared/browser'
import type { Task } from '../tasks/types'
import { openLocalPage } from './openLocalPage'

type Navigation =
  { phase: 'idle' } | { phase: 'opening'; url: string } | { phase: 'failed'; error: string }
export function useChatBrowser(task: Task | undefined, project: string | undefined) {
  const owner =
    task &&
    task.repo === project &&
    task.source === 'Codex' &&
    !task.side &&
    !task.goal &&
    task.job &&
    task.stage !== 'Done'
      ? JSON.stringify([project, task.id, task.job])
      : undefined
  const [state, dispatch] = useReducer(browserTransition, { phase: 'empty' })
  const [navigation, move] = useState<Navigation>({ phase: 'idle' })
  const active = useRef<string>(undefined)
  const generation = useRef(0)
  useLayoutEffect(() => {
    active.current = owner
    dispatch({ type: 'detach' })
    move({ phase: 'idle' })
    return () => {
      active.current = undefined
      generation.current++
    }
  }, [owner])
  if (!owner) return
  const attachment = state.phase !== 'empty' && state.owner === owner ? state.attachment : undefined
  const recovery =
    attachment && (state.phase === 'stale' || state.phase === 'placing') ? state.phase : undefined
  const placed =
    state.phase === 'placing' ? state.placed : recovery ? 0 : (attachment?.comments.length ?? 0)
  const eligible = !!task?.resumable && !task.following
  function attach(page: Preview, comment?: Comment) {
    if (owner && owner === active.current && eligible)
      dispatch({ type: 'attach', owner, page, comment })
  }
  // Merely displaying a link never opens it or grants control.
  async function open(url: string, share: boolean) {
    if (
      active.current !== owner ||
      navigation.phase === 'opening' ||
      (share && (!eligible || attachment))
    )
      return
    const token = ++generation.current
    move({ phase: 'opening', url })
    try {
      const result = await openLocalPage(url, () => token === generation.current)
      if (!result || token !== generation.current) return
      if (share) attach(result)
      move({ phase: 'idle' })
    } catch (e) {
      if (token === generation.current)
        move({
          phase: 'failed',
          error: e instanceof Error ? e.message : 'Could not open the local app.',
        })
    }
  }
  return {
    owner,
    attachment,
    recovery,
    placed,
    observe: (page: Preview | null) => {
      if (attachment) dispatch({ type: 'observe', owner, attachment, page })
    },
    replace: (page: Preview, comment?: Comment) => {
      if (attachment && eligible) dispatch({ type: 'replace', owner, attachment, page, comment })
    },
    eligible,
    attach,
    open,
    navigation,
    detach: () => dispatch({ type: 'detach' }),
    remove: (index: number) => dispatch({ type: 'remove', owner, index }),
  }
}
export type BrowserChat = NonNullable<ReturnType<typeof useChatBrowser>>
