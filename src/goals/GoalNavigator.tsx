import type { Delivery } from './deliveryList'
import { GitMerge, GitCompare, CheckCircle2 } from 'lucide-react'
import type { Task } from '../tasks/types'
import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bug,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  CirclePause,
  CircleStop,
  ClipboardCheck,
  Gauge,
  LoaderCircle,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/use-mobile'
import { Input } from '@/components/ui/input'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { goalPhase, waitingQuestion, type Goal } from '../../shared/loops'
import { kits } from './GoalKits'
import './goalNavigator.css'

type Kit = (typeof kits)[number]
type Templates = { disabled: boolean; create: (kit: Kit) => void }
const presets = {
  'Release audit': { icon: ShieldCheck, label: 'Release audit', color: 'text-emerald-300' },
  'Reproduce a regression': { icon: Bug, label: 'Regression', color: 'text-orange-300' },
  'Performance investigation': { icon: Gauge, label: 'Performance', color: 'text-sky-300' },
}
export function GoalTemplates({ disabled, create }: Templates) {
  const mobile = useIsMobile()
  return (
    <div className="goal-presets">
      {kits.map((kit) => {
        const { icon: Icon, label, color } = presets[kit.title]
        return (
          <Tooltip key={kit.title} delayDuration={340}>
            <TooltipTrigger asChild>
              <Button
                className="goal-preset group"
                variant="ghost"
                size="sm"
                aria-label={kit.title}
                disabled={disabled}
                onClick={() => create(kit)}
              >
                <Icon className={'size-4 ' + color} />
                <span>{label}</span>
                <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
              </Button>
            </TooltipTrigger>
            <TooltipContent
              side={mobile ? 'top' : 'right'}
              collisionPadding={8}
              sideOffset={8}
              showArrow={false}
              className="grid max-w-64 gap-1.5 border bg-popover p-3 text-popover-foreground shadow-xl"
            >
              <strong>{kit.title}</strong>
              <span className="text-muted-foreground">{kit.instructions}</span>
              <span className="grid gap-1 border-t pt-2">
                {kit.checks.map((check, i) => (
                  <span key={check} className="flex gap-2">
                    <span className="font-mono text-primary">{i + 1}</span>
                    {check}
                  </span>
                ))}
              </span>
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
function status(goal: Goal, tasks: Task[]) {
  const phase = goalPhase(goal)
  if (waitingQuestion(goal)) return [CircleAlert, 'Answer needed', 'text-amber-300'] as const
  switch (phase) {
    case 'working':
      return [LoaderCircle, 'Running', 'text-sky-300 motion-safe:animate-spin'] as const
    case 'ready':
      return [CircleDashed, 'Preparing', 'text-sky-300'] as const
    case 'review': {
      const final = goal.steps.at(-1)
      if (
        final &&
        tasks.some(
          (t) =>
            t.id === final.id &&
            t.job === final.job &&
            t.repo === goal.repo &&
            t.goal === goal.id &&
            t.decision === 'Approved',
        )
      )
        return [ShieldCheck, 'Approved', 'text-emerald-300'] as const
      return [ClipboardCheck, 'Review', 'text-emerald-300'] as const
    }
    case 'approval':
      return [ClipboardCheck, 'Approval', 'text-amber-300'] as const
    case 'paused':
    case 'pausing':
      return [
        CirclePause,
        goal.stall ? 'Stalled' : phase === 'paused' ? 'Paused' : 'Pausing',
        'text-amber-300',
      ] as const
    case 'blocked':
    case 'exhausted':
      return [
        CircleAlert,
        phase === 'blocked' ? 'Blocked' : 'Cycle limit',
        'text-amber-300',
      ] as const
    case 'recovering':
      return [LoaderCircle, 'Recovering', 'text-sky-300 motion-safe:animate-spin'] as const
    case 'stopped':
      return [CircleStop, 'Stopped', 'text-muted-foreground'] as const
  }
}

type Filter = { phase: 'closed' } | { phase: 'searching'; text: string }
export function GoalNavigator({
  tasks,
  goals,
  selected,
  landing,
  pick,
  ...templates
}: Templates & {
  tasks: Task[]
  goals: Delivery[]
  selected?: string
  landing?: { count: number; selected: boolean; open: () => void }
  pick: (id: string) => void
}) {
  const [expanded, expand] = useState(false)
  const switcher = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState<Filter>({ phase: 'closed' })
  const toggle = useRef<HTMLButtonElement>(null)
  const term = filter.phase === 'searching' ? filter.text.trim().toLowerCase() : ''
  const rows = goals
    .map((row) => {
      if (row.kind === 'team') {
        const { goal } = row
        const [Icon, label, tone] = status(goal, tasks)
        return {
          row,
          Icon,
          label,
          tone,
          details: 'Cycle ' + goal.cycle + '/' + (goal.budget ?? '∞'),
          search: goal.repo,
        }
      }
      const { ticket, label, priority } = row
      const [Icon, tone] =
        priority === 0
          ? ([CircleAlert, 'text-amber-300'] as const)
          : ticket.phase === 'paused'
            ? ([CirclePause, 'text-muted-foreground'] as const)
            : ticket.phase === 'landed'
              ? ([CheckCircle2, 'text-emerald-300'] as const)
              : ticket.phase === 'queued'
                ? ([GitMerge, 'text-primary'] as const)
                : ticket.phase === 'building' || ticket.phase === 'researching'
                  ? ([LoaderCircle, 'text-sky-300 motion-safe:animate-spin'] as const)
                  : ([GitCompare, 'text-muted-foreground'] as const)
      return {
        row,
        Icon,
        label,
        tone,
        details: '',
        search: [ticket.claim, ...ticket.sources, ticket.verify].join(' '),
      }
    })
    .filter(({ row, label, search }) =>
      [row.title, label, search].some((s) => s.toLowerCase().includes(term)),
    )
  function choose(action: () => void) {
    if (expanded) {
      expand(false)
      setFilter({ phase: 'closed' })
      switcher.current?.focus()
    }
    action()
  }
  function close() {
    setFilter({ phase: 'closed' })
    toggle.current?.focus()
  }
  return (
    <aside
      aria-label="Delivery navigator"
      className="goal-nav scroll-fade-y"
      data-expanded={expanded}
    >
      <button
        ref={switcher}

        type="button"
        className="goal-switch"
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <span className="sr-only">Switch goal</span>
        <span>
          {goals.length} {goals.length === 1 ? 'goal' : 'goals'}
        </span>
        <strong className="truncate">
          {landing?.selected ? 'Landing queue' : goals.find((item) => item.id === selected)?.title}
        </strong>
        <ChevronDown size={15} />
      </button>
      <div className="goal-nav-title">
        Goals <span className="font-mono tracking-normal">{goals.length}</span>
        <Button
          ref={toggle}
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-expanded={filter.phase === 'searching'}
          aria-label={filter.phase === 'closed' ? 'Find a goal' : 'Close goal search'}
          onClick={() =>
            filter.phase === 'closed' ? setFilter({ phase: 'searching', text: '' }) : close()
          }
        >
          {filter.phase === 'closed' ? <Search /> : <X />}
        </Button>
      </div>
      {filter.phase === 'searching' && (
        <Input
          autoFocus
          className="mb-1 h-7 text-xs"
          aria-label="Filter goals"
          placeholder="Title, project or status"
          value={filter.text}
          onChange={(e) => setFilter({ phase: 'searching', text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
            if (e.key === 'Enter' && rows.length === 1) {
              choose(() => pick(rows[0].row.id))
              if (!expanded) close()
            }
          }}
        />
      )}
      <nav aria-label="Goals" className="goal-links">
        {rows.map(({ row, Icon, label, tone, details }) => (
          <Button
            key={row.id}
            variant="ghost"
            aria-current={row.id === selected ? 'page' : undefined}
            title={row.title + ' · ' + label}
            onClick={() => choose(() => pick(row.id))}
          >
            <Icon className={'size-4 ' + tone} />
            <span className="grid min-w-0 gap-0.5">
              <span className="line-clamp-2 wrap-anywhere">{row.title}</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {label}
                {details && ' · ' + details}
              </span>
            </span>
          </Button>
        ))}
        {!rows.length && (
          <span role="status" className="p-2 text-xs text-muted-foreground">
            No matching goals
          </span>
        )}
      </nav>
      {landing && (
        <div className="goal-presets goal-queue">
          <Button
            variant="ghost"
            className="goal-preset"
            aria-current={landing.selected ? 'page' : undefined}
            onClick={() => choose(landing.open)}
          >
            <GitMerge className="text-primary" />
            Landing queue
            <span className="ml-auto tabular-nums text-muted-foreground">{landing.count}</span>
          </Button>
        </div>
      )}
      <Collapsible defaultOpen className="goal-templates">
        <CollapsibleTrigger className="goal-nav-title group">
          Templates{' '}
          <ChevronDown className="ml-auto size-3.5 -rotate-90 transition-transform group-data-[state=open]:rotate-0" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <GoalTemplates {...templates} create={(kit) => choose(() => templates.create(kit))} />
        </CollapsibleContent>
      </Collapsible>
    </aside>
  )
}
