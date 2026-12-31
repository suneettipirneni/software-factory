import { useEffect, useState } from 'react'
import type { Ticket } from '../../shared/production/contracts'
import { request } from '../workspace/storage'

type Step = { desk?: 1 | 2; index: number; label: string; at: number }
type Frame = {
  desk?: 1 | 2
  step: number
  steps: Step[]
  candidate: 0 | 1
  live: boolean
  image: string
  width: number
  height: number
  actions: string[]
}

type Feed =
  | { phase: 'loading'; frame?: Frame }
  | { phase: 'live' | 'last' | 'playback'; frame: Frame }
  | { phase: 'unavailable'; frame?: Frame; message: string }

// A null step follows the latest frame. Selecting any recorded step suspends
// polling until the operator returns to the latest frame or closes the dialog.
export function useQaFeed(
  project: string,
  id: string,
  session: NonNullable<Ticket['qaBrowser']>,
  { enabled = true, interval = 1000 } = {},
) {
  const { run, candidate, live } = session
  const [step, select] = useState<number | null>(null)
  const [attempt, retry] = useState(0)
  const [view, setView] = useState<Feed>({ phase: 'loading' })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const frame = await request<Frame>(
          'production/browser',
          { project, id, run, ...(step === null ? {} : { step }) },
          controller.signal,
        )
        if (controller.signal.aborted) return
        if (
          !frame.image ||
          frame.candidate !== candidate ||
          (step !== null && frame.step !== step) ||
          !frame.steps.some((s) => s.index === frame.step)
        )
          throw Error('No matching frame is available.')
        const phase = step !== null ? 'playback' : live && frame.live ? 'live' : 'last'
        setView({ phase, frame })
        if (phase === 'live') timer = setTimeout(read, interval)
      } catch (error) {
        if (controller.signal.aborted) return
        setView((previous) => ({
          phase: 'unavailable',
          frame: previous.frame,
          message: error instanceof Error ? error.message : 'The QA browser could not be reached.',
        }))
      }
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [project, id, run, candidate, live, step, attempt, enabled, interval])
  const { frame } = view
  const steps = frame?.steps ?? []
  const index = steps.findIndex((row) => row.index === (step ?? frame?.step))
  function visit(target: number | null) {
    if (target !== null && !steps.some((row) => row.index === target)) return
    if (target === step && view.phase !== 'unavailable') return
    setView({ phase: 'loading', frame })
    if (target === step) retry((n) => n + 1)
    else select(target)
  }
  return { view, frame, steps, index, visit, step, live: live && !!frame?.live }
}

export function describeStep({ label, index, at }: Step, start: number) {
  const seconds = Math.max(0, Math.floor((at - start) / 1000))
  const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  if (index === 0) return { title: 'Open app', kind: 'open', time }
  const pointer = /^(click|doubleClick|hover) \((\d+), (\d+)\)(?: (.+))?$/.exec(label)
  const names: Record<string, string> = {
    click: 'Click',
    doubleClick: 'Double-click',
    hover: 'Hover',
    type: 'Type text',
    read: 'Inspect page',
    diagnostics: 'Check diagnostics',
  }
  if (label.startsWith('press HoldEnter'))
    return {
      title: 'Hold Enter',
      kind: 'hold',
      detail: label.slice('press HoldEnter'.length).trim(),
      time,
    }
  const [kind, ...detail] = label.split(' ')
  const title = names[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1)
  const point = pointer ? { x: Number(pointer[2]), y: Number(pointer[3]) } : undefined
  return {
    title: pointer?.[4] ? title + ' ' + pointer[4] : title,
    detail: point ? (pointer?.[4] ? '' : point.x + ', ' + point.y) : detail.join(' '),
    kind,
    point,
    time,
  }
}
