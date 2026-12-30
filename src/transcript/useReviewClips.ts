import { useEffect, useRef, useState } from 'react'
import { artifact, type Artifact } from '../../shared/artifacts'
import { request } from '../workspace/storage'
import type { Task } from '../tasks/types'

type State = {
  phase: 'loading' | 'ready' | 'attaching' | 'failed'
  files: Artifact[]
  error?: string
}
function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Cannot read recording.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

// Mounted by the review desk keyed to a single session. An upload may have
// committed even after a lost response. Refresh or reselect the same bytes.
export function useReviewClips(task: Task, enabled: boolean) {
  const { goal, job, id: source, repo } = task
  const active = useRef<AbortController | null>(null)
  const [state, set] = useState<State>({ phase: 'loading', files: [] })
  async function load(file?: File) {
    if (!enabled || !goal || !job || active.current) return
    const ctrl = new AbortController()
    active.current = ctrl
    set((prev) => ({ phase: file ? 'attaching' : 'loading', files: prev.files }))
    try {
      if (
        file &&
        (!file.size || file.size > 16 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.webm'))
      )
        throw Error('Choose a WebM recording up to 16 MiB.')
      const base64 = file ? await encode(file) : undefined
      if (ctrl.signal.aborted) return
      const result = await request('review-clips', { goal, job, repo, source, base64 }, ctrl.signal)
      const files = artifact.array().max(8).parse(result)
      if (files.some((item) => item.job !== job))
        throw Error('Recording belongs to another session.')
      if (!ctrl.signal.aborted) set({ phase: 'ready', files })
    } catch (err) {
      if (!ctrl.signal.aborted)
        set((prev) => ({
          phase: 'failed',
          files: prev.files,
          error: err instanceof Error ? err.message : 'Recordings unavailable.',
        }))
    } finally {
      if (active.current === ctrl) active.current = null
    }
  }
  useEffect(() => {
    if (enabled) void load()
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [enabled, goal, job, source, repo])
  return { ...state, load }
}
