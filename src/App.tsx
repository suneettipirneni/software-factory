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
import { Settings as WorkspaceSettings } from './workspace/Settings'
import { SaveRecoveryDialog } from './workspace/SaveRecoveryDialog'
import { TeamInbox, useInbox } from './team/Inbox'
import { buildFeed, threadOf } from './team/feed'
import { sourceState } from './team/delegate'
import { CheckoutPicker } from './workspace/CheckoutPicker'
import {
  workspaceId,
  headers,
  connected,
  treeLanding,
  repairLanding,
  discussionLanding,
} from './workspace/storage'
import { GitBranch } from 'lucide-react'
import { WorkspaceInfo } from './workspace/WorkspaceInfo'
import { useLayout, DeskControls } from './workspace/DeskControls'
import './workspace/control.css'
import './workspace/density.css'
import { Crew } from './workspace/Crew'
import type { SessionView } from '../shared/contracts'
import { lazy, Suspense, useEffect, useState } from 'react'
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
import { useFriction } from './workspace/useFriction'
import type { Skin } from './floor/world'
import type { Zone } from './floor/Floor'
import { stored, persist } from './workspace/storage'
import { Projects } from './tasks/Projects'
import { Floor } from './floor/Floor'
import { NewTask } from './tasks/NewTask'
import { useTasks } from './tasks/useTasks'
import { useConnection } from './tasks/codex'
import { Navigation, MobileMenu, pages, primary, manage, type View } from './workspace/Navigation'
import { useLibrary, type Draft } from './workspace/library'
import type { Task } from './tasks/types'
const ProjectFixes = lazy(() => import('./team/ProjectFixes'))
const TaskList = lazy(() => import('./tasks/TaskList').then((m) => ({ default: m.TaskList })))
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
  const [view, setView] = useState<View>(
    discussion ? 'Team' : repair ? 'Goals' : treeLanding ? 'Working tree' : 'Factory floor',
  )
  useEffect(() => {
    document.title = view + ' · Software Factory'
  }, [view])
  const [preset, applyPreset] = useState<{ view: SessionView; key: string }>()
  const [modal, open] = useState('')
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
      if (repair) return 'All projects'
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
  const [id, setId] = useState<number>()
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
  const library = useLibrary(modal === 'New session' && draft.repo ? draft.repo : target, store)
  const project = store.tasks.filter((t) => repo === 'All projects' || t.repo === repo)
  const scopedConnection = available && connection?.project === target ? connection : undefined
  const inbox = useInbox(target, team.posts, project, store.control.goals, issues.items, discussion)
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
  const [brief, setBrief] = useState<ReturnType<typeof sessionBrief>>()
  const goalConnection = connection?.project === target ? connection : undefined
  function planGoal(source?: ReturnType<typeof sessionBrief>) {
    if (!goalConnection || (source && source.project !== target)) return
    setBrief(source)
    open('Plan goal')
  }
  const [goalId, chooseGoal] = useState<string>()
  const [teamId, chooseTeam] = useState<string>()
  const [runVisit, visitRun] = useState(0)
  const [githubItem, inspectGitHub] = useState<GitHubTopic | CiTopic>()
  const [branchItem, inspectBranch] = useState<BranchTopic>()
  const [sourceRef, focusSource] = useState<string>()
  function navigate(page: View) {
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
        setId(undefined)
        setExpanded(false)
        open('Search')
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
  return (
    <MotionConfig
      reducedMotion={moving ? 'user' : 'always'}
      transition={{ duration: 0.19, ease: 'easeOut' }}
    >
      <div
        className="factory"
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
            Sessions: project.filter((t) => t.stage !== 'Done').length,
            'Needs review': due.length,
            Goals: store.control.goals.filter(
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
                navigate('Factory floor')
              }}
              adding={modal === 'project'}
              add={() => open('project')}
              close={close}
            />
            <ChevronRight className="path-arrow" />
            <h2>
              <PageIcon />
              <ChangingText>{view}</ChangingText>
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
              onClick={() => open('Search')}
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
              className={due.length ? 'attention' : ''}
              onClick={() => navigate('Needs review')}
            >
              <Bell />
            </Button>
            <NewWork
              session={() => start()}
              goal={goalConnection && view !== 'Goals' ? () => planGoal() : undefined}
            />
          </header>
          <main className={'desk ' + (selected ? 'inspecting' : '')}>
            <SplitView
              mode={
                selected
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
                  close={() => navigate(view === 'Factory floor' ? 'Sessions' : 'Factory floor')}
                >
                  {view === 'Factory floor' ? (
                    <>
                      <Floor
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
                      {desk.layout.crew && !selected && !expanded && (
                        <Crew
                          agents={library.list('Agents')}
                          tasks={tasks}
                          start={start}
                          show={show}
                        />
                      )}
                    </>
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
                      key={view + repo}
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
        {modal === 'Plan goal' && goalConnection && (!brief || brief.project === target) && (
          <Suspense fallback={null}>
            <GoalComposer
              connection={goalConnection}
              teams={library.pipelines}
              agents={library.list('Agents')}
              control={store.control}
              launchEnabled={available}
              seed={brief?.seed}
              fromSession={brief?.session}
              close={close}
              started={(goal) => {
                navigate('Goals')
                chooseGoal(goal.id)
              }}
            />
          </Suspense>
        )}
        {modal === 'New session' && (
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
        )}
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
        {modal === 'Settings' && (
          <WorkspaceSettings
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
        )}
        <CommandDialog
          open={modal === 'Search'}
          onOpenChange={(v) => !v && close()}
          className="quick-search"
          title="Search workspace"
          aria-label="Search workspace"
        >
          <Command>
            <CommandInput placeholder="Search sessions and pages…" />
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
              <CommandGroup heading="Pages">
                {Object.keys({ ...primary, ...manage }).map((p) => (
                  <CommandItem key={p} onSelect={() => navigate(p as View)}>
                    {p}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandGroup heading="Sessions">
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
}
