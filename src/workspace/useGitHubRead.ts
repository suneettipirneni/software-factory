import { useReducer, useLayoutEffect, useEffectEvent } from 'react'
import { readTransition, type Query } from './githubWorkflow'
import { request } from './storage'

export function useGitHubRead<T>(onLoaded?: (data: T, query: Query) => void, initial?: Query) {
  const [state, send] = useReducer(
    readTransition<T>,
    initial ? { phase: 'loading', query: initial, version: 1 } : { phase: 'idle', version: 0 },
  )
  const notify = useEffectEvent((data: T, query: Query) => onLoaded?.(data, query))
  useLayoutEffect(() => {
    if (state.phase !== 'loading') return
    let active = true
    const { query, version } = state
    void request<T>('github', query)
      .then((data) => {
        if (!active) return
        notify(data, query)
        send({ type: 'received', version, data })
      })
      .catch((error) => {
        if (active)
          send({
            type: 'failed',
            version,
            error: error instanceof Error ? error.message : 'Unable to load GitHub data.',
          })
      })
    return () => {
      active = false
    }
  }, [state])
  return {
    state,
    send,
    busy: state.phase === 'loading',
    data: state.phase === 'idle' ? undefined : state.data,
    error: state.phase === 'failed' ? state.error : undefined,
  }
}
