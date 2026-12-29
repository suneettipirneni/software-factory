import {
  Activity,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CirclePause,
  CircleStop,
  Clock3,
  FilePenLine,
  FileX2,
  ListChecks,
  MessageSquare,
  Pause,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TimerOff,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import type { RepairProgress } from '../../shared/repairProgress'
import type { RepairReceipt } from '../../shared/repairReceipt'
import { TeamDeliveries } from './TeamDeliveries'
import './repairProgress.css'

type Props = {
  receipt: RepairReceipt
  progress: RepairProgress
  busy: boolean
  refresh: () => void
  open?: () => void
}

type Presentation = {
  label: string
  icon: LucideIcon
  tone: 'neutral' | 'active' | 'attention' | 'success'
  hint?: string
}

// The worktree journal owns phase transitions. Never infer approval from check counts.
export const presentation: Record<RepairProgress['phase'], Presentation> = {
  draft: {
    label: 'Draft saved',
    icon: FilePenLine,
    tone: 'neutral',
    hint: 'Use Open fix to choose a team and review permissions.',
  },
  discarded: { label: 'Draft discarded', icon: FileX2, tone: 'neutral' },
  working: { label: 'Working', icon: Activity, tone: 'active' },
  ready: { label: 'Preparing next turn', icon: Clock3, tone: 'active' },
  approval: {
    label: 'Builder approval needed',
    icon: ShieldAlert,
    tone: 'attention',
    hint: 'Use Open fix to review the handoff before the Builder runs.',
  },
  paused: { label: 'Paused', icon: CirclePause, tone: 'neutral' },
  pausing: { label: 'Pausing after this turn', icon: Pause, tone: 'attention' },
  blocked: {
    label: 'Blocked',
    icon: CircleAlert,
    tone: 'attention',
    hint: 'Use Open fix to inspect the last turn and resolve the blocker.',
  },
  interrupted: {
    label: 'Interrupted',
    icon: CircleAlert,
    tone: 'attention',
    hint: 'Open the fix to recover the last checkpoint before resuming.',
  },
  recovering: { label: 'Recovering', icon: RotateCcw, tone: 'attention' },
  stopped: { label: 'Stopped', icon: CircleStop, tone: 'neutral' },
  exhausted: { label: 'Cycle limit reached', icon: TimerOff, tone: 'attention' },
  review: {
    label: 'Ready for review',
    icon: ListChecks,
    tone: 'attention',
    hint: 'Use Open fix to review the patch and verification results.',
  },
  approved: {
    label: 'Approved locally',
    icon: CircleCheck,
    tone: 'success',
    hint: 'Approval records a past snapshot. Use Open fix to compare the current checkout.',
  },
  unavailable: {
    label: 'Status unavailable',
    icon: CircleHelp,
    tone: 'attention',
    hint: 'Refresh to retry reading the local worktree.',
  },
}

export function DeliverySummary({
  receipt,
  progress,
  disabled,
}: Pick<Props, 'receipt' | 'progress'> & { disabled?: boolean }) {
  const { revision, deliveries } = progress
  if (receipt.phase !== 'ready' || progress.phase !== 'approved' || !revision || !deliveries)
    return null
  const { staged, attention, more } = deliveries
  return (
    <div className="fix-deliveries" role="group" aria-label={'Deliveries for ' + receipt.branch}>
      <div className="fix-delivery-counts">
        <span>{more ? 'Latest 50 deliveries' : 'At delivery'}</span>
        <span>
          {staged} staged
          {attention > 0 && (
            <span className="fix-delivery-attention"> · {attention} to inspect</span>
          )}
        </span>
      </div>
      <TeamDeliveries receipt={receipt} revision={revision} disabled={disabled} />
    </div>
  )
}

export function RepairProgressView({ receipt, progress, busy, refresh }: Props) {
  const { phase, role, cycle, turns, completed, checks, verified, unresolved } = progress
  const { label, icon: Icon, tone, hint } = presentation[phase]
  const approved = phase === 'approved'
  const hasGoal = phase !== 'unavailable' && phase !== 'discarded' && phase !== 'draft'
  const finished = approved || phase === 'review' || phase === 'stopped' || phase === 'exhausted'
  const showRole = hasGoal && role && !finished && phase !== 'approval'
  const turnCount = finished ? completed : turns
  const counts = (hasGoal || phase === 'draft') && ((checks ?? 0) > 0 || unresolved !== undefined)

  return (
    <div className="fix-progress" data-tone={tone}>
      <div role="status" aria-atomic="true" aria-busy={busy}>
        <div className="fix-progress-heading">
          <span className="fix-progress-state">
            <Icon className="size-3.5" aria-hidden />
            <span>{label}</span>
          </span>
          {approved && progress.revision && (
            <code title={progress.revision}>
              <span className="sr-only">Approved revision </span>
              {progress.revision.slice(0, 10)}
            </code>
          )}
          {showRole && <span>{role}</span>}
          {hasGoal && cycle !== undefined && <span>Cycle {cycle}</span>}
          {hasGoal && turnCount !== undefined && (
            <span>
              {!finished && completed !== undefined && completed + '/'}
              {turnCount} {turnCount === 1 ? 'turn' : 'turns'}
            </span>
          )}
        </div>
        {counts && (
          <div className="fix-progress-counts">
            {checks !== undefined && checks > 0 && (
              <span data-complete={verified === checks}>
                {verified !== undefined && (
                  <Progress
                    value={(100 * verified) / checks}
                    aria-label="Verified acceptance checks"
                    getValueLabel={() => verified + ' of ' + checks + ' verified'}
                  />
                )}
                {verified !== undefined ? verified + '/' : ''}
                {checks} {checks === 1 ? 'check' : 'checks'}
                {verified !== undefined && ' verified'}
              </span>
            )}
            {unresolved !== undefined && (
              <span data-pending={unresolved > 0}>
                <MessageSquare className="size-3" aria-hidden />
                {unresolved} open {unresolved === 1 ? 'thread' : 'threads'}
              </span>
            )}
          </div>
        )}
        {approved && (progress.included !== undefined || progress.acknowledged) && (
          <div className="fix-progress-proof">
            {progress.included !== undefined && (
              <span>
                {progress.included} new {progress.included === 1 ? 'file' : 'files'} included
              </span>
            )}
            {progress.acknowledged && <span>Exclusions acknowledged</span>}
          </div>
        )}
        {hint && <p>{hint}</p>}
      </div>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        title="Refresh fix status"
        aria-label="Refresh fix status"
        aria-disabled={busy}
        aria-busy={busy}
        onClick={() => {
          if (!busy) refresh()
        }}
      >
        <RefreshCw aria-hidden className={busy ? 'motion-safe:animate-spin' : undefined} />
      </Button>
      <DeliverySummary receipt={receipt} progress={progress} />
    </div>
  )
}
