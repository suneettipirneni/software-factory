import { sessionCode } from '../../shared/sessionCode.ts'
import { reviewScope, reviewDecision } from './delivery'
import { reviewEvidence } from './reviewEvidence'
import { DecisionSource } from '../team/Decision'
import { Notes, reviewDraft } from './reviewNotes'
import { useState, useRef, useLayoutEffect } from 'react'
import { toast } from 'sonner'
import {
  Check,
  ChevronRight,
  ClipboardCheck,
  ListChecks,
  FileDiff,
  MessageSquareText,
  Plus,
  Terminal,
  Trash2,
  CircleAlert,
  Paperclip,
} from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group'
import type { Task } from '../tasks/types'

export function Review({
  repairStatus,
  repairBlock,
  locate,
  goalBlock,
  openGoals,
  tasks,
  next,
  waiting,
  task,
  change,
  approve,
  finish,
  go,
}: {
  repairStatus?: React.ReactNode
  repairBlock?: string
  locate: (note: import('../tasks/types').PatchNote) => void
  goalBlock?: string
  openGoals: () => void
  tasks: Task[]
  next?: Task
  waiting: number[]
  task: Task
  change: (p: Partial<Task>) => void
  approve: () => Promise<void>
  finish: (next?: Task) => void
  go: (name: string) => void
}) {
  const [text, setText] = useState('')
  const [pick, setPick] = useState(false)
  const checks = task.acceptance || []
  const complete = checks.filter((c) => c.done).length
  const { latest, tools, files, resumed } = reviewScope(task)
  const outputs = tools.filter((e) => e.detail && e.toolState !== 'input-available')
  const evidence = reviewEvidence(task, tasks)
  const failed = evidence.filter((e) => e.failed).length
  const [showAll, expand] = useState(false)
  const [more, read] = useState(false)
  const [advance, setAdvance] = useState(false)
  const [save, setSave] = useState<
    { phase: 'idle' | 'saving' } | { phase: 'rejected'; message: string }
  >({ phase: 'idle' })
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const saving = save.phase === 'saving'
  async function submit() {
    if (saving || repairBlock || decision.phase !== 'ready') return
    setSave({ phase: 'saving' })
    try {
      await approve()
      if (active.current) finish(advance ? next : undefined)
    } catch (error) {
      if (!active.current) toast.error('Approval was not confirmed. Reopen the delivery to retry.')
      else
        setSave({
          phase: 'rejected',
          message: error instanceof Error ? error.message : 'Could not save approval.',
        })
    }
  }
  const comments = useRef<HTMLElement>(null)
  const newResults = evidence.filter((e) => !task.evidence?.includes(e.note)).slice(0, 8)
  const suggestion = latest.find((e) => e.kind === 'user')?.text.trim() || task.title
  const quickCheck = suggestion.length > 180 || suggestion.includes('\n') ? task.title : suggestion
  const summary = latest.findLast((e) => e.kind === 'assistant')
  const decision = reviewDecision(task, failed, waiting, goalBlock)
  const done = decision.phase === 'recorded'
  const ready = decision.phase === 'ready' || decision.phase === 'blocked'
  const unresolved = task.comments?.some((c) => !c.resolved)
  const failure = useRef<HTMLTextAreaElement>(null)
  const checkInput = useRef<HTMLInputElement>(null)
  const nextCheck = useRef<HTMLButtonElement>(null)
  const proof = useRef<HTMLTextAreaElement>(null)
  const firstPending = checks.findIndex((c) => !c.done)
  const pending = decision.phase === 'blocked' ? decision : undefined
  const jump =
    pending?.target &&
    {
      transcript: () => go('Transcript'),
      failure: () => failure.current?.focus(),
      comments: () => comments.current?.focus(),
      check: () => checkInput.current?.focus(),
      remaining: () => nextCheck.current?.focus(),
      proof: () => proof.current?.focus(),
    }[pending.target]
  return (
    <div className="delivery">
      <div className="delivery-scroll" inert={saving}>
        <section>
          <h3>
            <ClipboardCheck />
            {done ? 'Delivery record' : ready ? 'Review delivery' : 'Work in progress'}
          </h3>
          {summary ? (
            <div className="delivery-summary" data-clamped={!more && summary.text.length > 390}>
              <MessageResponse mode="static" components={{ img: () => null }}>
                {summary.text}
              </MessageResponse>
            </div>
          ) : (
            <p>No assistant summary yet.</p>
          )}
          {summary && summary.text.length > 390 && (
            <Button
              className="self-start"
              size="xs"
              variant="ghost"
              aria-expanded={more}
              onClick={() => read(!more)}
            >
              {more ? 'Show less' : 'Full summary'}
            </Button>
          )}
          {repairStatus}
          <div className="review-links">
            <Button size="sm" variant="outline" onClick={() => go('Changes')}>
              <FileDiff />
              {files.size} {files.size === 1 ? 'file' : 'files'}
              {resumed && ' total'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => go('Commands')}>
              <Terminal />
              {tools.length} {tools.length === 1 ? 'command' : 'commands'}
              {resumed && ' this turn'}
            </Button>
            {unresolved && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => comments.current?.scrollIntoView({ block: 'start' })}
              >
                <MessageSquareText />
                {task.comments?.filter((c) => !c.resolved).length} open threads
              </Button>
            )}
          </div>
        </section>
        {evidence.length > 0 && (
          <section className="review-results">
            <h3>
              <Terminal />
              Verification{resumed && ' · This turn'}{' '}
              {failed > 0 && (
                <span className="text-red-300 flex gap-1 items-center">
                  <CircleAlert />
                  {failed} failed
                </span>
              )}
              {!done && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!newResults.length}
                  onClick={() =>
                    change({
                      evidence: [task.evidence, ...newResults.map((e) => e.note)]
                        .filter(Boolean)
                        .join('\n\n'),
                    })
                  }
                >
                  <Paperclip />
                  {newResults.length
                    ? 'Use results' + (newResults.length > 1 ? ' (' + newResults.length + ')' : '')
                    : 'Attached'}
                </Button>
              )}
            </h3>
            {evidence.slice(0, showAll ? undefined : 3).map((e) => (
              <Collapsible key={e.note} className="result-line">
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" title={e.command}>
                    {e.failed ? <CircleAlert className="text-red-300" /> : <Terminal />}
                    <span className="truncate">{e.command}</span>
                    {task.goal && (
                      <small className="truncate" title={e.source}>
                        {e.source.split(' · ')[0]}
                      </small>
                    )}
                    <ChevronRight />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <small>{e.source}</small>
                  <code>{e.command}</code>
                  <pre>{e.output.slice(-12000)}</pre>
                </CollapsibleContent>
              </Collapsible>
            ))}
            {failed > 0 && (
              <Textarea
                ref={failure}
                value={task.failureNote || ''}
                aria-label="Failure disposition"
                disabled={done}
                placeholder="Explain why the failed command is safe to accept…"
                onChange={(e) => change({ failureNote: e.target.value })}
              />
            )}
            {evidence.length > 3 && (
              <Button size="xs" variant="link" onClick={() => expand(!showAll)}>
                {showAll ? 'Show fewer' : 'All ' + evidence.length + ' results'}
              </Button>
            )}
          </section>
        )}
        <section>
          <h3>
            <ListChecks />
            Acceptance checks{' '}
            {!!checks.length && (
              <small>
                {complete} of {checks.length}
              </small>
            )}
          </h3>
          {!done && !checks.length && (
            <Button
              variant="outline"
              className="proposed-check"
              onClick={() => change({ acceptance: [{ text: quickCheck, done: false }] })}
            >
              <Plus />
              Use task <span className="truncate">{quickCheck}</span>
            </Button>
          )}
          {!!checks.length && (
            <Progress
              aria-label="Acceptance checks verified"
              value={(complete * 100) / checks.length}
            />
          )}
          {checks.map((c, i) => (
            <div className="check-row" key={i}>
              <Checkbox
                disabled={done}
                id={'check' + i}
                ref={i === firstPending ? nextCheck : undefined}
                checked={c.done}
                onCheckedChange={(value) =>
                  change({
                    acceptance: checks.map((x, j) => (j === i ? { ...x, done: !!value } : x)),
                  })
                }
              />
              <label htmlFor={'check' + i}>{c.text}</label>
              {c.post && <DecisionSource id={c.post} />}
              {!done && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Delete check"
                  onClick={() => change({ acceptance: checks.filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          {!done && checks.length > 1 && complete < checks.length && (
            <Button
              variant="ghost"
              size="xs"
              className="self-start"
              onClick={() => change({ acceptance: checks.map((c) => ({ ...c, done: true })) })}
            >
              <Check />I verified all {checks.length} checks
            </Button>
          )}
          {!done && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (text.trim()) {
                  change({ acceptance: [...checks, { text: text.trim(), done: false }] })
                  setText('')
                }
              }}
            >
              <InputGroup>
                <InputGroupInput
                  ref={checkInput}
                  aria-label="Acceptance check"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="What must be true to ship?"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton type="submit" aria-label="Add check">
                    <Plus />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>
          )}
        </section>
        <section>
          <Collapsible open={pick} onOpenChange={setPick}>
            <h3>
              <Paperclip />
              <label htmlFor="evidence">Evidence</label>
              {!done && !!outputs.length && (
                <CollapsibleTrigger asChild>
                  <Button size="xs" variant="ghost">
                    Attach output
                    <ChevronRight />
                  </Button>
                </CollapsibleTrigger>
              )}
            </h3>
            <CollapsibleContent>
              <div className="evidence-list">
                {outputs.map((e, i) => (
                  <Button
                    key={i}
                    variant="ghost"
                    onClick={() => {
                      change({
                        evidence: [task.evidence, e.text + '\n' + e.detail]
                          .filter(Boolean)
                          .join('\n\n'),
                      })
                      setPick(false)
                    }}
                  >
                    <Terminal />
                    <span>
                      <strong>{e.text}</strong>
                      <small>{e.detail?.trim().split('\n').at(-1)}</small>
                    </span>
                    <Plus />
                  </Button>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
          <Textarea
            ref={proof}
            id="evidence"
            disabled={done}
            value={task.evidence || ''}
            onChange={(e) => change({ evidence: e.target.value })}
            placeholder="Test results, links or observations…"
          />
        </section>
        {!!task.comments?.length && (
          <section ref={comments} tabIndex={-1} aria-label="Patch comments">
            <h3>
              Patch comments <small>{task.comments.filter((c) => !c.resolved).length} open</small>
            </h3>
            <Notes task={task} change={change} items={task.comments} onLocate={locate} />
          </section>
        )}
        <section>
          <h3>
            <MessageSquareText />
            <label htmlFor="feedback">Review notes</label>
          </h3>
          <Textarea
            id="feedback"
            disabled={done}
            value={task.feedback || ''}
            onChange={(e) => change({ feedback: e.target.value })}
            placeholder="Describe a change for the next pass…"
          />
          {task.decision && <p>{task.decision}</p>}
        </section>
      </div>
      {ready && (
        <div className="decision">
          <div className="review-status" aria-live="polite">
            {saving ? (
              <p>Saving approval…</p>
            ) : save.phase === 'rejected' && !pending && !repairStatus ? (
              <p role="alert" className="text-destructive">
                {save.message}
              </p>
            ) : jump && pending ? (
              <Button className="review-blocker" size="xs" variant="ghost" onClick={jump}>
                {pending.message}
                <ChevronRight />
              </Button>
            ) : (
              <p>{pending?.message ?? repairBlock ?? 'Ready to approve locally.'}</p>
            )}
          </div>
          {goalBlock && (
            <Button size="xs" variant="link" onClick={openGoals}>
              Open Goals
              <ChevronRight />
            </Button>
          )}
          {next && (
            <label className="continue-review">
              <Checkbox
                disabled={saving}
                checked={advance}
                onCheckedChange={(v) => setAdvance(!!v)}
              />
              After approval, open {sessionCode(next.id)}
              <span className="truncate">{next.title}</span>
            </label>
          )}
          <div>
            <Button
              variant="outline"
              disabled={saving || !reviewDraft(task)}
              onClick={() => {
                change({ decision: 'Changes requested' })
              }}
            >
              Request changes
            </Button>
            <Button
              disabled={saving || !!repairBlock || decision.phase !== 'ready'}
              onClick={submit}
            >
              <Check />
              Approve delivery
            </Button>
          </div>
          {task.decision === 'Changes requested' && (
            <Button variant="ghost" onClick={() => go('Transcript')}>
              Continue in transcript
              <ChevronRight />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
