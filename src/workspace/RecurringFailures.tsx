import { sessionCode } from '../../shared/sessionCode.ts'
import { useState } from 'react'
import { ArrowUpRight, BookOpen, Download } from 'lucide-react'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card'
import { Field, FieldLabel, FieldGroup } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import type { Task } from '../tasks/types'
import { Step } from '../transcript/Trace'
import { Dialog } from '../ui'
import {
  draftRunbook,
  recurringFailures,
  type FailurePattern,
  type FailureSession,
} from './failurePatterns'

type Props = { tasks: Task[]; show?: (task: Task, tab: string) => void }

function Runbook({ pattern, close }: { pattern: FailurePattern; close: () => void }) {
  const [markdown, edit] = useState(() => draftRunbook(pattern))
  const [downloadState, setDownloadState] = useState<'editing' | 'requested' | 'error'>('editing')
  function download() {
    if (!markdown.trim()) return
    try {
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      link.href = url
      link.download = 'failure-runbook.md'
      link.click()
      // A browser download request does not confirm a write to disk.
      setDownloadState('requested')
    } catch {
      setDownloadState('error')
    }
  }
  return (
    <Dialog
      title="Draft a runbook"
      description="Only counts and a command category are prefilled from your sessions. Replace the brackets with safe details before downloading. Closing discards edits."
      close={close}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="runbook-text">Markdown</FieldLabel>
          <Textarea
            id="runbook-text"
            className="h-[45dvh] field-sizing-fixed font-mono"
            value={markdown}
            onChange={(event) => {
              edit(event.target.value)
              setDownloadState('editing')
            }}
          />
        </Field>
      </FieldGroup>
      {downloadState === 'error' && (
        <p role="alert">Could not prepare the download. Retry or copy your draft.</p>
      )}
      {downloadState === 'requested' && <p role="status">Download requested</p>}
      <Button disabled={!markdown.trim()} onClick={download}>
        <Download data-icon="inline-start" />{' '}
        {downloadState === 'error' ? 'Retry download' : 'Download Markdown'}
      </Button>
    </Dialog>
  )
}

function Attempts({ failures, retry }: Pick<FailureSession, 'failures' | 'retry'>) {
  const [limit, more] = useState(4)
  const start = Math.max(0, failures.length - limit)
  return (
    <div className="trace">
      {start > 0 && (
        <Button variant="ghost" size="xs" onClick={() => more(limit + 10)}>
          Show earlier failures ({start})
        </Button>
      )}
      {failures.slice(start).map((entry, index) => (
        <Step key={start + index} entry={entry} />
      ))}
      {retry.status !== 'failed' && <Step entry={retry.entry} />}
    </div>
  )
}

function Traces({ pattern, show }: { pattern: FailurePattern; show: Props['show'] }) {
  const [editing, setEditing] = useState(false)
  const [limit, more] = useState(6)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          Last retry passed in {pattern.recovered} of {pattern.sessions.length} sessions
        </span>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          <BookOpen data-icon="inline-start" /> Draft runbook
        </Button>
      </div>
      {pattern.sessions.slice(0, limit).map(({ task, failures, retry }) => (
        <div key={task.id} className="min-w-0 border-l pl-3">
          <div className="flex items-center gap-2">
            <span className="truncate" title={task.title}>
              {sessionCode(task.id)} · {task.title}
            </span>
            {show && (
              <Button
                size="xs"
                variant="ghost"
                className="ml-auto"
                aria-label={'Open commands for ' + sessionCode(task.id)}
                onClick={() => show(task, 'Commands')}
              >
                Commands <ArrowUpRight data-icon="inline-end" />
              </Button>
            )}
          </div>
          <Attempts failures={failures} retry={retry} />
        </div>
      ))}
      {pattern.sessions.length > limit && (
        <Button variant="ghost" size="sm" onClick={() => more(limit + 12)}>
          Show more traces
        </Button>
      )}
      {editing && <Runbook pattern={pattern} close={() => setEditing(false)} />}
    </div>
  )
}

export function RecurringFailures({ tasks, show }: Props) {
  const [limit, more] = useState(4)
  const patterns = recurringFailures(tasks)
  return (
    <Card size="sm" role="region" aria-label="Recurring failures">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Recurring failures <Badge variant="secondary">{patterns.length}</Badge>
        </CardTitle>
        <CardDescription>
          {patterns.length
            ? 'Matching commands across sessions in the same project and source. Expand to compare traces.'
            : 'No command failed in two separate sessions for the same project and source under these filters.'}
        </CardDescription>
      </CardHeader>
      {patterns.length > 0 && (
        <CardContent>
          <Accordion type="single" collapsible>
            {patterns.slice(0, limit).map((pattern) => {
              const { repo, source } = pattern.sessions[0].task
              return (
                <AccordionItem key={pattern.key} value={pattern.key}>
                  <AccordionTrigger className="min-w-0 items-center gap-2">
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                      <code
                        className="min-w-0 flex-auto basis-52 truncate whitespace-pre"
                        title={pattern.command}
                      >
                        {pattern.command}
                      </code>
                      <span className="max-w-full truncate text-xs text-muted-foreground">
                        {repo} · {source}
                      </span>
                      <span className="text-xs tabular-nums">
                        {pattern.sessions.length} sessions · {pattern.failures} failures
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="h-auto">
                    <Traces pattern={pattern} show={show} />
                  </AccordionContent>
                </AccordionItem>
              )
            })}
          </Accordion>
          {patterns.length > limit && (
            <Button size="sm" variant="ghost" onClick={() => more(limit + 12)}>
              Show more patterns
            </Button>
          )}
        </CardContent>
      )}
    </Card>
  )
}
