import { useRef, useState, useLayoutEffect } from 'react'
import {
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Copy,
  GitBranch,
  Repeat2,
  SlidersHorizontal,
  Workflow,
  ShieldCheck,
  Undo2,
  LockKeyhole,
  PenLine,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FieldLabel } from '@/components/ui/field'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectContent,
  SelectItem,
} from '@/components/ui/select'
import { Choice, Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'
import { reasoning, modelId } from '../../shared/models'
import { builtins, roles, freezeTeam, turns, type Pipeline } from '../../shared/pipelines'
import type { RecordItem } from '../../shared/contracts'
import { FlowDisclosure, FlowSettings, FlowSummary, stageHelp } from './Flow'

type Step = Pipeline['steps'][number]
type Panel = { view: 'stage' | 'rules' | 'preview'; index: number }
type Props = {
  draft: Pipeline
  agents: RecordItem[]
  repo: string
  title: string
  error?: string
  edit: (team: Pipeline) => void
  close: () => void
  save: () => void
}

export function FlowEditor({ draft, agents, repo, title, error, edit, close, save }: Props) {
  const { steps, flow } = draft
  const [panel, show] = useState<Panel>({ view: flow ? 'rules' : 'stage', index: 0 })
  const [previous, remember] = useState<{ steps: Step[]; index: number }>()
  const index = panel.index
  const panes = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const inspector = panes.current?.querySelector('.flow-inspector')
    if (inspector) inspector.scrollTop = 0
    panes.current
      ?.querySelector('[data-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [panel])
  const selected = steps[index]
  const plan = freezeTeam(draft, agents)
  const resolved = plan.steps[index]
  const count = draft.cycles ?? 2
  const climb = flow?.kind === 'climb'
  const once = !!flow || steps[0].role === 'Lead'
  const invalid = steps.findIndex(
    (s) => s.modelOverride !== undefined && !modelId.safeParse(s.modelOverride).success,
  )
  const problem = invalid >= 0 ? 'Step ' + (invalid + 1) + ' needs a valid Codex model ID.' : error
  function choose(index: number) {
    show({ view: 'stage', index })
  }
  function update(next: Step[], i: number) {
    remember({ steps, index })
    edit({ ...draft, steps: next })
    choose(i)
  }
  function patch(part: Partial<Step>) {
    remember(undefined)
    edit({ ...draft, steps: steps.map((s, i) => (i === index ? { ...s, ...part } : s)) })
  }
  function move(i: number, by: number) {
    const next = steps.slice()
    next.splice(i + by, 0, ...next.splice(i, 1))
    update(next, i + by)
  }
  function add(step: Step, at = steps.length - 1) {
    update([...steps.slice(0, at), step, ...steps.slice(at)], at)
  }
  function removable(s: Step) {
    return (
      steps.length > 2 &&
      (!flow ||
        (!s.stage && s.role === 'Tester' && steps.filter((x) => x.role === 'Tester').length > 1))
    )
  }
  return (
    <Dialog title={title} wide close={close}>
      <form
        className="flow-editor"
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem && draft.name.trim()) save()
        }}
      >
        <div className="flow-name">
          <Input
            placeholder="Team name"
            aria-label="Team name"
            required
            maxLength={62}
            value={draft.name}
            onChange={(e) => edit({ ...draft, name: e.target.value })}
          />
          <Choice
            label="Team visibility"
            options={['This project', 'All projects']}
            value={draft.repo === undefined ? 'All projects' : 'This project'}
            onChange={(scope) =>
              edit({ ...draft, repo: scope === 'All projects' ? undefined : repo })
            }
          />
        </div>
        <p className="flow-hint">
          {draft.repo === undefined
            ? 'Shared with every project, including stage instructions. Only shared profiles are available.'
            : 'Only visible in ' + repo + '.'}
        </p>
        <div className="flow-panes" ref={panes}>
          <section aria-label="Stage order" className="flow-rail">
            <header>
              <GitBranch size={15} />
              <strong>
                {flow ? (climb ? 'Hill climbing' : 'Test-driven development') : 'Delivery pipeline'}
              </strong>
              <small>{steps.length} stages</small>
            </header>
            <ol>
              {steps.map((s, i) => (
                <li key={i} data-selected={panel.view === 'stage' && index === i}>
                  <button
                    type="button"
                    className="stage-node"
                    aria-pressed={panel.view === 'stage' && index === i}
                    onClick={() => choose(i)}
                    aria-label={'Inspect step ' + (i + 1) + ' ' + (s.label || s.stage || s.role)}
                  >
                    <span>{i + 1}</span>
                    <Portrait name={s.role} />
                    <div>
                      <strong>{s.label || s.stage || s.role}</strong>
                      <small>
                        {agents.find((a) => a.id === s.agent)?.name ?? 'Reassign agent'} ·{' '}
                        {plan.steps[i].effort}
                      </small>
                    </div>
                  </button>
                  <div className="node-actions">
                    {[-1, 1].map((by) => (
                      <Button
                        key={by}
                        type="button"
                        variant="ghost"
                        size="icon-xs"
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
                      disabled={!removable(s)}
                      aria-label={'Remove step ' + (i + 1)}
                      onClick={() =>
                        update(
                          steps.filter((_, n) => n !== i),
                          Math.min(i, steps.length - 2),
                        )
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                type="button"
                variant="outline"
                size="sm"
                disabled={steps.length >= 10 || !agents.length}
                onClick={() =>
                  add({
                    agent: agents.find((a) => a.id === builtins.Tester)?.id ?? agents[0].id,
                    role: 'Tester',
                    brief: '',
                  })
                }
              >
                <Plus />
                {flow ? 'Add independent check' : 'Add step'}
              </Button>
              {previous && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  title="Undo stage change"
                  onClick={() => {
                    edit({ ...draft, steps: previous.steps })
                    choose(previous.index)
                    remember(undefined)
                  }}
                >
                  <Undo2 />
                </Button>
              )}
            </div>
          </section>
          <Tabs
            className="flow-inspector"
            value={panel.view}
            onValueChange={(v) =>
              v === 'stage'
                ? choose(index)
                : show({ view: v === 'rules' ? 'rules' : 'preview', index })
            }
          >
            <TabsList className="w-full">
              <TabsTrigger value="stage">
                <Workflow />
                Stage
              </TabsTrigger>
              <TabsTrigger value="rules">
                <SlidersHorizontal />
                Rules
              </TabsTrigger>
              <TabsTrigger value="preview">
                <Repeat2 />
                Preview
              </TabsTrigger>
            </TabsList>
            <TabsContent value="stage" key={index}>
              <div className="stage-heading">
                <Portrait name={selected.role} />
                <div>
                  <strong>{selected.stage ?? selected.role}</strong>
                  <p className="flow-hint">{stageHelp[selected.stage ?? selected.role]}</p>
                </div>
              </div>
              <div className="metric-fields">
                <Field>
                  <FieldLabel htmlFor="stage-name">Stage name</FieldLabel>
                  <Input
                    id="stage-name"
                    placeholder={selected.stage ?? selected.role}
                    value={selected.label ?? ''}
                    maxLength={48}
                    onChange={(e) => patch({ label: e.target.value })}
                  />
                </Field>
                {!flow && (
                  <Field>
                    <FieldLabel>Role</FieldLabel>
                    <Choice
                      label={'Role ' + (index + 1)}
                      options={[...roles]}
                      value={selected.role}
                      onChange={(name) => {
                        const role = roles.find((r) => r === name)!
                        patch({
                          role,
                          agent:
                            selected.agent === builtins[selected.role] &&
                            agents.some((a) => a.id === builtins[role])
                              ? builtins[role]
                              : selected.agent,
                        })
                      }}
                    />
                  </Field>
                )}
                <Field>
                  <FieldLabel>Assigned agent</FieldLabel>
                  <Select
                    value={agents.some((a) => a.id === selected.agent) ? selected.agent : ''}
                    onValueChange={(agent) => patch({ agent })}
                  >
                    <SelectTrigger className="w-full" aria-label={'Agent ' + (index + 1)}>
                      <SelectValue placeholder="Assign agent" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {agents.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="stage-brief">
                  Stage instructions{' '}
                  <small className="ml-auto">{selected.brief.length} / 1200</small>
                </FieldLabel>
                <Textarea
                  id="stage-brief"
                  aria-label={'Brief ' + (index + 1)}
                  rows={3}
                  maxLength={1200}
                  value={selected.brief}
                  placeholder="Specify the scope, edge cases, and handoff evidence…"
                  onChange={(e) => patch({ brief: e.target.value })}
                />
              </Field>
              <div className="metric-fields">
                <Field>
                  <FieldLabel htmlFor="stage-model">Model override</FieldLabel>
                  <Input
                    id="stage-model"
                    maxLength={128}
                    value={selected.modelOverride ?? ''}
                    placeholder={
                      agents.find((a) => a.id === selected.agent)?.model ?? 'Profile default'
                    }
                    onChange={(e) => patch({ modelOverride: e.target.value || undefined })}
                  />
                </Field>
                <Field>
                  <FieldLabel>Reasoning effort</FieldLabel>
                  <Choice
                    label="Reasoning effort"
                    value={selected.effortOverride ?? 'Inherit'}
                    options={['Inherit', ...reasoning.options]}
                    onChange={(v) =>
                      patch({ effortOverride: v === 'Inherit' ? undefined : reasoning.parse(v) })
                    }
                  />
                </Field>
              </div>
              <p className="stage-access">
                {selected.role === 'Builder' ? <PenLine /> : <LockKeyhole />}
                {selected.role === 'Builder'
                  ? 'Edits require permission in Goals'
                  : 'Read only'} · {resolved.model ?? 'Codex default'} · {resolved.effort}
              </p>
              <FlowDisclosure title="Profile instructions">
                <p className="whitespace-pre-wrap">
                  {resolved.body || 'No additional profile instructions.'}
                </p>
              </FlowDisclosure>
              {(!flow || (!selected.stage && selected.role === 'Tester')) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={steps.length >= 10}
                  onClick={() => add({ ...selected }, index + 1)}
                >
                  <Copy />
                  Duplicate stage
                </Button>
              )}
            </TabsContent>
            <TabsContent value="rules">
              <Field>
                <FieldLabel>{climb ? 'Default trials' : 'Default cycles'}</FieldLabel>
                <Choice
                  label="Default limit"
                  value={String(count)}
                  onChange={(v) => edit({ ...draft, cycles: Number(v) })}
                  options={['1', '2', '3', '4', '5']}
                />
              </Field>
              {flow ? (
                <FlowSettings flow={flow} change={(flow) => edit({ ...draft, flow })} />
              ) : (
                <p>
                  The optional Lead runs once. All Builders work before testing. Finish with one
                  Reviewer.
                </p>
              )}
              <p className="stage-access">
                <ShieldCheck />
                Every Tester must pass. You decide whether to accept the reviewed result.
              </p>
            </TabsContent>
            <TabsContent value="preview">
              <strong>Execution preview</strong>
              {Array.from({ length: count }, (_, cycle) => (
                <div key={cycle} className="preview-cycle">
                  <small>
                    {climb ? 'Trial' : 'Cycle'} {cycle + 1} ·{' '}
                    {steps.length - (cycle && once ? 1 : 0)} turns
                  </small>
                  <div>
                    {steps.slice(cycle && once ? 1 : 0).map((s, i) => (
                      <span key={i}>{s.label || s.stage || s.role}</span>
                    ))}
                  </div>
                </div>
              ))}
              {flow && <FlowSummary flow={flow} />}
              <p className="flow-hint">
                Goals can override this limit. Missing stage evidence blocks the run for inspection.
                Only Builders can request workspace edits.
              </p>
            </TabsContent>
          </Tabs>
        </div>
        <footer aria-live="polite">
          {problem ? (
            <p role="alert">{problem}</p>
          ) : (
            <span className="flow-hint">
              {count} {climb ? 'trial' : 'cycle'}
              {count === 1 ? '' : 's'} · up to {turns(count, plan)} turns
            </span>
          )}
          <Button disabled={!!problem || !draft.name.trim()}>Save team</Button>
        </footer>
      </form>
    </Dialog>
  )
}
