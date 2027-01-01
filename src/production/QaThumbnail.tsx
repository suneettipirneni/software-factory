import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Monitor } from 'lucide-react'
import type { Ticket } from '../../shared/production/contracts'
import { describeStep, useQaFeed } from './qaFeed'

type Props = {
  project: string
  id: string
  session: NonNullable<Ticket['qaBrowser']>
  open: boolean
  stale: boolean
}

// Only the visible chat row should follow QA. The dialog has its own
// playback cursor, and takes over while it is open.
export function QaThumbnail({ project, id, session, open, stale }: Props) {
  const root = useRef<HTMLSpanElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    const el = root.current
    if (!el) return
    let inView = false
    const sync = () => show(inView && !document.hidden)
    const observer = new IntersectionObserver((entries) => {
      inView = !!entries.at(-1)?.isIntersecting
      sync()
    })
    observer.observe(el)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  const { view, frame, steps, live } = useQaFeed(project, id, session, {
    enabled: visible && !open,
    interval: 2000,
  })
  const current = steps.at(-1)
  const action = current && describeStep(current, steps[0].at)
  const unavailable = view.phase === 'unavailable'
  const active = live && !unavailable
  const count = frame?.actions.length ?? session.actions
  const status = stale
    ? 'Out of date'
    : unavailable
      ? frame
        ? 'Updates paused'
        : 'Replay unavailable'
      : active
        ? 'Live'
        : session.verdict === 'passed'
          ? 'Passed'
          : session.verdict === 'failed'
            ? 'Issue found'
            : session.verdict === 'inconclusive'
              ? 'Incomplete'
              : session.live
                ? 'Connecting…'
                : 'Last frame'
  return (
    <span ref={root} className="qa-thumbnail">
      <span className="qa-thumbnail-image" data-narrow={session.narrow || undefined}>
        {frame ? (
          <img alt="" src={'data:image/jpeg;base64,' + frame.image} />
        ) : (
          <Monitor size={20} />
        )}
        {frame && !session.narrow && action?.point && (
          <span
            className="qa-spot"
            style={{
              left: (action.point.x / frame.width) * 100 + '%',
              top: (action.point.y / frame.height) * 100 + '%',
            }}
          />
        )}
      </span>
      <span className="qa-thumbnail-copy">
        <span
          className="qa-thumbnail-status"
          data-live={active || undefined}
          data-verdict={!unavailable ? session.verdict : undefined}
        >
          {status}
        </span>
        <strong>
          {session.comparison && (session.candidate === 0 ? 'A · ' : 'B · ')}
          {session.narrow ? 'Phone layout' : 'Desktop QA'}
          {session.tester && ' · ' + session.tester}
        </strong>
        <span>
          {active && action
            ? action.title +
              (action.kind === 'press' || action.kind === 'hold' ? ' ' + action.detail : '')
            : count === 1
              ? '1 action'
              : count + ' actions'}
          {!unavailable && (active ? ' · Watch' : ' · Replay')}
        </span>
      </span>
      <ChevronRight aria-hidden size={15} />
    </span>
  )
}
