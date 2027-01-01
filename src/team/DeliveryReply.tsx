import { StageAssignment } from '../goals/StageAssignment'
import '@/components/ui/handoff-edge.css'
import { HandoffEdge, handoffKind } from '@/components/ui/handoff-edge'
import { ChangingText } from '@/components/ui/changing-text'
import { HandoffLine } from '@/components/ui/handoff-line'
import { sessionCode } from '../../shared/sessionCode'
import { directionLabel } from '../goals/assignment'
import { ArrowUpRight, ListChecks, MessagesSquare, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import { WorkActivity } from './TypingIndicator'
import { Progress } from '@/components/ui/progress'
import type { Task } from '../tasks/types'
import type { deliveryUpdate } from './deliveryUpdate'

type Props = {
  turnControl?: React.ReactNode
  history: React.ReactNode
  expandedNotes: Set<import('./feed').Update>
  update: ReturnType<typeof deliveryUpdate>
  open: () => void
  thread?: () => void
  show: (task: Task, tab: string) => void
}
export function DeliveryReply({
  turnControl,
  history,
  update,
  open,
  thread,
  show,
  expandedNotes,
}: Props) {
  const { title, label, detail, phase, task, completed, total, checked, testers, cycle } = update
  const latest = update.handoffs.at(-1)
  const live = phase === 'working' && task?.following ? task : undefined
  const review = phase === 'review' && !task?.decision
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Target className="size-4 shrink-0 text-primary" aria-hidden />
        <strong className="min-w-0 text-sm font-semibold wrap-anywhere">{title}</strong>
        <Badge variant="secondary">{label}</Badge>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          Cycle <ChangingText>{cycle}</ChangingText>
        </span>
        {total === undefined && testers > 0 && (
          <Progress
            value={Math.min(100, (checked * 100) / testers)}
            className="max-w-24"
            aria-label="Tester checks completed"
          />
        )}
        {total !== undefined && (
          <Progress
            value={Math.min(100, (completed * 100) / total)}
            className="max-w-24"
            aria-label="Assignments completed"
          />
        )}
        <span>
          <ChangingText>{completed}</ChangingText>
          {total !== undefined && ' of ' + total} turns complete
        </span>
        <span>
          <ChangingText>{checked}</ChangingText>/{testers} Tester checks this cycle
        </span>
      </div>
      <div className="text-xs wrap-anywhere">
        {live ? <WorkActivity task={live} name={live.profile || live.agent} elapsed /> : detail}
      </div>
      {(update.criteria || update.reruns > 0) && (
        <Button
          variant="ghost"
          size="sm"
          className="h-auto w-fit max-w-full flex-wrap justify-start gap-x-2 px-1 text-left text-xs whitespace-normal"
          onClick={open}
          title="Open acceptance evidence"
        >
          <ListChecks aria-hidden />
          {update.criteria && (
            <span>
              {update.criteria.cycle === cycle ? 'Reviewer report' : 'Previous reviewer report'} ·{' '}
              {update.criteria.total - update.criteria.gaps.length}/{update.criteria.total}{' '}
              {update.criteria.total === 1 ? 'criterion' : 'criteria'} met
              {!!update.criteria.gaps.length && (
                <span className="text-amber-300">
                  {' '}
                  · Recheck {update.criteria.gaps.map((i) => '#' + i).join(', ')}
                </span>
              )}
            </span>
          )}
          {update.reruns > 0 && (
            <span className="text-amber-300">
              {update.reruns} {update.reruns === 1 ? 'rerun' : 'reruns'} required
            </span>
          )}
          <ArrowUpRight aria-hidden />
        </Button>
      )}
      {history}
      {!!update.retries.length && (
        <Trace>
          <TraceCollapsible defaultOpen={update.reruns > 0}>
            <TraceCollapsibleTrigger>
              Test reruns ·{' '}
              {update.reruns ? update.reruns + ' pending' : update.cleared + ' cleared'}
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <ol aria-label="Test rerun history" className="grid min-w-0 gap-2">
                {update.retries.map((row) => {
                  const cleared = row.phase === 'cleared'
                  const last = cleared ? row.pass : row.failure
                  const incomplete = !cleared ? row.incomplete : undefined
                  function lookup(attempt: typeof last) {
                    const matches = update.handoffs.filter((h) => h.job === attempt.job)
                    const task = matches.length === 1 ? matches[0].task : undefined
                    return task?.id === attempt.id && task.goalCycle === attempt.cycle
                      ? task
                      : undefined
                  }
                  const session = lookup(row.failure)
                  const rerun = cleared ? lookup(row.pass) : incomplete && lookup(incomplete)
                  return (
                    <li
                      key={JSON.stringify([row.failure.job, last.job, incomplete?.job])}
                      className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs wrap-anywhere"
                    >
                      <Badge
                        variant="outline"
                        className={cleared ? 'text-emerald-400' : 'text-amber-300'}
                      >
                        {row.count} {cleared ? 'passed' : 'pending'}
                      </Badge>
                      <span>
                        {row.failure.agent} · Cycle {row.failure.cycle}
                        {cleared && ' → ' + row.pass.agent + ' · Cycle ' + row.pass.cycle}
                      </span>
                      {row.named && (
                        <span className="text-muted-foreground">
                          {row.overflow
                            ? 'Inspect large suite'
                            : row.missing
                              ? (incomplete?.agent ?? 'Tester') +
                                ' could not verify ' +
                                row.missing +
                                (row.missing === 1 ? ' test' : ' tests')
                              : row.named +
                                ' named ' +
                                (row.named === 1 ? 'test' : 'tests') +
                                (cleared ? ' verified' : ' required')}
                        </span>
                      )}
                      {session && (
                        <Button size="xs" variant="ghost" onClick={() => show(session, 'Commands')}>
                          View failure
                          <ArrowUpRight aria-hidden />
                        </Button>
                      )}
                      {rerun && (
                        <Button size="xs" variant="ghost" onClick={() => show(rerun, 'Commands')}>
                          {cleared ? 'View rerun' : 'Incomplete rerun · Cycle ' + incomplete?.cycle}
                          <ArrowUpRight aria-hidden />
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ol>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
      {latest && (
        <HandoffLine from={latest.from} to={latest.author} context={'Latest · ' + latest.outcome}>
          {!latest.task && <span className="text-muted-foreground">Session unavailable</span>}
        </HandoffLine>
      )}
      {latest?.note &&
        !Array.from(expandedNotes).some(
          (p) => p.reply?.type === 'note' && p.reply.update.id === latest.note?.id,
        ) && (
          <p className="line-clamp-3 text-xs wrap-anywhere">
            <strong>
              {latest.author} · {latest.note.kind}
            </strong>{' '}
            {latest.note.body}
          </p>
        )}
      {!!update.handoffs.length && (
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              Agent handoffs · <ChangingText>{update.handoffs.length}</ChangingText>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <ol aria-label="Delivery assignments" className="handoff-graph grid">
                {update.handoffs.map((handoff, index) => {
                  const session = handoff.task
                  const reason =
                    handoff.origin === 'agent' || handoff.origin === 'start'
                      ? handoff.role
                      : directionLabel[handoff.origin]
                  return (
                    <li
                      key={handoff.job}
                      aria-current={
                        live && session === live && handoff === latest ? 'step' : undefined
                      }
                      className="grid min-w-0 grid-cols-1 gap-1 text-xs wrap-anywhere"
                    >
                      <HandoffEdge
                        vertical
                        kind={handoffKind(
                          handoff.origin,
                          update.handoffs[index - 1]?.cycle,
                          handoff.cycle,
                          !!live && session === live && handoff === latest,
                          handoff.route?.kind,
                        )}
                      />
                      <HandoffLine
                        from={handoff.from}
                        to={handoff.author}
                        context={'Cycle ' + handoff.cycle + ' · ' + handoff.outcome}
                      />
                      <div className="grid min-w-0 gap-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="font-medium">{reason}</span>
                          {handoff.route && <Badge variant="outline">{handoff.route.label}</Badge>}
                          <span className="text-muted-foreground">{handoff.evidence}</span>
                          {session ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              className="h-5 px-1 text-primary"
                              aria-label="Transcript"
                              title={'Open ' + sessionCode(session.id)}
                              onClick={() => show(session, 'Transcript')}
                            >
                              {sessionCode(session.id)}
                              <ArrowUpRight />
                            </Button>
                          ) : (
                            <span className="text-muted-foreground">Session unavailable</span>
                          )}
                        </div>
                        {handoff.duty && (
                          <StageAssignment duty={handoff.duty} checks={update.originalChecks} />
                        )}
                        {handoff.note && (
                          <span className="scroll-fade-y max-h-24 overflow-y-auto whitespace-pre-wrap">
                            <strong>{handoff.note.kind}</strong> · {handoff.note.body}
                          </span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}
      <div className="flex flex-wrap gap-1">
        {thread && (
          <Button
            size="xs"
            variant={phase === 'approval' ? 'default' : 'secondary'}
            onClick={thread}
          >
            <MessagesSquare data-icon="inline-start" />
            {phase === 'approval' ? 'Review handoff' : 'Agent thread'}
          </Button>
        )}
        {task && (
          <Button
            size="xs"
            variant={review ? 'default' : 'secondary'}
            onClick={() => show(task, review ? 'Review' : 'Transcript')}
          >
            <ListChecks data-icon="inline-start" />
            {review ? 'Review delivery' : 'Latest session'}
          </Button>
        )}
        {turnControl}
        <Button size="xs" variant="ghost" onClick={open}>
          Open goal
          <ArrowUpRight data-icon="inline-end" />
        </Button>
      </div>
    </div>
  )
}
