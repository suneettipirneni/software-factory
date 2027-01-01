import { landingPause } from '../../shared/production/contracts'
import { reviewPhase } from '../../shared/production/productReview'
import { handoverSummary, layoutSummary, reviewSummary } from './handover'
import { useId } from 'react'
import { AppPreview } from './AppPreview'
import { Preview } from './Preview'
import { GitMerge, Monitor, Smartphone, ChevronRight, ClipboardCheck } from 'lucide-react'
import { type Ticket } from '../../shared/production/contracts'
import { Button } from '@/components/ui/button'
import { landingHold, issueSnapshot, sameBrief } from '../../shared/board'
import { useBoard } from '../board/useBoard'
import { useProjectWork } from './ProjectWork'

export function ReviewEvidence({ ticket }: { ticket: Ticket }) {
  const phase = reviewPhase(ticket)
  if (phase === 'absent' || phase === 'running') return null
  if (phase === 'stale')
    return (
      <p role="status" className="text-xs text-amber-300">
        Review evidence doesn’t match this version. Refresh to check again.
      </p>
    )
  const { productReview: review, qaBrowser: session } = ticket
  const desktop = review?.desktop
  const inspection = review?.mode === 'inspection'
  const Icon = inspection ? ClipboardCheck : session?.narrow ? Smartphone : Monitor
  const label = inspection ? 'Code inspection' : session?.narrow ? 'Phone layout' : 'Desktop'
  const rows = [
    ...(desktop
      ? [
          {
            Icon: Monitor,
            label: 'Desktop',
            name: desktop.tester,
            verdict: 'passed',
            summary: desktop.summary,
            actions: desktop.actions,
            api: desktop.api,
            prior: undefined,
          },
        ]
      : []),
    {
      Icon,
      label,
      name: review?.reviewer ?? session?.tester,
      verdict: phase,
      summary: review?.summary ?? session?.summary,
      actions: session?.actions,
      api: session?.api,
      prior: review?.prior,
    },
  ]
  return (
    <div className="qa-reviews">
      {rows.map(({ Icon, label, name, verdict, summary, actions, api, prior }) => (
        <details key={label} open={verdict !== 'passed'}>
          <summary>
            <Icon size={14} aria-hidden />
            <strong>{label}</strong>
            {name && <span>{name}</span>}
            <span data-verdict={verdict}>
              {verdict === 'passed'
                ? 'Passed'
                : verdict === 'failed'
                  ? 'Issue found'
                  : 'Incomplete'}
            </span>
            <ChevronRight size={13} aria-hidden />
          </summary>
          <p>
            {actions !== undefined && (
              <span>
                {actions} {actions === 1 ? 'action' : 'actions'}
                {summary && ' · '}
              </span>
            )}
            {summary}
          </p>
          {ticket.localApiRequired && api && (
            <p>
              <span>SQLite backend · Successful HTTP requests</span>
              <br />
              {api.reads} {api.reads === 1 ? 'read' : 'reads'} · {api.writes}{' '}
              {api.writes === 1 ? 'write' : 'writes'}
              {api.restarted && ' · State matched after restart'}
            </p>
          )}
          {prior && <p>Earlier check incomplete · {prior.summary}</p>}
        </details>
      ))}
    </div>
  )
}

