import { sessionCode } from '../../shared/sessionCode.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Copy, Download, Files, RotateCcw } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Progress } from '@/components/ui/progress'
import { SplitPanels } from '@/components/ui/split-panels'
import { Textarea } from '@/components/ui/textarea'
import { combineDeliveries, handoffLimit, handoffMarkdown } from './deliverySummary'
import type { Task } from '../tasks/types'
import type { Report } from './packages'
import { handoffState, canExport } from './reportFlow'
import './combineDeliveries.css'

type Props = {
  report: Report
  tasks: Task[]
  show: (task: Task, tab?: string) => void
}

function download(text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  link.download = 'delivery-handoff.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function HandoffEditor({ generated }: { generated: string }) {
  const [draft, edit] = useState<{ original: string; text: string }>()
  const handoff = handoffState(generated, draft)
  const { phase, text } = handoff
  const [copyState, setCopy] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle')
  const disabled = !canExport(handoff)
  const copyRequest = useRef(0)
  useEffect(() => {
    setCopy('idle')
    return () => {
      copyRequest.current++
    }
  }, [text, phase])
  async function copy() {
    if (disabled || copyState === 'copying') return
    const request = ++copyRequest.current
    setCopy('copying')
    try {
      await navigator.clipboard.writeText(text)
      if (request !== copyRequest.current) return
      setCopy('copied')
    } catch {
      if (request === copyRequest.current) setCopy('failed')
    }
  }
  return (
    <section className="handoff-editor">
      <header>
        <FieldLabel htmlFor="handoff">Markdown handoff</FieldLabel>
        {(phase === 'edited' || phase === 'stale') && (
          <Button size="xs" variant="ghost" onClick={() => edit(undefined)}>
            <RotateCcw data-icon="inline-start" /> Discard edits
          </Button>
        )}
      </header>
      {phase === 'stale' && (
        <Alert>
          <AlertDescription>
            The selection or results changed. Keep a copy of your edits, then discard them to
            refresh.
          </AlertDescription>
        </Alert>
      )}
      <Textarea
        id="handoff"
        value={text}
        placeholder="Select deliveries to assemble the handoff."
        maxLength={handoffLimit}
        readOnly={phase === 'stale' || phase === 'empty'}
        onChange={(event) => {
          const value = event.currentTarget.value
          edit(value === generated ? undefined : { text: value, original: generated })
        }}
      />
      {copyState === 'failed' && (
        <Alert>
          <AlertDescription>Copy failed. Retry or download the handoff.</AlertDescription>
        </Alert>
      )}
      <footer>
        <span className="mr-auto text-xs tabular-nums text-muted-foreground">
          {text.length.toLocaleString()} / {handoffLimit.toLocaleString()}
        </span>
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => download(text)}>
          <Download data-icon="inline-start" /> Download
        </Button>
        <Button size="sm" disabled={disabled || copyState === 'copying'} onClick={copy}>
          <Copy data-icon="inline-start" />{' '}
          <span aria-live="polite">
            {
              { idle: 'Copy', copying: 'Copying…', copied: 'Copied', failed: 'Retry copy' }[
                copyState
              ]
            }
          </span>
        </Button>
      </footer>
    </section>
  )
}

export function CombineDeliveries({ report, tasks, show }: Props) {
  const [ids, select] = useState<Set<number>>()
  const review = useMemo(() => combineDeliveries(report, tasks, ids), [report, tasks, ids])
  const { selected, rows, accepted, readiness, overlaps } = review
  const active = new Set(selected.map((r) => r.task.id))
  if (!rows.length)
    return (
      <Empty>
        <EmptyTitle>No deliveries for this report</EmptyTitle>
        <EmptyDescription>
          Open a saved report with tasks or create tasks from Write.
        </EmptyDescription>
      </Empty>
    )
  return (
    <div className="combine-deliveries">
      <header>
        <div className="min-w-0 flex-1">
          <h3 className="truncate">{report.title}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {report.repo} · {readiness}
          </p>
        </div>
        <div className="flex flex-col gap-1.5 text-xs tabular-nums">
          <span>
            {accepted} of {selected.length} approved
          </span>
          <Progress
            aria-label="Selected deliveries approved"
            value={selected.length ? (accepted / selected.length) * 100 : 0}
          />
        </div>
      </header>
      <SplitPanels
        name="combine"
        spec={[
          ['Deliveries', 46, 300],
          ['Handoff', 54, 306],
        ]}
      >
        <div className="delivery-sources">
          <FieldSet>
            <FieldLegend className="sr-only">Report deliveries</FieldLegend>
            <Field orientation="horizontal" className="delivery-pick">
              <Checkbox
                id="all-deliveries"
                checked={active.size === rows.length || (active.size ? 'indeterminate' : false)}
                onCheckedChange={(checked) =>
                  select(new Set(checked ? rows.map(({ task }) => task.id) : []))
                }
              />
              <FieldLabel htmlFor="all-deliveries">
                {active.size} of {rows.length} selected
              </FieldLabel>
              <Badge variant="outline">
                <Files data-icon="inline-start" /> {overlaps.length} shared
              </Badge>
            </Field>
            {rows.map(({ task, status, next }) => (
              <Field key={task.id} orientation="horizontal" className="delivery-pick">
                <Checkbox
                  aria-label={'Include ' + sessionCode(task.id)}
                  checked={active.has(task.id)}
                  onCheckedChange={(checked) => {
                    const changed = new Set(active)
                    if (checked) changed.add(task.id)
                    else changed.delete(task.id)
                    select(changed)
                  }}
                />
                <Button
                  variant="ghost"
                  className="delivery-source"
                  onClick={() => show(task)}
                  title={task.title}
                >
                  <span className="truncate">{task.title}</span>
                  <span className="delivery-next text-xs text-muted-foreground">
                    {sessionCode(task.id)}
                    {next && ' · ' + next}
                  </span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="delivery-status"
                  data-status={status}
                  aria-label={'Review ' + sessionCode(task.id) + ' · ' + status}
                  onClick={() => show(task, task.stage === 'Queued' ? 'Transcript' : 'Review')}
                >
                  {status}
                  <ArrowUpRight data-icon="inline-end" />
                </Button>
              </Field>
            ))}
          </FieldSet>
          {!!overlaps.length && (
            <section className="delivery-overlaps">
              <h4>Shared files</h4>
              <p className="text-xs text-muted-foreground">
                Compare edits recorded by multiple sessions.
              </p>
              {overlaps.map(([path, owners]) => (
                <div key={path} className="flex flex-wrap items-center gap-1">
                  <code className="mr-auto text-xs">{path}</code>
                  {Array.from(owners, (task) => (
                    <Button
                      size="xs"
                      variant="secondary"
                      key={task.id}
                      onClick={() => show(task, 'Changes')}
                      aria-label={'Inspect ' + path + ' in ' + sessionCode(task.id)}
                    >
                      {sessionCode(task.id)}
                    </Button>
                  ))}
                </div>
              ))}
            </section>
          )}
        </div>
        <HandoffEditor generated={handoffMarkdown(report, review)} />
      </SplitPanels>
    </div>
  )
}
