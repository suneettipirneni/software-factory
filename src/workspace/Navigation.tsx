import './chatRail.css'
import { connected } from './storage'
import { ChangingText } from '@/components/ui/changing-text'
import { useWorkspaceSignal } from './useWorkspaceHealth'
import { Fragment, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { usePanelRef } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import {
  LayoutGrid,
  PanelsTopLeft,
  House,
  Check,
  UsersRound,
  Target,
  Globe,
  FolderCode,
  GitPullRequest,
  GitCompare,
  MessagesSquare,
  BookOpen,
  Bot,
  ChartNoAxesColumn,
  ClipboardCheck,
  Database,
  Layers,
  History,
  Settings,
  Zap,
  Activity,
  Network,
  Files,
  TriangleAlert,
  SquareCheck,
  PanelLeft,
  PanelLeftClose,
  Monitor,
  Terminal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Menu } from '@/ui'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
export const primary = {
  Welcome: House,
  'Factory floor': Layers,
  Sessions: SquareCheck,
  Goals: Target,
  Board: PanelsTopLeft,
  'Needs review': ClipboardCheck,
  Team: MessagesSquare,
  Codebase: FolderCode,
  Browser: Globe,
  'Working tree': GitCompare,
  GitHub: GitPullRequest,
  Activity,
  Map: Network,
  Reports: Files,
}
export const manage = {
  Agents: Bot,
  Teams: UsersRound,
  Playbooks: BookOpen,
  Knowledge: Database,
  Automations: Zap,
  Insights: ChartNoAxesColumn,
  Commands: Terminal,
  Friction: TriangleAlert,
  History,
}
export const pages = { ...primary, ...manage }
export type View = keyof typeof pages
type Nav = { view: View; navigate: (page: View) => void; open: (s: string) => void }
const groups = [
  [
    'Workspace',
    [
      'Team',
      ...(connected ? ['Board' as const] : []),
      'Goals',
      'Sessions',
      'Needs review',
      'Factory floor',
      ...(connected ? ['Welcome' as const] : []),
    ],
  ],
  [
    'Operations',
    [
      'Codebase',
      'Browser',
      'Working tree',
      'GitHub',
      'Activity',
      'Map',
      'Reports',
      'Commands',
      'History',
    ],
  ],
  [
    'Resources',
    ['Agents', 'Teams', 'Playbooks', 'Knowledge', 'Automations', 'Insights', 'Friction'],
  ],
] as const
const pins: Partial<Record<View, string>> = {
  Team: 'Chat',
  Board: 'Board',
  Goals: 'Goals',
  Sessions: 'Sessions',
  'Needs review': 'Review',
}

function ViewPicker({
  navigate,
  view,
  counts,
}: Pick<Nav, 'navigate' | 'view'> & { counts: Partial<Record<View, number>> }) {
  return (
    <div className="rail-views" data-active={!pins[view]}>
      <Menu
        icon
        label="Views"
        trigger={
          <>
            <LayoutGrid />
            <span>Views</span>
          </>
        }
      >
        {groups.map(([section, names]) => (
          <Fragment key={section}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {section}
            </DropdownMenuLabel>
            {names
              .filter((name) => !pins[name])
              .map((name) => {
                const Icon = pages[name]
                return (
                  <DropdownMenuItem
                    key={name}
                    title={name}
                    aria-current={name === view ? 'page' : undefined}
                    onSelect={() => navigate(name)}
                  >
                    <Icon />
                    {name}
                    {counts[name] ? (
                      <span className="ml-auto text-muted-foreground">{counts[name]}</span>
                    ) : null}
                    {name === view && <Check className="ml-auto text-primary" />}
                  </DropdownMenuItem>
                )
              })}
          </Fragment>
        ))}
      </Menu>
    </div>
  )
}
export function Navigation({
  view,
  navigate,
  open,
  counts,
  workspace,
  children,
  focused,
}: Nav & {
  children: ReactNode
  focused: boolean
  counts: Partial<Record<View, number>>
  workspace?: string
}) {
  const health = useWorkspaceSignal()
  const folder = workspace?.split('/').pop() || 'Offline mode'
  const status = workspace ? health.label : 'Simulation only'
  const panel = usePanelRef()
  const frame = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const current = indicator.current
    const from = previous.current
    previous.current = current?.parentElement ?? null
    if (
      !current ||
      !from?.isConnected ||
      !current.closest('[data-motion="on"]') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    // Both buttons remain mounted in the same scroll container. Measure after
    // layout so scrolling the rail never changes the travel distance.
    const dy = from.getBoundingClientRect().top - current.getBoundingClientRect().top
    if (!dy) return
    const slide = current.animate([{ translate: '0 ' + dy + 'px' }, { translate: '0 0' }], {
      duration: 210,
      easing: 'cubic-bezier(0.22,0.8,0.2,1)',
    })
    return () => slide.cancel()
  }, [view])
  const [saved, setSaved] = useState(() => {
    try {
      const width = Number(localStorage.getItem('factory.sidebarWidth'))
      return {
        width: width >= 164 && width <= 324 ? width : 182,
        collapsed: localStorage.getItem('factory.navigation') !== 'full',
      }
    } catch {
      return { width: 182, collapsed: true }
    }
  })
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:760px)').matches)
  useLayoutEffect(() => {
    const media = matchMedia('(max-width:760px)')
    const update = () => setMobile(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const [tablet, adapt] = useState(() => matchMedia('(max-width:1020px)').matches)
  const collapsed = saved.collapsed || tablet || focused
  const labels = !collapsed
  useLayoutEffect(() => {
    const media = matchMedia('(max-width:1020px)')
    const update = () => adapt(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  function animate(on: boolean) {
    if (frame.current) frame.current.dataset.animate = String(on)
  }
  useLayoutEffect(() => {
    animate(true)
    if (collapsed) panel.current?.collapse()
    else panel.current?.resize(saved.width)
  }, [collapsed, panel, saved.width])
  function remember(width: number, hidden: boolean) {
    const next = { width: hidden ? saved.width : Math.round(width), collapsed: hidden }
    try {
      localStorage.setItem('factory.sidebarWidth', String(next.width))
      localStorage.setItem('factory.navigation', hidden ? 'compact' : 'full')
    } catch {}
    adapt(false)
    setSaved(next)
  }
  function toggle() {
    if (focused) return
    remember(saved.width, labels)
  }
  const initial = useRef(collapsed ? 72 : saved.width)
  return (
    <ResizablePanelGroup
      className="shell-group"
      elementRef={frame}
      orientation="horizontal"
      onLayoutChanged={(_, meta) => {
        if (meta.isUserInteraction && panel.current && !focused) {
          remember(panel.current.getSize().inPixels, panel.current.isCollapsed())
        }
      }}
    >
      <ResizablePanel
        id="navigation"
        className="navigation-pane"
        panelRef={panel}
        defaultSize={initial.current}
        minSize={164}
        maxSize={324}
        groupResizeBehavior="preserve-pixel-size"
        collapsible
        collapsedSize={72}
      >
        {!mobile && (
          <nav className={'rail' + (labels ? ' named' : ' chat-rail')} aria-label="Workspace">
            <Button
              variant="ghost"
              className="logo"
              aria-label="Factory · Toggle navigation labels"
              aria-expanded={labels}
              disabled={focused}
              title="Toggle navigation labels"
              onClick={toggle}
            >
              <img src="/factory.svg" width="26" height="26" alt="" />
              <span>Factory</span>
              <PanelLeftClose />
            </Button>
            <div className="rail-links">
              {(labels ? groups : groups.slice(0, 1)).map(([section, items]) => (
                <div key={section} className="nav-group">
                  <h3>{section}</h3>
                  {items
                    .filter((name) => labels || pins[name])
                    .map((name) => {
                      const Icon = pages[name]
                      return (
                        <Tooltip key={name}>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={name}
                              aria-current={view === name ? 'page' : undefined}
                              onClick={() => navigate(name)}
                            >
                              {view === name && (
                                <b ref={indicator} aria-hidden="true" className="rail-highlight" />
                              )}
                              <Icon />
                              <span>
                                {labels ? (name === 'Team' ? 'Team chat' : name) : pins[name]}
                              </span>
                              {!!counts[name] && (
                                <small>
                                  {' '}
                                  <ChangingText>{counts[name] ?? 0}</ChangingText>
                                </small>
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="right">
                            {name === 'Team' ? 'Team chat' : name}
                          </TooltipContent>
                        </Tooltip>
                      )
                    })}
                </div>
              ))}
              {!labels && <ViewPicker navigate={navigate} view={view} counts={counts} />}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Settings"
              title="Settings"
              onClick={() => open('Settings')}
            >
              <Settings />
              <span>Settings</span>
            </Button>
            <Button
              className="local-info"
              data-health={health.tone}
              aria-label={folder + ' ' + status + ' · Workspace details'}
              variant="ghost"
              title="Workspace details"
              onClick={() => open('Workspace')}
            >
              {health.tone === 'normal' ? <Monitor /> : <TriangleAlert />}
              <span>
                {folder}
                <small>
                  {' '}
                  <ChangingText>{status}</ChangingText>
                </small>
              </span>
              <i data-connected={!!workspace} />
            </Button>
          </nav>
        )}
      </ResizablePanel>
      <ResizableHandle
        aria-label="Resize navigation"
        className="sidebar-grip"
        disabled={focused}
        title="Resize navigation · Double-click to reset"
        onPointerDown={() => animate(false)}
        onKeyDown={() => animate(true)}
        onDoubleClick={() => {
          if (!focused) {
            animate(true)
            remember(182, false)
            panel.current?.resize(182)
          }
        }}
      />
      <ResizablePanel className="workspace-pane" id="workbench" minSize={mobile ? 0 : 520}>
        {children}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
export function MobileMenu({ navigate, open, view }: Nav) {
  const health = useWorkspaceSignal()
  return (
    <div className="mobile-nav">
      <Menu label="Open navigation" icon trigger={<PanelLeft />}>
        {groups.map(([section, items]) => (
          <Fragment key={section}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {section}
            </DropdownMenuLabel>
            {items.map((name) => {
              const Icon = pages[name]
              return (
                <DropdownMenuItem
                  key={name}
                  title={name}
                  aria-current={view === name ? 'page' : undefined}
                  onSelect={() => navigate(name)}
                >
                  <Icon />
                  {name === 'Team' ? 'Team chat' : name}
                  {view === name && <Check className="ml-auto text-primary" />}
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
          </Fragment>
        ))}
        <DropdownMenuItem title="Workspace details" onSelect={() => open('Workspace')}>
          {health.tone === 'normal' ? <Monitor /> : <TriangleAlert />}
          Workspace details{health.tone === 'normal' ? '' : ' · ' + health.label}
        </DropdownMenuItem>
        <DropdownMenuItem title="Settings" onSelect={() => open('Settings')}>
          <Settings />
          Settings
        </DropdownMenuItem>
      </Menu>
    </div>
  )
}
