import { codexStream } from '../transcript/stream.ts'
import type { Task, Entry } from './types.ts'
import { readJournal, type SessionCompletion } from './eventReader.ts'

// A follow-up replaces the job on the same task. Retire the old observer even
// if its last frame or the AI SDK's asynchronous final flush is still pending.
const observers = new Map<number, () => void>()
export function followJournal(
  task: Task,
  update: (id: number, patch: Partial<Task>, completion?: SessionCompletion) => void,
  open: Parameters<typeof readJournal>[0],
) {
  observers.get(task.id)?.()
  // Reloading during an outage can restore the previous observer's temporary notice.
  const prefix = task.entries.slice(0, task.base).filter((entry) => !entry.reconnecting)
  let latest = task.entries.filter((entry) => !entry.reconnecting)
  let stage = task.stage
  let lastEvent = task.lastEvent
  let notice = ''
  let frame: number | undefined
  let phase: 'watching' | 'draining' | 'closed' = 'watching'
  function render() {
    if (phase !== 'watching' || frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      if (phase !== 'watching') return
      const entries: Entry[] = notice
        ? [...latest, { kind: 'status', reconnecting: true, text: notice }]
        : latest
      update(task.id, { stage, entries, lastEvent })
    })
  }
  const stream = codexStream((entries, next) => {
    latest = [...prefix, ...entries]
    // The AI SDK may drain the journal's last item before the end envelope arrives.
    if (next !== 'Review') stage = next
    render()
  })
  const cancel = readJournal(open, {
    write(line, plan, timestamp, steerable, started) {
      if (started)
        update(task.id, {
          startedJob: task.job,
          steerableJob: steerable ? task.job : undefined,
          lastEvent: timestamp,
        })
      stream.write(line)
      if (timestamp !== undefined) lastEvent = timestamp
      if (plan) update(task.id, { plan })
      if (notice) {
        notice = ''
        render()
      }
    },
    status(message) {
      notice = message
      render()
    },
    async finish(end, completion) {
      phase = 'draining'
      let outcome = end.outcome
      try {
        await stream.close()
      } catch {
        outcome = 'interrupted'
        latest = [
          ...latest,
          {
            kind: 'status',
            text: 'Unable to render the full journal. Check the recorded run before continuing.',
          },
        ]
      }
      if (observers.get(task.id) !== dispose) return
      dispose()
      const entries = latest.map((e) =>
        e.streaming
          ? { ...e, streaming: false }
          : e.toolState === 'input-available'
            ? {
                ...e,
                toolState: 'output-error' as const,
                detail: e.detail || 'No final output received.',
              }
            : e,
      )
      update(
        task.id,
        {
          stage: outcome === 'paused' ? stage : task.side ? 'Done' : 'Review',
          pauseReason: outcome === 'paused' ? end.pauseReason : undefined,
          entries,
          lastEvent,
          outcome,
          startedJob: undefined,
          steerableJob: undefined,
          following: false,
          resumable: end.resumable,
        },
        completion,
      )
    },
  })
  function dispose() {
    if (phase === 'closed') return
    if (observers.get(task.id) === dispose) observers.delete(task.id)
    if (phase === 'watching') void stream.close().catch(() => {})
    phase = 'closed'
    cancel()
    if (frame !== undefined) cancelAnimationFrame(frame)
  }
  observers.set(task.id, dispose)
  return dispose
}
