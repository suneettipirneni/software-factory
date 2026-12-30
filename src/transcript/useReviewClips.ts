import { useEffect, useRef, useState } from 'react'
import { artifact, type Artifact } from '../../shared/artifacts'
import { request } from '../workspace/storage'
import type { ReviewTarget } from '../workspace/recordingReview'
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

// The Browser and an already open inspector may share a window. Operator
// clips are append-only for the lifetime of a Reviewer job.
const listeners = new Set<(target: ReviewTarget, files: Artifact[]) => void>()

export async function reviewFiles(target: ReviewTarget, signal: AbortSignal, file?: File) {
  if (
    file &&
    (!file.size || file.size > 16 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.webm'))
  )
    throw Error('Choose a WebM recording up to 16 MiB.')
  const base64 = file ? await encode(file) : undefined
  signal.throwIfAborted()
  const result = await request('review-clips', { ...target, base64 }, signal)
  signal.throwIfAborted()
  const files = artifact.array().max(8).parse(result)
  if (
    files.some((item) => item.job !== target.job) ||
    new Set(files.map((f) => f.id)).size !== files.length ||
    (file && !files.some((item) => item.bytes === file.size))
  )
    throw Error('Could not confirm the recording for this review.')
  if (file) for (const listener of listeners) listener(target, files)
  return files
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
      const files = await reviewFiles({ goal, job, repo, source }, ctrl.signal, file)
      if (!ctrl.signal.aborted)
        set((prev) => ({
          phase: 'ready',
          files: prev.files.length > files.length ? prev.files : files,
        }))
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
    function attached(target: ReviewTarget, files: Artifact[]) {
      if (
        target.job !== job ||
        target.source !== source ||
        target.repo !== repo ||
        target.goal !== goal
      )
        return
      set((prev) =>
        prev.files.length > files.length
          ? prev
          : { phase: prev.phase === 'attaching' ? 'attaching' : 'ready', files },
      )
    }
    if (enabled) {
      listeners.add(attached)
      void load()
    }
    return () => {
      listeners.delete(attached)
      active.current?.abort()
      active.current = null
    }
  }, [enabled, goal, job, source, repo])
  return { ...state, load }
}
