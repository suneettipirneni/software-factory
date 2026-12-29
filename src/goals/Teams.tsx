import { FlowEditor } from './FlowEditor'
import { FlowSummary } from './Flow'
import { useState } from 'react'
import {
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
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'
import type { Library } from '../workspace/library'
import {
  pipelineAgents,
  agentInstructionLimit,
  standard,
  orderError,
  flowTemplates,
  freezeTeam,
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
                      {String(i + 1).padStart(2, '0')} · {s.label || s.stage || s.role}
                    </small>
                    <strong>{s.name}</strong>
                    <small>
                      {s.model || 'Codex default'} · {s.effort}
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
        <Dialog title={'Remove ' + remove.name + '?'} close={close}>
          <p>
            {remove.repo === undefined && 'This removes the team from all projects. '}Existing goals
            keep their saved pipeline.
          </p>
          {editor.mode === 'remove' && editor.error && <p role="alert">{editor.error}</p>}
          <Button
            variant="destructive"
            onClick={() => {
              save(pipelines.filter((t) => t.id !== remove.id))
            }}
          >
            Remove team
          </Button>
        </Dialog>
      )}
      {draft && (
        <FlowEditor
          title={pipelines.some((t) => t.id === draft.id) ? 'Edit pipeline' : 'New team'}
          draft={draft}
          agents={agents}
          repo={repo}
          error={error || (editor.mode === 'edit' ? editor.error : undefined)}
          edit={edit}
          close={close}
          save={() =>
            save([
              { ...draft, name: draft.name.trim() },
              ...pipelines.filter((t) => t.id !== draft.id),
            ])
          }
        />
      )}
    </WorkspacePage>
  )
}
