import { reviewPhase } from '../../shared/production/productReview'
import { ReviewEvidence } from './SignOff'
import { layoutSummary } from './handover'
import { useRef, useState, useLayoutEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Globe,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  ScanEye,
  ArrowDownUp,
  RefreshCw,
  ShieldCheck,
  X,
  ZoomIn,
  Scan,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import type { Ticket } from '../../shared/production/contracts'
import { useProjectWork } from './ProjectWork'
import { describeStep, useQaFeed } from './qaFeed'
import { QaThumbnail } from './QaThumbnail'
import './qa-browser.css'

type Session = NonNullable<Ticket['qaBrowser']>

function Inspector({
  project,
  ticket,
  session,
}: {
  project: string
  ticket: Ticket
  session: Session
}) {
  const { view, frame, steps, index, visit, step, live } = useQaFeed(project, ticket.id, session)
  const [expanded, expand] = useState(false)
  const [actual, zoom] = useState(false)
  const timeline = useRef<HTMLOListElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const selected = steps.find((row) => row.index === frame?.step)
  const point = selected && describeStep(selected, steps[0].at).point
  const status =
    view.phase === 'loading'
      ? 'Loading…'
      : view.phase === 'unavailable'
        ? frame
          ? 'Updates stopped'
          : 'No frame available'
        : view.phase === 'playback'
          ? 'Playback'
          : live
            ? 'Live'
            : 'Last frame'
  const build = session.candidate === 0 ? 'A' : 'B'
  const tester =
    session.tester ?? (session.narrow ? 'Independent reviewer' : ticket.crew?.quality?.name)
  const size = actual ? 'Fit frame' : 'Actual size'
  const full = expanded ? 'Restore window' : 'Expand window'
  useLayoutEffect(() => {
    const list = timeline.current
    if (!list) return
    const reveal = () => list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [frame?.step])
  useLayoutEffect(() => {
    if (!actual || !viewport.current) return
    const node = viewport.current
    node.scrollTo((point?.x ?? 0) - node.clientWidth / 2, (point?.y ?? 0) - node.clientHeight / 2)
  }, [actual, point?.x, point?.y, expanded])
  function move(delta: number) {
    const target = steps[index + delta]
    if (target) visit(target.index)
  }
  return (
    <DialogContent
      className="qa-window"
      showCloseButton={false}
      data-expanded={expanded || undefined}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.target === viewport.current
        )
          return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          move(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}
    >
      <header className="qa-heading">
        <Monitor aria-hidden size={17} />
        <DialogTitle>QA browser</DialogTitle>
        <span
          role="status"
          className="qa-status"
          data-live={(view.phase === 'live' && live) || undefined}
        >
          {status}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={full}
          title={full}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <DialogClose asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close">
            <X />
          </Button>
        </DialogClose>
      </header>
      <div className="qa-toolbar">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Previous step"
          title="Previous step (←)"
          disabled={index <= 0}
          onClick={() => move(-1)}
        >
          <ArrowLeft />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Next step"
          title="Next step (→)"
          disabled={index < 0 || index >= steps.length - 1}
          onClick={() => move(1)}
        >
          <ArrowRight />
        </Button>
        <div className="qa-location">
          <ShieldCheck size={14} aria-label="Isolated preview" />
          <span>
            {session.narrow
              ? (session.comparison ? '320px · ' : '390px · ') + build
              : 'Build ' + build}
          </span>
          <ChevronRight aria-hidden size={12} />
          <DialogDescription title={ticket.title}>{ticket.title}</DialogDescription>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!frame}
          onClick={() => zoom(!actual)}
          title={size}
          aria-label={size}
        >
          {actual ? <Scan /> : <ZoomIn />}
          {actual ? 'Fit' : '1:1'}
        </Button>
      </div>
      <div className="qa-body">
        <div className="qa-stage">
          <div ref={viewport} className="qa-viewport" tabIndex={actual ? 0 : undefined}>
            {frame && (
              <div
                className="qa-frame"
                style={{
                  aspectRatio: frame.width + '/' + frame.height,
                  width: actual
                    ? frame.width
                    : 'min(100cqw, ' + (100 * frame.width) / frame.height + 'cqh)',
                }}
              >
                <img
                  alt={'QA browser screenshot of build ' + build}
                  src={'data:image/jpeg;base64,' + frame.image}
                />
                {point && (
                  <span
                    key={frame.step}
                    className="qa-pointer"
                    aria-hidden
                    style={{
                      left: (100 * point.x) / frame.width + '%',
                      top: (100 * point.y) / frame.height + '%',
                    }}
                  />
                )}
              </div>
            )}
            {!frame && view.phase === 'loading' && (
              <div className="qa-wait">
                <Monitor />
                Opening browser…
              </div>
            )}
            {!frame && view.phase === 'unavailable' && (
              <div className="qa-wait">
                <Monitor />
                No screenshot saved for this session.
              </div>
            )}
          </div>
          {view.phase === 'unavailable' && (
            <div className="qa-error" role="alert">
              <span>
                {frame ? 'Last frame · ' : ''}
                {view.message}
              </span>
              <Button size="xs" variant="outline" onClick={() => visit(step)}>
                <RefreshCw />
                Retry
              </Button>
            </div>
          )}
          {frame && (
            <div className="qa-caption">
              <span>
                {frame.desk && 'Desk ' + frame.desk + ' · '}
                {frame.width} × {frame.height}
              </span>
              <span aria-live="polite">
                Step {frame.step + 1} of {(steps.at(-1)?.index ?? 0) + 1}
              </span>
            </div>
          )}
        </div>
        <section className="qa-history">
          <div className="qa-actions">
            <h3>Timeline</h3>
            {step !== null && (
              <Button type="button" variant="secondary" size="xs" onClick={() => visit(null)}>
                {live ? 'Back to live' : 'Latest frame'}
              </Button>
            )}
          </div>
          <ol ref={timeline} aria-label="Browser actions">
            {steps.map((row) => {
              const { kind, title, time, detail } = describeStep(row, steps[0].at)
              const Icon =
                row.index === 0
                  ? Globe
                  : kind === 'scroll'
                    ? ArrowDownUp
                    : kind === 'type' || kind === 'press' || kind === 'hold'
                      ? Keyboard
                      : kind === 'read' || kind === 'diagnostics'
                        ? ScanEye
                        : MousePointer2
              return (
                <li key={row.index}>
                  <button
                    type="button"
                    aria-current={row.index === frame?.step ? 'step' : undefined}
                    onClick={() => visit(row.index)}
                  >
                    <span className="qa-node">
                      <Icon size={14} />
                    </span>
                    <span>
                      {row.desk && 'Desk ' + row.desk + ' · '}
                      {title}
                      {detail && <small>{detail}</small>}
                    </span>
                    <time>{time}</time>
                  </button>
                </li>
              )
            })}
          </ol>
          {!steps.length && (
            <p className="qa-empty">
              {view.phase === 'loading' ? 'Loading steps…' : 'No recorded steps available.'}
            </p>
          )}
        </section>
      </div>
      <footer className="qa-footer">
        {session.narrow && !session.live ? (
          <div className="min-w-0 flex-1">
            <ReviewEvidence ticket={ticket} />
            {session.layout && (
              <p className={session.layout.warnings.length ? 'text-amber-300' : ''}>
                {layoutSummary(session.layout)}
              </p>
            )}
          </div>
        ) : (
          <>
            <img src="/tester.webp" alt="" width={25} height={25} />
            <p>
              <strong>{tester ?? 'QA'}</strong>
              {!session.verdict &&
                (session.narrow
                  ? session.comparison
                    ? ' · 320px preview'
                    : ' · Testing edge cases at 390px'
                  : ' · Desktop QA')}
              {session.verdict && <span data-verdict={session.verdict}> · {session.verdict}</span>}
              {session.summary && <> — {session.summary}</>}
              {session.layout && (
                <span className={session.layout.warnings.length ? 'block text-amber-300' : 'block'}>
                  {layoutSummary(session.layout)}
                </span>
              )}
            </p>
          </>
        )}
      </footer>
    </DialogContent>
  )
}

