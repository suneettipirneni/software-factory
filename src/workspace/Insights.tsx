import { sessionCode } from '../../shared/sessionCode.ts'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { useState } from 'react'
import './insights.css'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts'
import { ArrowUpRight, Download, RotateCcw } from 'lucide-react'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Choice } from '../ui'
import { colors, type Task } from '../tasks/types'
import { outcome } from '../tasks/display'
import { clock } from '../tasks/activity'
import { RecurringFailures } from './RecurringFailures'
import { stages, summarize, totals, downloadSummary } from './insightData'

const metricLabels = ['Sessions', 'Commands', 'Failed commands', 'Edited files']
const focusOptions = ['All outcomes', 'Flagged', 'Approved', 'Awaiting review', 'Missing evidence']
type Props = { tasks: Task[]; show?: (task: Task, tab?: string) => void }

export default function Insights({ tasks, show }: Props) {
  const [period, periodChange] = useState('All time')
  const [source, filter] = useState('All sources')
  const [focus, select] = useState(focusOptions[0])
  const [narrow, setNarrow] = useState(false)
  const [metric, measure] = useState(metricLabels[0])
  const [agent, pick] = useState('')
  const [stage, drill] = useState('')
  const [limit, more] = useState(12)
  function clear() {
    periodChange('All time')
    measure(metricLabels[0])
    filter('All sources')
    select(focusOptions[0])
    drill('')
    pick('')
    more(12)
  }
  const population = tasks
    .filter(
      (t) =>
        period === 'All time' ||
        (t.createdAt || t.startedAt || 0) >= Date.now() - parseInt(period) * 86400000,
    )
    .filter((t) => source === 'All sources' || t.source === source)
    .map(summarize)
    .filter((row) => {
      if (focus === 'Flagged') return row.flagged
      if (focus === 'Approved') return row.decision === 'Approved'
      if (focus === 'Awaiting review') return row.stage === 'Review'
      if (focus === 'Missing evidence') return row.stage === 'Review' && !row.evidence
      return true
    })
  const groups = totals(population)
  const selectedAgent = groups.some((row) => row.name === agent) ? agent : ''
  const cohort = population.filter((row) => !selectedAgent || row.agent === selectedAgent)
  const data = stages.map((name) => {
    const group = cohort.filter((row) => row.stage === name)
    const value = group.reduce(
      (sum, row) =>
        sum +
        (metric === 'Commands'
          ? row.commands
          : metric === 'Failed commands'
            ? row.failedCommands
            : metric === 'Edited files'
              ? row.files
              : 1),
      0,
    )
    return { stage: name, value, fill: colors[name], opacity: stage && stage !== name ? 0.38 : 1 }
  })
  const rows = cohort.filter((row) => !stage || row.stage === stage)
  const durations = rows
    .filter((r) => r.seconds > 0 && r.stage !== 'Queued')
    .map((r) => r.seconds)
    .sort((a, b) => a - b)
  const quantile = (p: number) =>
    durations.length ? clock(durations[Math.ceil(p * durations.length) - 1]) : '—'
  const count = rows.reduce((n, r) => n + r.commands, 0)
  const checks = rows.reduce((n, r) => n + r.checks, 0)
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return (
    <WorkspacePage className="insights stack [&>*]:shrink-0">
      <WorkspaceToolbar>
        <h2 className="mr-auto">Delivery insights</h2>
        <div className="w-40">
          <Choice
            label="Time window"
            value={period}
            options={['All time', '7 days', '30 days', '90 days']}
            onChange={periodChange}
          />
        </div>
      </WorkspaceToolbar>
      <div className="impact">
        <div>
          Median duration<strong>{quantile(0.5)}</strong>
          <small>P90 · {quantile(0.9)}</small>
        </div>
        <div>
          Commands<strong>{count}</strong>
          <small>{rows.reduce((n, r) => n + r.failedCommands, 0)} failures</small>
        </div>
        <div>
          Verified checks
          <strong>
            {checks
              ? Math.round((100 * rows.reduce((n, r) => n + r.verified, 0)) / checks) + '%'
              : '—'}
          </strong>
          <small>{checks} acceptance criteria</small>
        </div>
        <div>
          Awaiting review<strong>{rows.filter((r) => r.stage === 'Review').length}</strong>
          <small>
            {rows.filter((r) => r.stage === 'Review' && !r.evidence).length} missing evidence
          </small>
        </div>
      </div>
      {period !== 'All time' && <p>Only sessions with a recorded start date are included.</p>}
      <div className="metric-filters flex flex-wrap items-center gap-2">
        <div className="w-36">
          <Choice
            label="Session source"
            value={source}
            options={['All sources', 'Codex', 'Local', 'Demo', 'Transcript']}
            onChange={(value) => {
              filter(value)
              pick('')
              drill('')
            }}
          />
        </div>
        <div className="w-44">
          <Choice
            label="Outcome"
            value={focus}
            options={focusOptions}
            onChange={(value) => {
              select(value)
              pick('')
              drill('')
            }}
          />
        </div>
        <Button size="sm" variant="ghost" onClick={clear}>
          <RotateCcw data-icon="inline-start" />
          Reset
        </Button>
        <Button
          variant="outline"
          className="ml-auto"
          disabled={!rows.length}
          onClick={() => downloadSummary(rows)}
        >
          <Download data-icon="inline-start" />
          Export {rows.length}
        </Button>
      </div>
      <RecurringFailures
        tasks={rows.filter((row) => row.failedCommands).map((row) => byId.get(row.id)!)}
        show={show}
      />
      <Card>
        <CardHeader>
          <CardTitle>Project activity{selectedAgent ? ' · ' + selectedAgent : ''}</CardTitle>
          <CardDescription>
            {cohort.length} sessions · {cohort.filter((r) => r.source === 'Codex').length} Codex ·{' '}
            {cohort.filter((r) => r.decision === 'Approved').length} approved ·{' '}
            {cohort.filter((r) => r.flagged).length} flagged
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ToggleGroup
            aria-label="Chart metric"
            variant="outline"
            type="single"
            className="flex-wrap"
            value={metric}
            onValueChange={(value) => value && measure(value)}
          >
            {metricLabels.map((label) => (
              <ToggleGroupItem key={label} value={label}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ChartContainer
            onChartResize={(width) => setNarrow(width < 450)}
            className="h-48 w-full"
            config={{ value: { label: metric } }}
          >
            <BarChart data={data} layout={narrow ? 'vertical' : 'horizontal'}>
              <CartesianGrid horizontal={!narrow} vertical={narrow} />
              {narrow ? (
                <>
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    height={20}
                  />
                  <YAxis
                    type="category"
                    dataKey="stage"
                    interval={0}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                  />
                </>
              ) : (
                <>
                  <XAxis dataKey="stage" tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} width={28} />
                </>
              )}
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar
                radius={narrow ? [0, 4, 4, 0] : [5, 5, 0, 0]}
                dataKey="value"
                maxBarSize={64}
                isAnimationActive={false}
                cursor="pointer"
                onClick={(_, index) => {
                  const name = data[index].stage
                  drill(stage === name ? '' : name)
                }}
              />
            </BarChart>
          </ChartContainer>
          <CardDescription>
            {focus === 'Flagged'
              ? 'Includes unsuccessful turns, command errors and requested changes.'
              : metric === 'Edited files'
                ? 'Each path counts once per session.'
                : 'Select a stage or agent to inspect its sessions.'}
          </CardDescription>
        </CardContent>
      </Card>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              'Agent',
              'Sessions',
              'Approved',
              'Flagged',
              'Time',
              'Commands',
              'Errors',
              'File edits',
            ].map((label) => (
              <TableHead key={label}>{label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((row) => (
            <TableRow
              key={row.name}
              data-state={row.name === selectedAgent ? 'selected' : undefined}
            >
              <TableCell>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-pressed={row.name === selectedAgent}
                  onClick={() => {
                    pick(row.name === selectedAgent ? '' : row.name)
                    drill('')
                  }}
                >
                  {row.name}
                </Button>
              </TableCell>
              {[
                row.sessions,
                row.approved,
                row.flagged,
                clock(row.seconds),
                row.commands,
                row.errors,
                row.edits,
              ].map((n, i) => (
                <TableCell key={i} className="tabular-nums">
                  {n}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="mr-auto">
          Sessions <Badge variant="secondary">{rows.length}</Badge>
        </h3>
        <div className="w-40">
          <Choice
            label="Filter stage"
            value={stage || 'All stages'}
            options={['All stages', ...stages]}
            onChange={(value) => drill(value === 'All stages' ? '' : value)}
          />
        </div>
      </div>
      {!rows.length ? (
        <Empty>
          <EmptyTitle>No matching sessions</EmptyTitle>
          <Button variant="outline" onClick={clear}>
            Clear filters
          </Button>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {['Session', 'Source', 'Status', 'Evidence', 'Checks', 'Errors'].map((title) => (
                <TableHead key={title}>{title}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, limit).map((row) => {
              const task = byId.get(row.id)!
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    {show ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => show(task, row.failedCommands ? 'Commands' : 'Review')}
                      >
                        <span className="max-w-60 truncate">
                          {sessionCode(row.id)} · {row.title}
                        </span>
                        <ArrowUpRight data-icon="inline-end" />
                      </Button>
                    ) : (
                      row.title
                    )}
                  </TableCell>
                  <TableCell>{row.source}</TableCell>
                  <TableCell>{outcome(task)}</TableCell>
                  <TableCell>{row.evidence ? 'Recorded' : '—'}</TableCell>
                  <TableCell>
                    {row.verified}/{row.checks}
                  </TableCell>
                  <TableCell>{row.failedCommands}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      {rows.length > limit && (
        <Button variant="outline" onClick={() => more(limit + 20)}>
          Show more sessions
        </Button>
      )}
    </WorkspacePage>
  )
}
