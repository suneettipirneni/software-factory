import { sessionCode } from '../../shared/sessionCode.ts'
import {taskRole} from '../tasks/identity.ts'
import { useState } from 'react'
import { ArrowUpRight, Columns2, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { MessageResponse } from '@/components/ai-elements/message'
import { Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'
import { clock, commandLabel } from './activity'
import { outcome } from './display'
import { metrics } from './metrics'
import type { Task } from './types'

function Summary({ task: t }: { task: Task }) {
  const { added, removed, tools, failed } = metrics(t)
  const checks = t.acceptance || []
  const latest = t.entries.slice(t.base || 0).findLast((e) => e.kind === 'assistant')
  return (
    <>
      <dl>
        <dt>Duration</dt>
        <dd>{clock(t.seconds)}</dd>
        <dt>Steps</dt>
        <dd>
          {tools} · {failed} failed
        </dd>
        <dt>Patch totals</dt>
        <dd>
          <span className="plus">+{added}</span> <span className="minus">−{removed}</span>
        </dd>
        <dt>Acceptance</dt>
        <dd>
          {checks.length
            ? checks.filter((c) => c.done).length + ' of ' + checks.length
            : 'No checks'}
        </dd>
        <dt>Open threads</dt>
        <dd>{t.comments?.filter((c) => !c.resolved).length || 0}</dd>
      </dl>
      <h4>Latest reply</h4>
      {latest ? (
        <MessageResponse
          mode={latest.streaming ? 'streaming' : 'static'}
          components={{ img: () => null }}
        >
          {latest.text}
        </MessageResponse>
      ) : (
        <p>No reply this turn</p>
      )}
      {t.evidence && (
        <>
          <h4>Evidence</h4>
          <p className="whitespace-pre-wrap">{t.evidence}</p>
        </>
      )}
    </>
  )
}
function Steps({ task }: { task: Task }) {
  const tools = task.entries.filter((e) => e.kind === 'tool')
  return tools.length ? (
    tools.map((tool, i) => (
      <div className="compare-step" key={i}>
        <Terminal />
        <code>{commandLabel(tool.text)}</code>
        <small>
          {tool.toolState === 'output-error'
            ? 'Failed'
            : tool.toolState === 'input-available'
              ? 'Running'
              : tool.durationMs !== undefined
                ? tool.durationMs + ' ms'
                : 'Recorded'}
        </small>
      </div>
    ))
  ) : (
    <p>No steps recorded</p>
  )
}
function paths(t: Task) {
  return new Set(t.entries.filter((e) => e.kind === 'diff').map((e) => e.text))
}

export function CompareSessions({
  rows,
  select,
}: {
  rows: Task[]
  select: (task: Task, tab?: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState('Results')
  const files = rows.map(paths)
  const overlap = rows[0].repo === rows[1].repo && [...files[0]].some((path) => files[1].has(path))
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Columns2 />
        Compare
      </Button>
      {open && (
        <Dialog title="Compare sessions" close={() => setOpen(false)}>
          <Tabs className="compare-sessions" value={tab} onValueChange={setTab}>
            <TabsList>
              {['Results', 'Steps', 'Files'].map((t) => (
                <TabsTrigger key={t} value={t}>
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value={tab} key={tab}>
              {tab === 'Files' && overlap && (
                <p className="col-span-full">Highlighted paths changed in both sessions.</p>
              )}
              {rows.map((t, i) => (
                <section key={t.id}>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setOpen(false)
                      select(
                        t,
                        tab === 'Files' ? 'Changes' : tab === 'Steps' ? 'Commands' : 'Transcript',
                      )
                    }}
                  >
                    <Portrait name={taskRole(t)} />
                    <span>
                      <small>
                        {sessionCode(t.id)} · {t.source} · {outcome(t)}
                      </small>
                      <strong>{t.title}</strong>
                      <small>
                        {t.repo} · {t.branch}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </Button>
                  {tab === 'Results' ? (
                    <Summary task={t} />
                  ) : tab === 'Steps' ? (
                    <Steps task={t} />
                  ) : files[i].size ? (
                    [...files[i]].map((path) => (
                      <code
                        className="compare-path"
                        data-shared={overlap && files[1 - i].has(path)}
                        key={path}
                      >
                        {path}
                      </code>
                    ))
                  ) : (
                    <p>No patch recorded</p>
                  )}
                </section>
              ))}
            </TabsContent>
          </Tabs>
        </Dialog>
      )}
    </>
  )
}
