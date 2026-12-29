import { useEffect, useMemo, useState } from 'react'
import type { Entry } from '../tasks/types'
import { identifyPatches, patchIndex, type Patch } from './patchIndex'

type Result = { source: Patch[] } & ({ phase: 'ready'; patches: Patch[] } | { phase: 'error' })

// The active delivery may gain new revisions during a reconnect. Never put
// results for the previous set of entries on the new patch reader.
export function usePatches(entries: Entry[], enabled: boolean) {
  const next = useMemo(() => patchIndex(entries), [entries])
  const [source, remember] = useState(next)
  if (
    next !== source &&
    (next.length !== source.length ||
      next.some(({ entry }, i) => {
        const old = source[i].entry
        return old.text !== entry.text || old.origin !== entry.origin || old.detail !== entry.detail
      }))
  )
    remember(next)
  const [result, update] = useState<Result>()
  useEffect(() => {
    if (!enabled || !source.length) return
    const controller = new AbortController()
    identifyPatches(source, controller.signal).then(
      (patches) => {
        if (!controller.signal.aborted) update({ source, phase: 'ready', patches })
      },
      () => {
        if (!controller.signal.aborted) update({ source, phase: 'error' })
      },
    )
    return () => controller.abort()
  }, [enabled, source])
  if (enabled && result?.source === source) {
    if (result.phase === 'ready') return result
    return { phase: 'error' as const, patches: source }
  }
  return {
    phase: enabled && source.length ? ('loading' as const) : ('preview' as const),
    patches: source,
  }
}