export function SignOff({ ticket }: { ticket: Ticket }) {
  const { desk, run, requests, updateRequest } = useProjectWork()
  const { board, open, error, refresh, busy: savingBoard } = useBoard()
  const key = JSON.stringify([desk.project, ticket.id])
  const draft = requests.get(key)
  const { editing, changes = '' } = draft ?? {}
  const setChanges = (changes: string) => updateRequest({ type: 'edit', key, changes })
  const setEditing = (editing?: NonNullable<typeof draft>['editing']) =>
    updateRequest({ type: 'review', key, editing })
  const description = useId()
  const { approval, handover, result, acceptance } = ticket
  const ref = approval ?? handover
  if (!ref || !result || !['queued', 'landed'].includes(ticket.phase)) return null
  const hold = approval && landingHold(board, desk.data?.tickets ?? [ticket], [ticket.id])
  const revised = hold?.kind === 'revised' ? hold.current : undefined
  const stale =
    editing &&
    (editing.commit !== approval?.commit ||
      (editing.brief
        ? !revised ||
          !sameBrief(revised, editing.brief) ||
          revised.assignee !== editing.brief.assignee
        : !!revised))
  const summary = handoverSummary(ticket)
  const evidence = reviewSummary(ticket)
  const browser = ticket.qaBrowser
  const phase = reviewPhase(ticket)
  const pending = phase !== 'passed' && phase !== 'absent'
  const caveat = acceptance?.caveat
  const processOnly =
    caveat &&
    /^(?:This assessment is based on a read-only review[;,]\s*)?(?:I did not run the tests|The tests were not independently run during this read-only assessment)\.?$/i.test(
      caveat,
    )
  const busy =
    (desk.data && !!landingPause(desk.data)) ||
    desk.phase === 'writing' ||
    savingBoard ||
    !board ||
    !!error
  const branch = ref.branch.replace(/^refs\/heads\//, '')
  return (
    <div className="grid min-w-0 gap-2 border-l-2 border-emerald-500/50 pl-3 text-[13px] wrap-anywhere">
      <div id={description} className="grid gap-1">
        {summary && (
          <p>
            {acceptance && ticket.crew?.quality && (
              <strong className="font-medium">{ticket.crew.quality.name} · </strong>
            )}
            {summary}
          </p>
        )}
        {evidence && <p className="text-xs text-muted-foreground">{evidence}</p>}
        <ReviewEvidence ticket={ticket} />
        {phase === 'passed' && !!browser?.layout?.warnings.length && (
          <p className="text-xs text-amber-300">{layoutSummary(browser.layout)}</p>
        )}
        {caveat && !processOnly && <p className="text-xs text-muted-foreground">{caveat}</p>}
        <p className="text-xs text-muted-foreground">
          {handover ? 'Merged' : 'This merges'} <code>{ref.commit.slice(0, 8)}</code> into local{' '}
          <strong>{branch}</strong>. Nothing is pushed.
        </p>
      </div>
      {approval && error && (
        <p role="status">
          Couldn't check the board.{' '}
          <Button type="button" size="sm" variant="link" onClick={refresh}>
            Retry
          </Button>
        </p>
      )}
      {hold && board && (
        <p className="text-amber-300" role="status">
          {hold.reason}{' '}
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={() => open(hold.id)}
          >
            View {hold.id}
          </Button>
        </p>
      )}
      {ticket.localApiRequired && phase === 'passed' && (
        <AppPreview key={ref.commit} ticket={ticket.id} commit={ref.commit} />
      )}
      {ticket.localApiRequired ? (
        <p className="text-xs text-muted-foreground">
          {handover ? 'Run' : 'After merging, run'} <code>node server.mjs</code> from this project
          to start the app with its SQLite backend.
        </p>
      ) : (
        ticket.preview && <Preview html={ticket.preview} />
      )}
      {approval &&
        (editing ? (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy && !stale && changes.trim())
                void run({
                  type: 'steer',
                  id: ticket.id,
                  commit: approval.commit,
                  changes: changes.trim(),
                  revisedBrief: editing.brief,
                }).then((saved) => {
                  if (saved && draft) updateRequest({ type: 'sent', key, draft })
                })
            }}
          >
            {stale ? (
              <p role="alert">
                The reviewed version changed. Go back and reopen Request changes to see the new
                brief.
              </p>
            ) : (
              editing.brief && (
                <section className="border-l-2 pl-3">
                  <strong>Updated brief · {editing.brief.title}</strong>
                  <p className="max-h-48 overflow-auto whitespace-pre-wrap">
                    {editing.brief.description}
                  </p>
                </section>
              )
            )}
            <label>
              What should we change?
              <textarea
                autoFocus={!changes}
                required
                maxLength={2000}
                value={changes}
                onChange={(e) => setChanges(e.target.value)}
                className="mt-1 block min-h-16 w-full rounded-md border p-2"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              The team will revise and check the work until it passes or needs your input. You’ll
              review the result before merging.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || !!stale || !changes.trim()}>
                Send changes
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(undefined)}>
                Back
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2 pointer-coarse:[&_button]:min-h-11">
            <Button
              type="button"
              size="sm"
              aria-describedby={description}
              disabled={busy || !!hold || pending}
              onClick={() => run({ type: 'approve', id: ticket.id, commit: approval.commit })}
            >
              <GitMerge />
              Approve &amp; merge
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (revised && !changes)
                  setChanges(
                    'Please update the work to match the latest brief on ' +
                      revised.id +
                      ' and check it again.',
                  )
                setEditing({
                  commit: approval.commit,
                  brief: revised ? issueSnapshot(revised) : undefined,
                })
              }}
            >
              Request changes
            </Button>
          </div>
        ))}
    </div>
  )
}
