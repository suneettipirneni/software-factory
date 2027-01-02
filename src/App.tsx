import { ModelCatalog, useModelCatalog } from './workspace/inheritedModel'
import { BoardProvider } from './board/useBoard'
import { ProjectWork } from './production/ProjectWork'
import { useProduction } from './production/useProduction'
import { reviewItems } from './production/reviews'
import type { Signal } from './production/Forms'
import { goalStations } from './floor/goalStations'
import { useCodexProfile } from './workspace/useCodexProfile'
import { NewWork } from './workspace/NewWork'
import { sessionBrief } from './goals/sessionBrief'
import type { TranscriptJump } from './team/transcriptJump'
import { ChangingText } from '@/components/ui/changing-text'
import type { CiTopic } from '../shared/ciTopic'
import type { GitHubTopic } from '../shared/githubTopic'
import type { BranchTopic } from '../shared/branchTopic'
import { StorageWarning } from './workspace/WorkspaceStorage'
import { useHealthChecks } from './workspace/useWorkspaceHealth'
import { sessionCode } from '../shared/sessionCode.ts'
import { SaveRecoveryDialog } from './workspace/SaveRecoveryDialog'
import { comparisonThreads } from './team/comparisonThreads'
import { defaultFilter } from 'cmdk'
import { roomNames } from './team/RoomTools'
import { directChannel } from './team/directChat'
import { TeamInbox, useInbox } from './team/Inbox'
import { buildFeed, threadOf } from './team/feed'
import { sourceState } from './team/delegate'
import { rememberCheckout, showWelcome } from './workspace/recentCheckouts'
import {
  workspaceId,
  restoringWorkspace,
  headers,
  connected,
  treeLanding,
  teamLanding,
  repairLanding,
  discussionLanding,
} from './workspace/storage'
import { GitBranch } from 'lucide-react'
import { useLayout, DeskControls } from './workspace/DeskControls'
import './workspace/control.css'
import './workspace/density.css'
import type { SessionView } from '../shared/contracts'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search, Bell, ChevronRight, Target } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PaneBoundary } from './workspace/PaneBoundary'
import {
  CommandDialog,
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
  CommandEmpty,
} from '@/components/ui/command'
import { useChatBrowser } from './workspace/useChatBrowser'
import { useTeam } from './team/useTeam'
import { SplitView } from './workspace/SplitView'
import { Overview } from './tasks/Overview'
import { agentRole } from './tasks/identity'
import { useFriction } from './workspace/useFriction'
import type { Skin } from './floor/world'
import type { Zone } from './floor/Floor'
import { stored, persist } from './workspace/storage'
import { Projects } from './tasks/Projects'
import { Floor } from './floor/Floor'
import { useTasks } from './tasks/useTasks'
import { useConnection } from './tasks/codex'
import { Navigation, MobileMenu, pages, primary, manage, type View } from './workspace/Navigation'
import { useLibrary, type Draft } from './workspace/library'
import type { Task } from './tasks/types'
import { teamSessions, onPage, sessionText } from './tasks/teamSessions'
const CheckoutPicker = lazy(() =>
  import('./workspace/CheckoutPicker').then((m) => ({ default: m.CheckoutPicker })),
)
const WorkspaceInfo = lazy(() =>
  import('./workspace/WorkspaceInfo').then((m) => ({ default: m.WorkspaceInfo })),
)
const Welcome = lazy(() => import('./workspace/Welcome').then((m) => ({ default: m.Welcome })))
const WorkspaceSettings = lazy(() =>
  import('./workspace/Settings').then((m) => ({ default: m.Settings })),
)
const NewTask = lazy(() => import('./tasks/NewTask').then((m) => ({ default: m.NewTask })))
const ProjectFixes = lazy(() => import('./team/ProjectFixes'))
const TeamInspector = lazy(() =>
  import('./tasks/TeamSession').then((m) => ({ default: m.TeamInspector })),
)
const TaskList = lazy(() => import('./tasks/TaskList').then((m) => ({ default: m.TaskList })))
const BoardView = lazy(() => import('./board/BoardView').then((m) => ({ default: m.BoardView })))
const Team = lazy(() => import('./team/Team').then((m) => ({ default: m.Team })))
const GoalComposer = lazy(() =>
  import('./goals/GoalComposer').then((m) => ({ default: m.GoalComposer })),
)
const Goals = lazy(() => import('./goals/Goals').then((m) => ({ default: m.Goals })))
const Teams = lazy(() => import('./goals/Teams').then((m) => ({ default: m.Teams })))
const LibraryView = lazy(() =>
  import('./workspace/LibraryView').then((m) => ({ default: m.LibraryView })),
)
const Operations = lazy(() =>
  import('./workspace/Operations').then((m) => ({ default: m.Operations })),
)
const WorkingTree = lazy(() =>
  import('./workspace/WorkingTree').then((m) => ({ default: m.WorkingTree })),
)
const PreviewBrowser = lazy(() =>
  import('./workspace/PreviewBrowser').then((m) => ({ default: m.PreviewBrowser })),
)
const GitHub = lazy(() => import('./workspace/GitHub').then((m) => ({ default: m.GitHub })))
const Reports = lazy(() => import('./workspace/Reports').then((m) => ({ default: m.Reports })))
const Friction = lazy(() => import('./workspace/Friction').then((m) => ({ default: m.Friction })))
const Inspector = lazy(() =>
  import('./transcript/Inspector').then((m) => ({ default: m.Inspector })),
)
const Codebase = lazy(() => import('./workspace/Codebase'))
const Insights = lazy(() => import('./workspace/Insights'))

// A room or person prefix must not select an unrelated action whose
// transcript happens to contain a mention, even if that action is first.
function workspaceMatch(value: string, query: string, keywords?: string[]) {
  const prefix = query[0]
  if (prefix === '#' || prefix === '@') {
    if (!value.startsWith(prefix)) return 0
    if (!query.slice(1).trim()) return 1
  }
  return defaultFilter(value, query, keywords)
}

