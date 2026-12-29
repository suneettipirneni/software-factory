import { sessionCode } from '../../shared/sessionCode.ts'
import { taskRole } from '../tasks/identity.ts'
import { useReducer } from 'react'
import { compare, comparePaths } from './sessionComparison'
import { Input } from '@/components/ui/input'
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
function Steps({ task, query, focused }: { task: Task; query: string; focused: boolean }) {
  const tools = task.entries.filter(
    (e) =>
      e.kind === 'tool' &&
      (!focused || e.toolState === 'output-error') &&
      e.text.toLowerCase().includes(query),
  )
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
    <p>{query || focused ? 'No matching steps' : 'No steps recorded'}</p>
  )
}
export function CompareSessions({
  rows,
  select,
}: {
  rows: Task[]
  select: (task: Task, tab?: string) => void
}) {
  const [state, dispatch] = useReducer(compare, { tab: 'Closed' })
  const { tab } = state
  const query = 'query' in state ? state.query.trim().toLowerCase() : ''
  const focused = 'focused' in state && state.focused
  const { files, shared } =
    tab === 'Files' ? comparePaths(rows) : { files: [], shared: new Set<string>() }
  const visible = files.map((paths) =>
    paths.filter((path) => (!focused || shared.has(path)) && path.toLowerCase().includes(query)),
  )
  const close = () => dispatch({ type: 'close' })
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'open' })}>
        <Columns2 />
        Compare
      </Button>
      {tab !== 'Closed' && (
        <Dialog title="Compare sessions" close={close}>
          <Tabs
            className="compare-sessions"
            value={tab}
            onValueChange={(value) => dispatch({ type: 'tab', value })}
          >
            <TabsList>
              {['Results', 'Steps', 'Files'].map((t) => (
                <TabsTrigger key={t} value={t}>
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value={tab} key={tab}>
              {'query' in state && (
                <div className="col-span-full flex flex-wrap items-center gap-2">
                  <Input
                    className="h-8 min-w-40 flex-1"
                    type="search"
                    aria-label={'Search ' + tab.toLowerCase()}
                    placeholder={tab === 'Files' ? 'Find a path…' : 'Find a command…'}
                    value={state.query}
                    onChange={(e) => dispatch({ type: 'search', query: e.target.value })}
                  />
                  {tab === 'Files' && rows[0].repo !== rows[1].repo ? (
                    <span>Different projects</span>
                  ) : (
                    <Button
                      variant={focused ? 'secondary' : 'outline'}
                      size="sm"
                      aria-pressed={focused}
                      onClick={() => dispatch({ type: 'focus' })}
                    >
                      {tab === 'Files' ? 'Shared paths · ' + shared.size : 'Failed only'}
                    </Button>
                  )}
                  {(focused || query) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => dispatch({ type: 'tab', value: tab })}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              )}
              {rows.map((t, i) => (
                <section key={t.id}>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      close()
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
                    <Steps task={t} query={query} focused={focused} />
                  ) : visible[i].length ? (
                    visible[i].map((path) => (
                      <code className="compare-path" data-shared={shared.has(path)} key={path}>
                        {path}
                      </code>
                    ))
                  ) : (
                    <p>{query || focused ? 'No matching paths' : 'No patch recorded'}</p>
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
