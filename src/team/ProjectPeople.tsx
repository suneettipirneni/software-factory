import { TeamUsage } from './TeamUsage'
import { starterOverview } from '../workspace/storage'
import { projectBrief } from './teamBrief'
import { useInheritedModel } from '../workspace/inheritedModel'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { OrgChart } from './OrgChart'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ProfileRuntime, Profile, ProfileExit } from './Profile'
import { installed } from '../../shared/production/training'
import { PersonSkills } from './PersonSkills'
import { TeamPlanner } from './TeamPlanner'
import { planTeam, planTransition, startPlan } from './projectTeam'
import type { Library } from '../workspace/library'
import { hasActiveWork } from '../../shared/production/contracts'
import { useLayoutEffect, useRef, useReducer, useState } from 'react'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { agentRole } from '../../shared/pipelines'
import type { RecordItem } from '../../shared/contracts'
import { useProjectWork } from '../production/ProjectWork'
import { Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'

type Props = {
  agents: RecordItem[]
  library: Library
  repo: string
  label?: string
  request?: { id: string; brief: string; detected?: boolean }
  onRequestHandled?: () => void
}
export function ProjectPeople(props: Props) {
  return <People key={props.repo} {...props} />
}

function People({ agents, library, repo, label, request, onRequestHandled }: Props) {
  const inheritedModel = useInheritedModel()
  const [state, send] = useReducer(planTransition, startPlan)
  const [view, setView] = useState<'chart' | 'directory' | 'generate'>('chart')
  // Unopened directories need no profile editors. Once opened, keep their
  // local drafts mounted while switching views inside this dialog.
  const [keepDirectory, retainDirectory] = useState(false)
  function changeView(next: typeof view) {
    if (view === 'directory') retainDirectory(true)
    setView(next)
  }
  function close() {
    setOpen(false)
    retainDirectory(false)
    ask(undefined)
  }
  const [open, setOpen] = useState(false)
  const [query, find] = useState('')
  const { desk, run } = useProjectWork()
  const staffing = desk.data?.staffing
  const handled = useRef<string | undefined>(undefined)
  const [replacement, ask] = useState<Props['request']>()
  function currentBrief(input: NonNullable<Props['request']>) {
    return input.detected
      ? projectBrief(starterOverview, desk.data?.experience?.stack)
      : input.brief.trim()
  }
  function preview(input: NonNullable<Props['request']>) {
    if (!desk.data || state.phase === 'saving') return
    const brief = currentBrief(input)
    if (!brief && input.detected) {
      ask(undefined)
      return
    }
    send({ type: 'edit', brief, detected: input.detected, replace: true })
    if (brief.trim())
      send({ type: 'generate', plan: planTeam(library.data, repo, brief, desk.data) })
    ask(undefined)
  }
  useLayoutEffect(() => {
    if (
      !request ||
      request.id === handled.current ||
      !desk.data ||
      desk.project !== repo ||
      state.phase === 'saving'
    )
      return
    changeView('generate')
    handled.current = request.id
    const brief = currentBrief(request)
    if (brief && state.brief.trim() && brief !== state.brief.trim()) ask(request)
    else if (brief && state.phase === 'brief') preview(request)
    setOpen(true)
    onRequestHandled?.()
    void run({ type: 'read' })
  })
  if (!desk.data || desk.project !== repo) return null
  const matching = new Set(
    agents
      .filter((a) =>
        [
          a.name,
          a.jobTitle,
          a.model ?? inheritedModel,
          a.effort ?? 'medium',
          agentRole(a),
          ...(a.expertise ?? []),
          ...installed(desk.data?.experience?.skills, a.id).map((skill) => skill.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .map((a) => a.id),
  )
  const priority = (id: string) =>
    staffing?.included.includes(id) ? 1 : staffing?.excluded.includes(id) ? -1 : 0
  const people = [...agents].sort((a, b) => priority(b.id) - priority(a.id))
  const working = hasActiveWork(desk.data)
  return (
    <>
      <Button
        variant="ghost"
        size={label ? 'sm' : 'icon-xs'}
        title="Project team"
        aria-label={label ?? 'Project team'}
        onClick={() => {
          setOpen(true)
          void run({ type: 'read' })
        }}
      >
        <Users />
        {label}
      </Button>
      {open && (
        <ProfileExit.Provider value={close}>
          <Dialog
            wide
            title="Project team"
            close={() => {
              if (state.phase !== 'saving') close()
            }}
          >
            <div className="people-screen min-w-0 min-h-0 overflow-y-auto -mx-1 px-1 pb-1">
              {desk.error && (
                <p className="text-xs text-warning" role="alert">
                  {desk.error}
                </p>
              )}

              {working && (view === 'generate' || state.phase !== 'brief') && (
                <p role="status" className="text-xs text-muted-foreground">
                  {desk.data.trials.some((t) => t.phase === 'running')
                    ? 'Preview your team now. Save after the trial ends.'
                    : 'Saving a team won’t change work already in progress.'}
                </p>
              )}
              {replacement && (
                <div className="mb-3 grid gap-2 border-b pb-3 text-sm">
                  <p role="alert">Replace your draft with this chat request?</p>
                  <p className="max-h-24 overflow-y-auto text-muted-foreground wrap-anywhere">
                    {currentBrief(replacement) || 'No project requirements detected.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={!currentBrief(replacement)}
                      onClick={() => preview(replacement)}
                    >
                      Use chat request
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => ask(undefined)}>
                      Keep draft
                    </Button>
                  </div>
                </div>
              )}
              <div hidden={!!replacement}>
                {state.phase === 'brief' && (
                  <div className="directory-controls">
                    <ToggleGroup
                      type="single"
                      aria-label="Personnel view"
                      value={view}
                      onValueChange={(v) => {
                        if (v === 'chart' || v === 'directory' || v === 'generate') changeView(v)
                      }}
                      size="sm"
                    >
                      <ToggleGroupItem value="chart">Org chart</ToggleGroupItem>
                      <ToggleGroupItem value="directory">Directory</ToggleGroupItem>
                      <ToggleGroupItem value="generate">Build team</ToggleGroupItem>
                    </ToggleGroup>
                    {view !== 'generate' && (
                      <Input
                        type="search"
                        value={query}
                        onChange={(e) => find(e.target.value)}
                        aria-label="Find a specialist"
                        placeholder="Name, role, skill or model"
                      />
                    )}
                  </div>
                )}
                {state.phase === 'brief' && view !== 'generate' && <TeamUsage library={library} />}
                <div hidden={view !== 'generate' && state.phase === 'brief'}>
                  <TeamPlanner state={state} send={send} library={library} project={repo} />
                </div>
                {state.phase === 'brief' && view !== 'generate' && (
                  <div className="flex flex-wrap gap-2 justify-between text-xs text-muted-foreground mb-3">
                    <span>
                      {query ? matching.size + ' of ' : ''}
                      {agents.length} people
                    </span>
                    <span>
                      {view === 'directory' && people.some((p) => priority(p.id) === 1)
                        ? people.filter((p) => priority(p.id) === 1).length + ' prioritized · '
                        : ''}
                      {working ? 'Changes apply to new work only.' : 'Changes save immediately'}
                    </span>
                  </div>
                )}
                {state.phase === 'brief' &&
                  view === 'chart' &&
                  (matching.size ? (
                    <OrgChart
                      people={people.filter((a) => matching.has(a.id))}
                      tickets={desk.data.tickets}
                      priority={staffing?.included ?? []}
                      skills={desk.data.experience?.skills}
                      excluded={staffing?.excluded ?? []}
                      manage={(a) => {
                        find(a.name)
                        changeView('directory')
                      }}
                    />
                  ) : (
                    <p>No specialists match this search.</p>
                  ))}
                <div hidden={state.phase !== 'brief' || view !== 'directory'} className="mt-4">
                  {matching.size === 0 && (
                    <p role="status" className="text-sm text-muted-foreground">
                      No specialists match this search.
                    </p>
                  )}
                  {(view === 'directory' || keepDirectory ? people : []).map((a) => (
                    <div
                      style={matching.has(a.id) ? undefined : { display: 'none' }}
                      key={a.id}
                      className="flex min-w-0 flex-wrap items-center gap-2 border-b py-3 last:border-0 [&>.agent-face]:size-8"
                    >
                      <Profile id={a.id}>
                        <Portrait name={agentRole(a)} />
                      </Profile>
                      <div className="min-w-32 flex-1 text-sm wrap-anywhere">
                        <strong className="font-medium">{a.name}</strong>{' '}
                        {a.name !== (a.jobTitle ?? agentRole(a)) && (
                          <span className="text-muted-foreground">
                            · {a.jobTitle ?? agentRole(a)}
                          </span>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {a.expertise?.join(' · ') || 'Generalist'}
                        </p>
                        <PersonSkills person={a} />
                        <ProfileRuntime person={a} />
                      </div>
                      <NativeSelect
                        size="sm"
                        className="max-w-full"
                        aria-label={'Assignment for ' + a.name}
                        value={
                          staffing?.excluded.includes(a.id)
                            ? 'exclude'
                            : staffing?.included.includes(a.id)
                              ? 'include'
                              : 'auto'
                        }
                        disabled={desk.phase === 'writing'}
                        onChange={(e) =>
                          void run({
                            type: 'staff',
                            id: a.id,
                            mode: e.currentTarget.value as 'auto' | 'include' | 'exclude',
                          })
                        }
                      >
                        <NativeSelectOption value="auto">Auto assign</NativeSelectOption>
                        <NativeSelectOption value="include">Prioritize</NativeSelectOption>
                        <NativeSelectOption value="exclude">
                          {working ? 'Exclude from new work' : 'Off project'}
                        </NativeSelectOption>
                      </NativeSelect>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Dialog>
        </ProfileExit.Provider>
      )}
    </>
  )
}