export default function App() {
  const store = useTasks(),
    runner = useConnection()
  useHealthChecks(store.tasks.filter((t) => t.source === 'Codex' && t.following).length)
  const connection = runner.info
  const available =
    !!connection && connection.runnerStatus?.phase !== 'unavailable' && !runner.error
  const sendReviewNote =
    available && !store.control.busy && !store.control.goals.some((g) => g.status === 'running')
      ? store.sendReviewNote
      : undefined
  const demoActions: import('./transcript/CycleArtifacts').DemoActions = {
    approve: (task, proof) => store.approve(task, undefined, proof),
    send: sendReviewNote,
  }
  const team = useTeam(store)
  const desk = useLayout()
  const [discussion] = useState(() => {
    if (!discussionLanding) return
    const { root } = discussionLanding
    const roots = team.posts.filter((p) => p.id === root)
    const post = roots[0]
    if (roots.length === 1 && post?.branch && !post.parent && post.author === 'You')
      return {
        repo: post.repo,
        location: {
          channel: post.channel,
          parent: post.id,
          focus: post.id,
          fix: { id: discussionLanding.id },
        },
      }
  })
  useEffect(() => {
    if (discussionLanding && !discussion)
      toast.error('The original Team discussion is no longer available.')
  }, [discussion])
  const [repair, setRepair] = useState(repairLanding)
  const [view, setView] = useState<View>(() =>
    discussion || teamLanding
      ? 'Team'
      : repair
        ? 'Goals'
        : treeLanding
          ? 'Working tree'
          : connected && !restoringWorkspace && showWelcome()
            ? 'Welcome'
            : 'Team',
  )
  useEffect(() => {
    if (connected) rememberCheckout()
  }, [])
  useEffect(() => {
    document.title = view + ' · Software Factory'
  }, [view])
  const [preset, applyPreset] = useState<{ view: SessionView; key: string }>()
  const [modal, open] = useState('')
  // Keep the original trigger through Search → editor, until the last dialog closes.
  const searchOrigin = useRef<HTMLElement | null>(null)
  function searchWorkspace(opener: Element | null) {
    searchOrigin.current = opener instanceof HTMLElement ? opener : null
    open('Search')
  }
  useEffect(() => {
    if (modal || !searchOrigin.current) return
    const opener = searchOrigin.current
    // Radix keeps the outgoing focus scope mounted through its exit animation.
    function restore() {
      if (searchOrigin.current !== opener) return
      searchOrigin.current = null
      if (opener?.isConnected && document.activeElement === document.body)
        opener.focus({ preventScroll: true })
    }
    const closing = document.activeElement?.closest('[role="dialog"][data-state="closed"]')
    if (!closing) {
      restore()
      return
    }
    const observer = new MutationObserver(() => {
      if (closing.isConnected) return
      observer.disconnect()
      restore()
    })
    observer.observe(document.body, { childList: true })
    return () => observer.disconnect()
  }, [modal])
  const profile = useCodexProfile(
    modal === 'Settings' && !!connection && !runner.error,
    view === 'Team' && available,
  )
  const modelCatalog = useModelCatalog(
    available && connection
      ? JSON.stringify([connection.cwd, profile.state.attempt, profile.state.phase])
      : undefined,
  )
  const views =
    modal === 'Search'
      ? stored<SessionView[]>('sessionViews', []).filter((v) =>
          ['Sessions', 'Needs review', 'History'].includes(v.page),
        )
      : []
  const [draft, setDraft] = useState<Draft>({})
  const projectStorageKey =
    'factory.project.' + (connected ? headers['X-Factory-Root'] + '.' : '') + workspaceId
  const [repo, setRepo] = useState(() => {
    try {
      if (discussion) return discussion.repo
      if (repair || teamLanding) return 'All projects'
      return sessionStorage.getItem(projectStorageKey) || 'All projects'
    } catch {
      return 'All projects'
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem(projectStorageKey, repo)
    } catch {
      /* Private browsing */
    }
  }, [repo])
  const [filter, setFilter] = useState('All')
  const [wide, setWide] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [reviewQueue, setReviewQueue] = useState<number[]>()
  const [id, setId] = useState<number | { project: string; ticket: string }>()
  const [skin, setSkin] = useState<Skin>(() => stored<Skin[]>('preferences', [])[0] || 'Factory')
  const [jump, setJump] = useState<TranscriptJump>()
  const [initialTab, setTab] = useState('Transcript')
  const issues = useFriction(repo)
  const target = repo === 'All projects' ? connection?.project || 'Local project' : repo
  function changeSkin(value: Skin) {
    setSkin(value)
    persist('preferences', [value])
  }
  const [moving, setMoving] = useState(
    () => !matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const library = useLibrary(
    modal === 'New session' && draft.repo ? draft.repo : target,
    store,
    modelCatalog.models,
  )
  const project = useMemo(
    () => store.tasks.filter((t) => repo === 'All projects' || t.repo === repo),
    [store.tasks, repo],
  )
  const scopedConnection = available && connection?.project === target ? connection : undefined
  const goalConnection = connection?.project === target ? connection : undefined
  const localWriter = store.tasks.some(
    (task) =>
      task.repo === target &&
      task.source === 'Codex' &&
      task.following &&
      task.access === 'workspace-write',
  )
  const work = useProduction(goalConnection?.project, localWriter)
  const comparisons = work.desk.data?.tickets ?? []
  const teamRows = useMemo(
    () =>
      teamSessions(
        work.desk.data?.tickets ?? [],
        work.desk.project === target ? target : undefined,
      ),
    [work.desk.data, work.desk.project, target],
  )
  const currentTeam =
    typeof id === 'object' && id.project === target
      ? teamRows.find((row) => row.ticket.id === id.ticket)
      : undefined
  const decisions = useMemo(() => reviewItems(work.desk.data), [work.desk.data])
  const linkedComparisons = useMemo(
    () =>
      comparisonThreads(team.posts, work.desk.project, work.desk.data, decisions, team.boardRooms),
    [team.posts, work.desk.project, work.desk.data, decisions, team.boardRooms],
  )
  const inbox = useInbox(
    target,
    team.posts,
    project,
    store.control.goals,
    issues.items,
    linkedComparisons,
    discussion,
  )
  const rooms = modal === 'Search' ? roomNames(inbox.rows) : []
  const contacts =
    modal === 'Search' ? library.list('Agents').filter((a) => !a.repo || a.repo === target) : []
  function visitRoom(channel: string) {
    inbox.visit({ channel }, target)
    navigate('Team')
  }
  const viewFixes = connection?.project === target ? () => open('Project fixes') : undefined
  function discussTask(task: Task) {
    const rows =
      task.repo === target
        ? inbox.rows
        : buildFeed(task.repo, team.posts, store.tasks, store.control.goals)
    const source =
      rows.find((p) => p.work?.id === task.id) ??
      rows.find((p) => !p.issue && p.task === task.id) ??
      team.post({
        author: 'You',
        channel: 'engineering',
        repo: task.repo,
        task: task.id,
        body: task.title,
        assignment: true,
      })
    inbox.visit(threadOf(source), task.repo)
    if (target !== task.repo) setRepo(task.repo)
    navigate('Team')
  }
  const reviews = project.filter((t) => t.stage === 'Review')
  const due = reviews.filter((t) => !t.following && (!t.snooze || t.snooze <= Date.now()))
  const tasks =
    view === 'Needs review'
      ? reviews
      : project.filter((t) => (view === 'History' ? t.stage === 'Done' : t.stage !== 'Done'))
  const selected = store.tasks.find((t) => t.id === id)
  const browserChat = useChatBrowser(selected, connection?.project)
  const [returnView, returnTo] = useState<View>('Sessions')
  function toggleBrowser() {
    if (view === 'Browser' && !wide) setView(returnView)
    else {
      if (view !== 'Browser') returnTo(view)
      setWide(false)
      setView('Browser')
    }
  }
  const selectedSource =
    selected?.delegation &&
    sourceState(
      selected.delegation,
      selected.repo,
      target === selected.repo
        ? inbox.rows
        : buildFeed(selected.repo, team.posts, store.tasks, store.control.goals, issues.items),
      team.posts,
    )
  const PageIcon = pages[view]
  function close() {
    open('')
  }
  const [requestGoal, setRequestGoal] = useState<
    | { kind: 'session'; brief: NonNullable<ReturnType<typeof sessionBrief>> }
    | { kind: 'audit'; project: string; signal: Signal }
    | { kind: 'new'; project: string }
  >()
  const brief = requestGoal?.kind === 'session' ? requestGoal.brief : undefined
  const goalProject =
    requestGoal?.kind === 'session' ? requestGoal.brief.project : requestGoal?.project
  function planGoal(source?: ReturnType<typeof sessionBrief>) {
    if (!goalConnection || (source && source.project !== target)) return
    setRequestGoal(source ? { kind: 'session', brief: source } : { kind: 'new', project: target })
    open('Plan goal')
  }
  const decisionCount = due.length + decisions.length
  function openTicket(id: string) {
    navigate('Goals')
    chooseGoal(id)
  }
  function audit() {
    if (!goalConnection) return
    setRequestGoal({
      kind: 'audit',
      project: target,
      signal: {
        audit: true,
        title: 'Audit agent rules',
        source: 'AGENTS.md',
        claim:
          'Replace enforceable agent instructions with types, lint or regression tests. Verify five isolated mutations and list which tests catch them. Keep judgment calls and operator constraints.',
      },
    })
    open('Plan goal')
  }
  function openSession(ticket: string) {
    const row = teamRows.find((row) => row.ticket.id === ticket)
    if (!row) return openTicket(ticket)
    const room = linkedComparisons.roomByTicket.get(ticket)
    if (room && room.anchor.repo === target) {
      inbox.visit({ channel: room.anchor.channel })
      navigate('Team')
      return
    }
    const page = onPage(row, 'History') ? 'History' : 'Sessions'
    if (view !== page) navigate(page)
    setWide(false)
    close()
    setId({ ticket, project: row.repo })
  }
  const projectWork = {
    openSession,
    linkScope: (repo: string) =>
      connection?.project === repo && connection.checkoutId ? connection.checkoutId : repo,
    ...work,
    openTicket,
    audit,
    decisions,
    stations: goalStations(work.desk.data, decisions),
    openLanding: () => {
      navigate('Goals')
      work.visit('Landing')
    },
    openMemory: (scope?: 'personal' | 'project', id?: string) => {
      navigate('Knowledge')
      work.visit(scope === 'personal' ? 'GlobalMemory' : 'ProjectMemory', id)
    },
    openCheckouts: () => open('worktrees'),
    openSettings: () => open('Settings'),
    openSkills: () => {
      navigate('Knowledge')
      work.visit('Skills')
    },
    openTrials: (id?: string) => {
      navigate('Knowledge')
      work.visit('Trials', id)
    },
  }

  const [goalId, chooseGoal] = useState<string>()
  const [teamId, chooseTeam] = useState<string>()
  const [runVisit, visitRun] = useState(0)
  const [githubItem, inspectGitHub] = useState<GitHubTopic | CiTopic>()
  const [branchItem, inspectBranch] = useState<BranchTopic>()
  const [sourceRef, focusSource] = useState<string>()
  function navigate(page: View) {
    setRequestGoal(undefined)
    work.visit('Work')
    setRepair(undefined)
    inspectBranch(undefined)
    inspectGitHub(undefined)
    focusSource(undefined)
    issues.highlight(undefined)
    chooseTeam(undefined)
    chooseGoal(undefined)
    setWide(false)
    applyPreset(undefined)
    setReviewQueue(undefined)
    setView(page)
    setFilter('All')
    setExpanded(false)
    setId(undefined)
    close()
  }
  function show(task: Task, tab = 'Transcript', post?: TranscriptJump['post']) {
    setJump(post ? { post, job: task.job } : undefined)
    setWide(false)
    setTab(tab)
    if (repo !== 'All projects' && task.repo !== repo) setRepo(task.repo)
    setExpanded(false)
    setId(task.id)
    close()
  }
  function choose(stage: Zone) {
    setExpanded(false)
    if (stage === 'Friction') {
      navigate('Friction')
      return
    }
    const matches = tasks.filter((t) => t.stage === stage)
    if (matches.length === 1) show(matches[0])
    else {
      setId(undefined)
      setFilter((previous) => (previous === stage ? 'All' : stage))
    }
  }
  function start(data: Draft = {}) {
    setId(undefined)
    setDraft(data)
    open('New session')
  }
  function duplicate(t: Task) {
    start({
      repo: t.repo,
      title: t.title,
      profile: t.profile,
      profileId: t.profileId,
      references: t.references,
      referenceSource: t.id,
      delegation: t.source === 'Local' && t.stage === 'Queued' ? t.delegation : undefined,
      investigation: t.investigation,
      instructions: t.instructions ?? t.entries.find((e) => e.kind === 'user')?.text,
      queued: t.stage === 'Queued' && t.source === 'Local' ? t.id : undefined,
      playbook: t.playbook,
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      const shortcut = e.metaKey || e.ctrlKey
      const goalKey = shortcut && e.shiftKey && e.key.toLowerCase() === 'g'
      // A workspace shortcut must never replace a mounted editor or its source.
      if (
        shortcut &&
        (goalKey || ['k', 'n'].includes(e.key)) &&
        (modal || document.querySelector('[role="dialog"][data-state="open"]'))
      ) {
        e.preventDefault()
        return
      }
      if (goalKey && goalConnection) {
        e.preventDefault()
        planGoal()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        searchWorkspace(document.activeElement)
      }
      if (e.key === 'Escape' && !modal) {
        if (expanded) setExpanded(false)
        else if (wide) setWide(false)
        else setId(undefined)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
        e.preventDefault()
        start()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, expanded, wide, goalConnection, target])
  useEffect(() => {
    if (store.warning) {
      toast(store.warning)
      store.setWarning('')
    }
  }, [store.warning])
  const floorManager = library
    .list('Agents')
    .find(
      (agent) =>
        agent.jobTitle === 'Delivery manager' &&
        agentRole(agent) === 'Lead' &&
        !work.desk.data?.staffing?.excluded.includes(agent.id),
    )
  const floorChannel = floorManager ? '@' + floorManager.id : 'general'
  const floorDraft = team.drafts.find(
    (draft) => draft.repo === target && draft.channel === floorChannel && !draft.parent,
  )
  function openFloorDraft(text?: string) {
    // Resume the original destination as-is, including reply targets and attachments.
    if (text !== undefined) {
      if (floorDraft || !text.trim() || text.trim().length > 2000) return
      if (!team.editDraft({ repo: target, channel: floorChannel }, text.trim())) {
        toast.error('Could not open the Team draft. Your text is still here.')
        return
      }
    }
    inbox.visit({ channel: floorChannel }, target)
    navigate('Team')
  }
  const workspace = (
    <MotionConfig
      reducedMotion={moving ? 'user' : 'always'}
      transition={{ duration: 0.19, ease: 'easeOut' }}
    >
      <div
        className="factory"
        data-home={view === 'Team'}
        data-motion={moving ? 'on' : 'off'}
        data-compact={desk.layout.compact}
      >
        <Navigation
          view={view}
          navigate={navigate}
          open={open}
          workspace={connection?.cwd}
          focused={!!selected && wide}
          counts={{
            Team: inbox.unread.length,
            Sessions:
              project.filter((t) => t.stage !== 'Done').length +
              teamRows.filter((row) => onPage(row, 'Sessions')).length,
            'Needs review': decisionCount,
            Goals:
              comparisons.filter((t) => t.phase === 'researching' || t.phase === 'building')
                .length +
              store.control.goals.filter(
                (g) =>
                  (g.status === 'running' || !!g.proposal) &&
                  (repo === 'All projects' || g.repo === repo),
              ).length,
            Friction: issues.items.filter((i) => !i.done).length,
          }}
        >
          <header className="topbar">
            <SaveRecoveryDialog />
            <StorageWarning open={() => open('Workspace')} />
            {connection && !available && (
              <Button
                size="sm"
                variant="outline"
                className="text-amber-300"
                title="Check local Codex setup"
                onClick={() => open('Workspace')}
              >
                Codex offline
              </Button>
            )}
            <MobileMenu view={view} navigate={navigate} open={open} />
            {connection && (
              <Button
                title="Projects & worktrees"
                className="checkout-selector"
                variant="ghost"
                onClick={() => open('worktrees')}
              >
                <GitBranch />
                <span className="truncate">{connection.cwd.split('/').pop()}</span>
              </Button>
            )}
            <Projects
              switcher={connection ? () => open('worktrees') : undefined}
              repo={repo}
              known={[
                ...(connection ? [connection.project] : []),
                ...store.tasks.map((t) => t.repo),
              ]}
              select={(name) => {
                setRepo(name)
                navigate('Team')
              }}
              adding={modal === 'project'}
              add={() => open('project')}
              close={close}
            />
            <ChevronRight className="path-arrow" />
            <h2>
              <PageIcon />
              <ChangingText>{view === 'Team' ? 'Chat' : view}</ChangingText>
            </h2>
            <div className="flex-1" />
            {view === 'Factory floor' && (
              <div className="desk-option">
                <DeskControls {...desk} />
              </div>
            )}
            <Button
              variant="ghost"
              className="quick-search"
              title="Search workspace"
              aria-keyshortcuts="Meta+k Control+k"
              size="icon"
              onClick={(event) => searchWorkspace(event.currentTarget)}
            >
              <Search />
              <span>Search workspace</span>
              <kbd> ⌘ K</kbd>
            </Button>
            <TeamInbox viewFixes={viewFixes} inbox={inbox} openTeam={() => navigate('Team')} />
            <Button
              variant="ghost"
              title="Review inbox"
              size="icon"
              className={decisionCount ? 'attention' : ''}
              onClick={() => navigate('Needs review')}
            >
              <Bell />
            </Button>
            <NewWork
              session={() => start()}
              goal={goalConnection && view !== 'Goals' ? () => planGoal() : undefined}
            />
          </header>
          <main className={'desk ' + (selected || currentTeam ? 'inspecting' : '')}>
            <SplitView
              mode={
                selected || currentTeam
                  ? wide
                    ? 'focus'
                    : 'session'
                  : view === 'Factory floor'
                    ? 'overview'
                    : 'closed'
              }
              dock={
                <>
                  {view === 'Factory floor' && !selected && (
                    <Overview
                      key={target}
                      manager={floorManager?.name}
                      draftState={floorDraft ? 'resume' : 'compose'}
                      discuss={openFloorDraft}
                      layout={desk.layout}
                      launch={(name) => navigate(name as View)}
                      start={start}
                      recent={project.filter((t) => t.stage === 'Done')}
                      playbooks={library.list('Playbooks')}
                      tasks={tasks}
                      filter={filter}
                      filterBy={setFilter}
                      show={show}
                      all={() => navigate('Needs review')}
                      update={store.update}
                    />
                  )}
                  {currentTeam && (
                    <PaneBoundary
                      name="team session"
                      key={currentTeam.ticket.id}
                      close={() => setId(undefined)}
                      className="loading-panel"
                    >
                      <TeamInspector
                        row={currentTeam}
                        posts={team.posts}
                        tasks={project}
                        show={show}
                        close={() => setId(undefined)}
                        showPost={(post) => {
                          inbox.visit({ ...threadOf(post), focus: post.id })
                          navigate('Team')
                        }}
                      />
                    </PaneBoundary>
                  )}
                  {selected && (
                    <PaneBoundary
                      name="session inspector"
                      key={selected.id}
                      close={() => setId(undefined)}
                      className="loading-panel"
                    >
                      <Inspector
                        browserChat={browserChat}
                        toggleBrowser={toggleBrowser}
                        browserOpen={view === 'Browser' && !wide}
                        openSourceMessage={
                          selectedSource?.phase === 'linked'
                            ? () => {
                                inbox.visit(selectedSource.location, selected.repo)
                                if (target !== selected.repo) setRepo(selected.repo)
                                navigate('Team')
                              }
                            : undefined
                        }
                        openLatestRun={
                          selected.investigation && connection
                            ? () => {
                                if (selected.repo !== target) setRepo(selected.repo)
                                navigate('GitHub')
                                inspectGitHub(selected.investigation?.topic)
                                visitRun((n) => n + 1)
                              }
                            : undefined
                        }
                        checkoutProject={connection?.project}
                        checkoutDirectory={connection?.cwd}
                        discussTask={discussTask}
                        followOnFloor={
                          view === 'Factory floor'
                            ? undefined
                            : () => {
                                navigate('Factory floor')
                                show(selected)
                              }
                        }
                        goals={store.control.goals}
                        sendDemoNote={
                          connection?.project === selected.repo ? sendReviewNote : undefined
                        }
                        revise={
                          store.control.busy ||
                          store.control.goals.some((g) => g.status === 'running')
                            ? undefined
                            : store.control.load
                        }
                        queue={reviewQueue}
                        inspectCheckout={
                          selected.repo === connection?.project && view !== 'Working tree'
                            ? () => {
                                if (selected.repo !== target) setRepo(selected.repo)
                                navigate('Working tree')
                                show(selected, 'Review')
                              }
                            : undefined
                        }
                        planGoal={goalConnection ? planGoal : undefined}
                        openGoals={() => {
                          navigate('Goals')
                          chooseGoal(selected.goal)
                        }}
                        references={library.data.filter(
                          (r) => r.kind === 'Knowledge' && (!r.repo || r.repo === selected.repo),
                        )}
                        openTask={(id) => {
                          const prev = project.find((t) => t.id === id && t.repo === selected.repo)
                          if (prev) show(prev)
                        }}
                        wide={wide}
                        setWide={setWide}
                        key={selected.id + initialTab}
                        initialTab={initialTab}
                        jump={jump}
                        friction={() => {
                          issues.draft(selected)
                          navigate('Friction')
                        }}
                        tasks={project}
                        task={selected}
                        close={() => setId(undefined)}
                        scheduleChange={store.scheduleChange}
                        change={(patch) => store.update(selected.id, patch)}
                        approve={(proof, visual) => store.approve(selected, proof, visual)}
                        finish={(next, approved) => {
                          if (!approved) store.finish(selected)
                          if (next) show(next, 'Review')
                          else setId(undefined)
                          if (!next) toast('Moved to history')
                        }}
                        create={store.create}
                        send={store.send}
                        controlSession={store.controlSession}
                        retry={() => {
                          const next = store.retry(selected)
                          show(next)
                          toast('Queued ' + sessionCode(next.id) + ' · original saved in History')
                        }}
                        duplicate={() => duplicate(selected)}
                        saveBook={() => {
                          const saved = library.save({
                            repo: selected.repo,
                            kind: 'Playbooks',
                            id: crypto.randomUUID(),
                            name: selected.title + ' · ' + sessionCode(selected.id),
                            body:
                              selected.instructions ||
                              selected.entries.find((e) => e.kind === 'user')?.text ||
                              selected.title,
                            profile: selected.profile || 'Builder',
                          })
                          if (saved) toast.success('Saved to playbooks')
                        }}
                      />
                    </PaneBoundary>
                  )}
                </>
              }
            >
              <div key={view} className="view" data-view={view}>
                <PaneBoundary
                  name={view}
                  close={() => navigate(view === 'Team' ? 'Sessions' : 'Team')}
                >
                  {view === 'Welcome' ? (
                    <Welcome
                      project={connection?.project}
                      pending={decisionCount}
                      review={() => navigate('Needs review')}
                      team={() => {
                        setRepo('All projects')
                        navigate('Team')
                      }}
                      floor={() => navigate('Factory floor')}
                      browse={() => open('worktrees')}
                    />
                  ) : view === 'Factory floor' ? (
                    <>
                      <Floor
                        key={target}
                        crew={desk.layout.crew}
                        start={start}
                        message={(id) => {
                          inbox.visit({ channel: '@' + id }, target)
                          navigate('Team')
                        }}
                        skin={skin}
                        changeSkin={changeSkin}
                        tasks={tasks}
                        selected={selected}
                        choose={choose}
                        show={show}
                        expanded={expanded}
                        expand={() => setExpanded(!expanded)}
                        covered={!!modal}
                        motion={moving}
                        toggleMotion={() => setMoving(!moving)}
                        friction={issues.items.filter((i) => !i.done).length}
                      />
                    </>
                  ) : view === 'Board' ? (
                    <BoardView key={target} />
                  ) : view === 'Teams' ? (
                    <Teams
                      library={library}
                      launch={(id) => {
                        navigate('Goals')
                        chooseTeam(id)
                      }}
                    />
                  ) : view === 'Goals' ? (
                    <Goals
                      showPost={(post) => {
                        inbox.visit({ ...threadOf(post), focus: post.id }, target)
                        navigate('Team')
                      }}
                      demoActions={demoActions}
                      key={JSON.stringify([target, goalId])}
                      launchEnabled={available}
                      initialTeam={teamId}
                      initialGoal={goalId}
                      initialRepair={repair}
                      posts={team.posts}
                      openSource={(goal) => {
                        if (!goal.source) return
                        inbox.visit(
                          {
                            channel: goal.source.channel,
                            parent: goal.source.root,
                            focus: goal.source.selected,
                          },
                          goal.repo,
                        )
                        if (target !== goal.repo) setRepo(goal.repo)
                        navigate('Team')
                      }}
                      teams={library.pipelines}
                      agents={library.list('Agents')}
                      repo={repo}
                      show={show}
                      tasks={project}
                      control={store.control}
                      connection={connection?.project === target ? connection : undefined}
                    />
                  ) : view === 'Browser' ? (
                    <PreviewBrowser
                      review={
                        connection?.project === target
                          ? {
                              project: target,
                              goals: store.control.goals,
                              tasks: store.tasks,
                              open: (task) => show(task, 'Review'),
                            }
                          : undefined
                      }
                      start={start}
                      chat={browserChat}
                      handoff={
                        connection?.project === target && library.repo === target
                          ? {
                              project: target,
                              stage: (channel, report) => {
                                if (
                                  team.live?.root.repo === target &&
                                  team.live.root.channel === channel
                                ) {
                                  toast.error(
                                    'Finish the active discussion before adding a new topic.',
                                  )
                                  return
                                }
                                if (
                                  !team.stageIssues(target, channel, report, library.list('Agents'))
                                )
                                  return
                                inbox.visit({ channel })
                                // Keep the inspector mounted so unsent annotations survive the round trip.
                                if (selected) setView('Team')
                                else navigate('Team')
                              },
                            }
                          : undefined
                      }
                    />
                  ) : view === 'Codebase' ? (
                    <Codebase
                      project={connection?.project}
                      start={start}
                      sourceRef={sourceRef}
                      discuss={(brief) => {
                        if (brief.project !== connection?.project) return
                        if (
                          team.live?.root.repo === brief.project &&
                          team.live.root.channel === 'engineering'
                        ) {
                          toast.error(
                            'An engineering discussion is running. Finish it before starting another topic.',
                          )
                          return
                        }
                        if (!team.stageBrief(brief)) {
                          toast.error(
                            'The engineering draft is full. Shorten the draft or remove selected files.',
                          )
                          return
                        }
                        if (target !== brief.project) setRepo(brief.project)
                        inbox.visit({ channel: 'engineering' }, brief.project)
                        navigate('Team')
                        toast('Source locations added to your #engineering draft')
                      }}
                    />
                  ) : view === 'Working tree' ? (
                    <WorkingTree
                      key={target}
                      browse={() => navigate('Codebase')}
                      start={start}
                      initial={target === connection?.project ? branchItem : undefined}
                      review={
                        connection?.project
                          ? {
                              project: connection.project,
                              posts: team.posts,
                              share: team.shareBranch,
                              open: (post) => {
                                if (post.repo !== target) setRepo(post.repo)
                                inbox.visit({ ...threadOf(post), focus: post.id }, post.repo)
                                navigate('Team')
                              },
                            }
                          : undefined
                      }
                    />
                  ) : view === 'GitHub' ? (
                    <GitHub
                      key={JSON.stringify([target, runVisit])}
                      initial={githubItem}
                      start={start}
                      tasks={project}
                      show={show}
                      share={{
                        project: target,
                        posts: team.posts,
                        share: team.shareGitHub,
                        shareCi: team.shareCi,
                        open: (post) => {
                          inbox.visit({ ...threadOf(post), focus: post.id })
                          navigate('Team')
                        },
                      }}
                    />
                  ) : view === 'Team' ? (
                    <Team
                      motion={moving}
                      setup={{ profile, runner, returnToProject: () => setRepo('All projects') }}
                      openBoard={
                        connection?.project === target ? () => navigate('Board') : undefined
                      }
                      openTicket={openTicket}
                      sendReviewNote={sendReviewNote}
                      demoActions={demoActions}
                      viewFixes={viewFixes}
                      inspectBranch={
                        target === connection?.project
                          ? (topic) => {
                              navigate('Working tree')
                              inspectBranch(topic)
                            }
                          : undefined
                      }
                      inspectGitHub={(topic) => {
                        navigate('GitHub')
                        inspectGitHub(topic)
                      }}
                      openGoal={(id) => {
                        navigate('Goals')
                        chooseGoal(id)
                      }}
                      start={start}
                      key={target}
                      update={store.update}
                      team={team}
                      openSource={
                        connection?.project === target
                          ? (ref) => {
                              navigate('Codebase')
                              focusSource(ref)
                            }
                          : undefined
                      }
                      inbox={inbox}
                      triage={(id) => {
                        navigate('Friction')
                        issues.highlight(id)
                      }}
                      control={store.control}
                      library={library}
                      repo={target}
                      tasks={project}
                      show={show}
                      connection={scopedConnection}
                    />
                  ) : view === 'Reports' ? (
                    <Reports
                      key={target}
                      repo={target}
                      store={store}
                      navigate={navigate}
                      connection={scopedConnection}
                      show={show}
                      library={library}
                    />
                  ) : view === 'Friction' ? (
                    <Friction
                      issues={issues}
                      target={target}
                      store={store}
                      show={show}
                      library={library}
                    />
                  ) : view === 'Activity' || view === 'Map' || view === 'Commands' ? (
                    <Operations
                      update={store.update}
                      start={start}
                      key={view + repo + target}
                      view={view}
                      tasks={project}
                      show={show}
                    />
                  ) : view === 'Insights' ? (
                    <Insights show={show} tasks={project} />
                  ) : view === 'Agents' ||
                    view === 'Playbooks' ||
                    view === 'Automations' ||
                    view === 'Knowledge' ? (
                    <LibraryView
                      scheduleChange={store.scheduleChange}
                      tasks={project}
                      show={show}
                      kind={view}
                      library={library}
                      start={start}
                    />
                  ) : (
                    <TaskList
                      teamRows={teamRows}
                      agents={library.list('Agents')}
                      key={preset?.key || repo + view}
                      initial={preset?.view}
                      project={repo}
                      start={start}
                      title={view}
                      tasks={tasks}
                      startDraft={start}
                      select={(t, tab, queue) => {
                        setReviewQueue(queue)
                        show(t, tab)
                      }}
                      filter={filter}
                      setFilter={setFilter}
                      update={store.update}
                      duplicate={duplicate}
                    />
                  )}
                </PaneBoundary>
              </div>
            </SplitView>
          </main>
        </Navigation>
        {modal === 'Project fixes' && viewFixes && (
          <Suspense fallback={null}>
            <ProjectFixes
              key={target}
              inbox={inbox}
              close={close}
              openTeam={() => navigate('Team')}
            />
          </Suspense>
        )}
        {modal === 'Plan goal' && goalConnection && goalProject === target && (
          <Suspense fallback={null}>
            <GoalComposer
              signal={requestGoal?.kind === 'audit' ? requestGoal.signal : undefined}
              onTicket={openTicket}
              connection={goalConnection}
              teams={library.pipelines}
              agents={library.list('Agents')}
              control={store.control}
              launchEnabled={available}
              seed={brief?.seed}
              fromSession={brief?.session}
              fromJob={brief?.job}
              close={close}
              started={(goal) => {
                navigate('Goals')
                chooseGoal(goal.id)
              }}
            />
          </Suspense>
        )}
        {modal === 'New session' && (
          <Suspense fallback={null}>
            <NewTask
              runner={runner}
              draft={draft}
              close={close}
              repo={draft.repo || target}
              add={(t) => {
                if (
                  draft.delegation &&
                  !draft.queued &&
                  t.repo === draft.repo &&
                  t.source !== 'Transcript'
                ) {
                  const location = {
                    channel: draft.delegation.channel,
                    parent: draft.delegation.root,
                  }
                  // The session owns its thread link. A separate assignment write
                  // could survive a queue conflict and attach another window's job.
                  inbox.visit(location, t.repo)
                  navigate('Team')
                } else if (t.browser) navigate('Browser')
                else if (!draft.browser) navigate('Factory floor')
                show(t)
              }}
              store={store}
              library={library}
              connection={connection}
            />
          </Suspense>
        )}
        <Suspense fallback={null}>
          {modal === 'worktrees' && <CheckoutPicker close={close} />}
          {modal === 'Workspace' && (
            <WorkspaceInfo
              runner={runner}
              connection={connection}
              tasks={store.tasks}
              close={close}
              navigate={navigate}
              show={show}
            />
          )}
        </Suspense>
        {modal === 'Settings' && (
          <Suspense fallback={null}>
            <WorkspaceSettings
              profile={profile}
              close={close}
              desk={desk}
              tasks={store.tasks}
              runner={runner}
              available={available}
              skin={skin}
              changeSkin={changeSkin}
              moving={moving}
              setMoving={setMoving}
              samples={(on) => {
                store.samples(on)
                setRepo('All projects')
                setId(undefined)
              }}
            />
          </Suspense>
        )}
        <CommandDialog
          open={modal === 'Search'}
          onOpenChange={(v) => !v && close()}
          className="quick-search"
          title="Search workspace"
          aria-label="Search workspace"
        >
          <Command filter={workspaceMatch}>
            <CommandInput placeholder="Search sessions and pages…" />
            <p className="px-3 pb-2 pt-1 text-xs text-muted-foreground">
              Jump to a #channel or @person
            </p>
            <CommandList>
              <CommandEmpty>No results</CommandEmpty>
              <CommandGroup heading="Actions">
                {goalConnection && (
                  <CommandItem
                    value="New goal delivery team build test review"
                    onSelect={() => planGoal()}
                  >
                    <Target />
                    New goal
                    <span className="ml-auto text-xs text-muted-foreground">Team delivery</span>
                  </CommandItem>
                )}
                <CommandItem onSelect={() => start()}>
                  <Plus />
                  New session
                </CommandItem>
                {library.list('Playbooks').map((book) => (
                  <CommandItem
                    key={book.id}
                    value={'Run playbook ' + book.name}
                    onSelect={() =>
                      start({ title: book.name, playbook: book.id, profile: book.profile })
                    }
                  >
                    <Plus />
                    Use {book.name}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandGroup heading="Channels">
                {rooms.map((name) => (
                  <CommandItem key={name} value={'#' + name} onSelect={() => visitRoom(name)}>
                    <span className="truncate">#{name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {inbox.comparisons.rooms.get(name)?.ticket.title}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandGroup heading="People">
                {contacts.map((person) => (
                  <CommandItem
                    key={person.id}
                    value={'@' + person.name}
                    keywords={[person.jobTitle ?? agentRole(person), ...(person.expertise ?? [])]}
                    onSelect={() => visitRoom(directChannel(person))}
                  >
                    <span className="truncate">@{person.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {work.desk.data?.staffing?.excluded.includes(person.id)
                        ? 'Off project'
                        : (person.jobTitle ?? agentRole(person))}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              {views.length > 0 && (
                <CommandGroup heading="Saved views">
                  {views.map((v) => (
                    <CommandItem
                      key={JSON.stringify([v.page, v.project, v.name])}
                      value={'View ' + v.name + ' ' + v.project + ' ' + v.page}
                      onSelect={() => {
                        navigate(v.page as View)
                        setRepo(v.project)
                        setFilter(v.filter)
                        applyPreset({ view: v, key: crypto.randomUUID() })
                      }}
                    >
                      {v.name}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {v.project} · {v.page}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {!!comparisons.length && (
                <CommandGroup heading="Goals">
                  {comparisons.map((t) => (
                    <CommandItem
                      key={t.id}
                      value={'Goal ' + t.title + ' ' + t.id}
                      keywords={[t.claim, t.source]}
                      onSelect={() => openTicket(t.id)}
                    >
                      <Target />
                      {t.title}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandGroup heading="Pages">
                {Object.keys({ ...primary, ...manage })
                  .filter((p) => connected || p !== 'Welcome')
                  .map((p) => (
                    <CommandItem key={p} onSelect={() => navigate(p as View)}>
                      {p}
                    </CommandItem>
                  ))}
              </CommandGroup>
              <CommandGroup heading="Sessions">
                {teamRows.map((row) => (
                  <CommandItem
                    key={row.ticket.id}
                    value={'Session ' + row.ticket.id}
                    keywords={[sessionText(row)]}
                    onSelect={() => openSession(row.ticket.id)}
                  >
                    {row.code} · {row.title}
                  </CommandItem>
                ))}
                {project.map((t) => (
                  <CommandItem
                    key={t.id}
                    value={sessionCode(t.id) + ' ' + t.title + ' ' + t.repo}
                    keywords={t.entries.map((e) => e.text.slice(0, 300))}
                    onSelect={() => show(t)}
                  >
                    {sessionCode(t.id)} · {t.title}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </CommandDialog>
      </div>
    </MotionConfig>
  )
  return (
    <ProjectWork.Provider value={projectWork}>
      <BoardProvider
        project={goalConnection?.project}
        agents={library.list('Agents')}
        active={
          view === 'Board' ||
          view === 'Sessions' ||
          view === 'History' ||
          view === 'Factory floor' ||
          view === 'Goals' ||
          view === 'Needs review'
        }
        chat={view === 'Team'}
        syncTriage={team.syncTriage}
        openBoard={() => navigate('Board')}
        discuss={(issue) => {
          const ticket = comparisons.find((t) => t.id === issue.ticket)
          if (ticket && linkedComparisons.roomByTicket.has(ticket.id)) return openSession(ticket.id)
          const source = ticket?.origins?.find((o) => o.kind === 'team')
          if (
            source?.kind === 'team' &&
            team.posts.some((p) => p.repo === target && p.id === source.thread.selected)
          ) {
            const { channel, selected, root } = source.thread
            inbox.visit(
              { channel, parent: channel.startsWith('@') ? undefined : root, focus: selected },
              target,
            )
          } else {
            const manager = library
              .list('Agents')
              .find(
                (a) =>
                  a.jobTitle === 'Delivery manager' &&
                  !work.desk.data?.staffing?.excluded.includes(a.id),
              )
            const channel = manager ? '@' + manager.id : 'general'
            if (team.drafts.some((d) => d.repo === target && d.channel === channel && !d.parent)) {
              toast.info(
                'Your earlier draft is still here. Send or clear it before discussing ' +
                  issue.id +
                  '.',
              )
            } else {
              const title = 'Can we take on ' + issue.id + '? ' + issue.title
              team.editDraft(
                { repo: target, channel },
                [title, issue.description].filter(Boolean).join('\n'),
              )
            }
            inbox.visit({ channel }, target)
          }
          navigate('Team')
        }}
      >
        <ModelCatalog.Provider value={modelCatalog}>{workspace}</ModelCatalog.Provider>
      </BoardProvider>
    </ProjectWork.Provider>
  )
}