export function QaBrowser({
  ticket,
  inline = false,
  preview,
}: {
  ticket: Ticket
  inline?: boolean
  preview?: Session
}) {
  const {
    desk: { project },
  } = useProjectWork()
  const [open, setOpen] = useState(false)
  const qa = preview ?? ticket.qaBrowser
  if (!project || !qa) return null
  const stale = reviewPhase(ticket) === 'stale'
  const session = {
    ...qa,
    live:
      qa.live &&
      (ticket.phase === 'building' || (!!qa.comparison && ticket.phase === 'researching')),
    ...(stale && { verdict: undefined, summary: undefined }),
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {inline ? (
          <button
            type="button"
            className="qa-thumbnail-trigger"
            aria-label={
              session.comparison
                ? 'Watch QA · ' + (session.tester ?? 'Team')
                : session.live
                  ? 'Watch QA'
                  : 'QA browser'
            }
            aria-description={
              session.narrow && !session.comparison
                ? 'Only the 390px phone layout has a replay.'
                : undefined
            }
          >
            <QaThumbnail
              key={JSON.stringify([project, ticket.id, session.run, session.candidate])}
              project={project}
              id={ticket.id}
              session={session}
              stale={stale}
              open={open}
            />
          </button>
        ) : (
          <Button type="button" size="xs" variant="outline" className="w-fit">
            <Monitor />
            {session.live ? 'Watch QA' : session.narrow ? 'Replay phone layout' : 'QA browser'}
          </Button>
        )}
      </DialogTrigger>
      {open && (
        <Inspector
          key={JSON.stringify([project, ticket.id, session.run, session.candidate])}
          project={project}
          ticket={ticket}
          session={session}
        />
      )}
    </Dialog>
  )
}
