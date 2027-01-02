import { useInheritedModel } from '../workspace/inheritedModel'
import { FlowPreview, FlowSettings, FlowSummary, stageHelp } from './Flow'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Trash2,
  Play,
  Copy,
  FlaskConical,
  TrendingUp,
  Users,
  ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { Dialog, Choice } from '../ui'
import { Portrait } from '../workspace/Crew'
import type { Library } from '../workspace/library'
import {
  roles,
  agentRole,
  builderRoutingError,
  pipelineAgents,
  agentInstructionLimit,
  standard,
  orderError,
  flowTemplates,
  freezeTeam,
  builtins,
  type Pipeline,
} from '../../shared/pipelines'
import './teams.css'
type Props = { library: Library; launch: (id: string) => void }
type Editor = { mode: 'closed' } | { mode: 'edit' | 'remove'; team: Pipeline; error?: string }
export function Teams(props: Props) {
  // Project switches discard pending edits, including a shared team's dialog.
  return <ProjectTeams key={props.library.repo} {...props} />
}
function ProjectTeams({ library, launch }: Props) {
  const inheritedModel = useInheritedModel()
  const { repo } = library
  const pipelines = library.pipelines
  const [editor, setEditor] = useState<Editor>({ mode: 'closed' })
  const draft = editor.mode === 'edit' ? editor.team : undefined
  const remove = editor.mode === 'remove' ? editor.team : undefined
  function edit(team: Pipeline) {
    setEditor({ mode: 'edit', team })
  }
  function close() {
    setEditor({ mode: 'closed' })
  }
  function save(visible: Pipeline[]) {
    if (editor.mode === 'closed') return
    try {
      library.setPipelines(visible)
      close()
    } catch (error) {
      setEditor({
        ...editor,
        error: error instanceof Error ? error.message : 'Could not save teams. Try again.',
      })
    }
  }
  const profiles = library.list('Agents')
  const agents = draft ? pipelineAgents(draft, profiles) : profiles
  const all = [standard, ...pipelines]
  const steps = draft?.steps || []
  const invalidStep = steps.findIndex((s) => {
    const agent = agents.find((a) => a.id === s.agent)
    return !agent || agent.body.length > agentInstructionLimit
  })
  const error =
    (invalidStep !== -1
      ? 'Step ' +
        (invalidStep + 1) +
        ' needs an available agent with at most 16,000 characters of instructions.'
      : '') ||
    (draft && builderRoutingError(draft, agents, repo)) ||
    orderError(steps, draft?.flow) ||
    (all.some(
      (t) => t.id !== draft?.id && t.name.toLowerCase() === draft?.name.trim().toLowerCase(),
    )
      ? 'Choose a unique team name.'
      : '')
  const copy = (p: Pipeline, name: string) =>
    edit({
      ...p,
      repo,
      id: crypto.randomUUID(),
      name,
      steps: p.steps.map((s) => ({ ...s })),
    })
  function update(next: Pipeline['steps']) {
    if (draft) edit({ ...draft, steps: next })
  }
  function move(i: number, by: number) {
    const next = steps.slice()
    next.splice(i + by, 0, ...next.splice(i, 1))
    update(next)
  }
  return (
    <WorkspacePage className="teams-page">
      <WorkspaceToolbar>
        <h2>Teams</h2>
        <Button onClick={() => copy(standard, '')}>
          <Plus />
          New team
        </Button>
      </WorkspaceToolbar>
      <p>Set the order of work and who owns each handoff. Run a pipeline from Goals.</p>
      <div className="flow-templates">
        {flowTemplates.map((t) => (
          <Button key={t.id} variant="outline" onClick={() => copy(t, t.name)}>
            {t.flow?.kind === 'tdd' ? <FlaskConical /> : <TrendingUp />}
            <span>
              {t.name}
              <small>
                {t.flow?.kind === 'tdd'
                  ? 'Red → Green → Refactor'
                  : 'Baseline → Candidate → Measure'}
              </small>
            </span>
            <Plus className="ml-auto" />
          </Button>
        ))}
      </div>
      {all.map((t) => {
        const plan = freezeTeam(t, profiles)
        const available = pipelineAgents(t, profiles)
        const missing =
          t !== standard && t.steps.some((step) => !available.some((a) => a.id === step.agent))
        return (
          <section className="team-plan" key={t.id}>
            <header>
              <Users />
              <h3>{t.name}</h3>
              {t !== standard && <small className="truncate">{t.repo || 'All projects'}</small>}
              {missing && <small role="alert">Reassign unavailable profiles</small>}
              <small>
                {new Set(plan.steps.map((s) => s.agent)).size} agents · {t.steps.length} steps
              </small>
              <div className="flex-1" />
              <Button size="sm" variant="outline" disabled={missing} onClick={() => launch(t.id)}>
                <Play />
                Use in goal
              </Button>
              {t !== standard && (
                <Button size="sm" variant="ghost" onClick={() => edit(t)}>
                  Edit pipeline
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                title={'Duplicate ' + t.name}
                onClick={() => copy(t, t.name.slice(0, 55) + ' copy')}
              >
                <Copy />
              </Button>
              {t !== standard && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={'Remove ' + t.name}
                  onClick={() => setEditor({ mode: 'remove', team: t })}
                >
                  <Trash2 />
                </Button>
              )}
            </header>
            {t.flow && <FlowSummary flow={t.flow} />}
            <ol>
              {plan.steps.map((s, i) => (
                <li key={i}>
                  {i > 0 && <ChevronRight />}
                  <Portrait name={s.role} />
                  <div>
                    <small>
                      {String(i + 1).padStart(2, '0')} · {s.stage ?? s.role}
                    </small>
                    <strong>{s.name}</strong>
                    <small>
                      {s.model || inheritedModel} · {s.effort}
                    </small>
                    {s.brief && <p>{s.brief}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )
      })}
      {remove && (
        <Dialog decision title={'Remove ' + remove.name + '?'} close={close}>
          <p>
            {remove.repo === undefined && 'This removes the team from all projects. '}Existing goals
            keep their saved pipeline.
          </p>
          {editor.mode === 'remove' && editor.error && <p role="alert">{editor.error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                save(pipelines.filter((t) => t.id !== remove.id))
              }}
            >
              Remove team
            </Button>
          </div>
        </Dialog>
      )}
      {draft && (
        <Dialog
          wide
          title={pipelines.some((t) => t.id === draft.id) ? 'Edit pipeline' : 'New team'}
          close={close}
        >
          <form
            className="flow-editor"
            onSubmit={(e) => {
              e.preventDefault()
              if (error || !draft.name.trim()) return
              save([
                { ...draft, name: draft.name.trim() },
                ...pipelines.filter((t) => t.id !== draft.id),
              ])
            }}
          >
            <div className="flow-scroll">
              <div className="flow-name">
                <Input
                  placeholder="Team name"
                  aria-label="Team name"
                  required
                  maxLength={62}
                  value={draft.name}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
                <label className="grid gap-1 text-xs">
                  <Choice
                    label="Team visibility"
                    options={['This project', 'All projects']}
                    value={draft.repo === undefined ? 'All projects' : 'This project'}
                    onChange={(scope) =>
                      edit({ ...draft, repo: scope === 'All projects' ? undefined : repo })
                    }
                  />
                </label>
              </div>
              <p className="break-words text-xs text-muted-foreground">
                {draft.repo === undefined
                  ? 'Shared teams and their briefs are visible in every project. Only shared profiles are available.'
                  : 'Only visible in ' + repo + '.'}
              </p>
              {draft.flow && (
                <FlowSettings flow={draft.flow} change={(flow) => edit({ ...draft, flow })} />
              )}
              <FlowPreview plan={freezeTeam(draft, agents)} />
              {steps.map((s, i) => {
                function change(part: Partial<typeof s>) {
                  update(steps.map((a, n) => (n === i ? { ...a, ...part } : a)))
                }
                return (
                  <div className="team-step" key={i}>
                    <span>{i + 1}</span>
                    {draft.flow ? (
                      <strong>{s.stage ?? s.role}</strong>
                    ) : (
                      <Choice
                        label={'Role ' + (i + 1)}
                        options={[...roles]}
                        value={s.role}
                        onChange={(name) => {
                          const role = roles.find((r) => r === name)!
                          const useDefault =
                            s.agent === builtins[s.role] &&
                            agents.some((a) => a.id === builtins[role])
                          change({ role, agent: useDefault ? builtins[role] : s.agent })
                        }}
                      />
                    )}
                    <Select
                      value={agents.some((a) => a.id === s.agent) ? s.agent : ''}
                      onValueChange={(agent) => change({ agent })}
                    >
                      <SelectTrigger aria-label={'Agent ' + (i + 1)} className="w-full">
                        <SelectValue placeholder="Assign agent" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {agents
                            .filter((a) => s.role !== 'Builder' || agentRole(a) === 'Builder')
                            .map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.name}
                                {a.jobTitle ? ' · ' + a.jobTitle : ''}
                              </SelectItem>
                            ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <div>
                      {[-1, 1].map((by) => (
                        <Button
                          type="button"
                          key={String(by)}
                          size="icon-xs"
                          variant="ghost"
                          aria-label={'Move step ' + (i + 1) + (by === 1 ? ' down' : ' up')}
                          disabled={i + by < 0 || i + by >= steps.length}
                          onClick={() => move(i, by)}
                        >
                          {by === 1 ? <ArrowDown /> : <ArrowUp />}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={
                          steps.length <= 2 ||
                          (!!draft.flow &&
                            (!!s.stage ||
                              s.role === 'Reviewer' ||
                              steps.filter((x) => x.role === 'Tester').length === 1))
                        }
                        aria-label={'Remove step ' + (i + 1)}
                        onClick={() => update(steps.filter((_, n) => n !== i))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    {draft.flow && (
                      <small>
                        {stageHelp[s.stage ?? s.role]} · {s.role}
                      </small>
                    )}
                    <Input
                      aria-label={'Brief ' + (i + 1)}
                      maxLength={1200}
                      value={s.brief}
                      placeholder="Step-specific instructions…"
                      onChange={(e) => change({ brief: e.target.value })}
                    />
                  </div>
                )
              })}
              <Button
                type="button"
                variant="outline"
                disabled={steps.length >= 10 || !agents.length}
                onClick={() =>
                  update([
                    ...steps.slice(0, -1),
                    {
                      agent: agents.find((a) => a.id === builtins.Tester)?.id || agents[0].id,
                      role: 'Tester',
                      brief: '',
                    },
                    steps.at(-1)!,
                  ])
                }
              >
                <Plus />
                {draft.flow ? 'Add independent check' : 'Add step'}
              </Button>
              <p className="text-xs text-muted-foreground">
                Builders can edit only when allowed in the goal. Every tester must pass before the
                final review.
              </p>
            </div>
            <footer aria-live="polite">
              {error && <p role="alert">{error}</p>}
              {editor.mode === 'edit' && editor.error && <p role="alert">{editor.error}</p>}
              <Button disabled={!!error || !draft.name.trim()}>Save team</Button>
            </footer>
          </form>
        </Dialog>
      )}
    </WorkspacePage>
  )
}
