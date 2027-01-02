import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react'
import { request } from './storage'
import { resolveModel, type ModelChoice } from '../../shared/models'

const unavailable = 'Model unavailable'
type Catalog = { models: ModelChoice[]; status: string; reload: () => void }
const offline: Catalog = {
  models: [],
  status: 'Offline · Enter a Codex model ID or leave blank.',
  reload: () => {},
}
export const loading = 'Loading Codex models…'
export const ModelCatalog = createContext(offline)
export function useInheritedModel() {
  const { models, status } = useContext(ModelCatalog)
  return status === loading ? 'Loading model…' : (resolveModel(models)?.id ?? unavailable)
}
// Share one discovery request across all profile rows. Never write the resolved
// model into an assignment: inherited settings must follow account changes.
export function useModelCatalog(scope: string | undefined) {
  const [result, set] = useState<{ scope: string; models: ModelChoice[]; status: string }>()
  const [attempt, retry] = useState(0)
  const reload = useCallback(() => {
    set(undefined)
    retry((n) => n + 1)
  }, [])
  useEffect(() => {
    if (!scope) return
    const current = scope
    const controller = new AbortController()
    const signal = controller.signal
    let busy = false
    async function refresh() {
      if (busy || document.hidden) return
      busy = true
      try {
        const models = await request<ModelChoice[]>('models', {}, signal)
        if (!signal.aborted)
          set((old) =>
            old?.scope === current &&
            old.models.length &&
            JSON.stringify(old.models) === JSON.stringify(models)
              ? old
              : {
                  scope: current,
                  models,
                  status: models.length ? '' : 'No models reported by the CLI.',
                },
          )
      } catch {
        if (!signal.aborted)
          set({
            scope: current,
            models: [],
            status: 'Models unavailable. Enter an ID or leave blank to inherit.',
          })
      } finally {
        busy = false
      }
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, 60000)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [scope, attempt])
  return useMemo(
    () =>
      !scope
        ? offline
        : result?.scope === scope
          ? { ...result, reload }
          : { models: [], status: loading, reload },
    [scope, result, reload],
  )
}
