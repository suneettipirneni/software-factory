import { ReviewLessons } from './ReviewLessons'
import { useEffect, useEffectEvent } from 'react'
import { FolderOpen, Globe, ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { RecordItem } from '../../shared/contracts'
import { skillKeys } from '../../shared/production/contracts'
import { promptNotes, noteWindow, type Memory } from '../../shared/production/learning'
import { installed } from '../../shared/production/training'
import { Counts, Preferences } from './Experience'
import { prompts } from './Interview'
import { ProjectError, useProjectWork } from './ProjectWork'

export function MemoryPage({ scope, agents }: { scope: Memory['scope']; agents: RecordItem[] }) {
  const { desk, run, visit } = useProjectWork()
  const refresh = useEffectEvent(() => void run({ type: 'read' }))
  // A teammate may have installed a skill since the last project refresh.
  useEffect(() => {
    refresh()
  }, [scope])
  const data = desk.data
  const history = data?.experience
  const project = scope === 'project'
  const Icon = project ? FolderOpen : Globe
  if (!data || !history)
    return (
      <div className="py-6 text-sm">
        <ProjectError />
        <p role="status">Local memory unavailable.</p>
        {!desk.error && (
          <Button size="sm" variant="outline" onClick={() => void run({ type: 'read' })}>
            Try again
          </Button>
        )}
      </div>
    )
  const notes = history.preferences.filter((n) => n.scope === scope)
  const included = new Set(promptNotes(history.preferences).map((n) => n.id))
  const rules = skillKeys.filter((k) => data.skills[k]?.trim())
  const skills = history.skills?.filter((s) => s.scope === (project ? 'project' : 'global')) ?? []
  const kits = history.toolkits?.filter((k) => k.scope === scope) ?? []
  const title = project ? 'Project memory' : 'Global memory'
  return (
    <section
      aria-label={title}
      className="memory-page mx-auto grid w-full max-w-3xl gap-7 pt-4 pb-10 text-sm wrap-anywhere"
    >
      <ProjectError />
      <header className="flex items-start gap-3">
        <div className="shrink-0 rounded-xl border bg-muted/40 p-2.5">
          <Icon className="size-5" />
        </div>
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p className="text-muted-foreground">
            {project
              ? 'Only for ' +
                desk.project?.split('/').pop() +
                '. Project feedback takes priority here.'
              : 'Shared across projects on this device.'}
          </p>
        </div>
      </header>
      <fieldset className="grid min-w-0 gap-7" disabled={desk.phase === 'writing'}>
        <section className="grid gap-2">
          <h3>
            Saved notes <span>{notes.length}</span>
          </h3>
          {notes.some((n) => !included.has(n.id)) && (
            <p className="text-muted-foreground">
              Routine prompts include the latest {noteWindow} notes across both scopes. Older notes
              are marked “Saved only”.
            </p>
          )}
          {notes.length === 0 && (
            <p className="text-muted-foreground">
              No saved notes yet. Try saying “
              {project
                ? 'In this project, I prefer mobile layouts first'
                : 'I prefer concise release notes'}
              ” in Team.
            </p>
          )}
          {/* Keep each editor mounted when the operator checks the other scope mid-edit. */}
          {(['project', 'personal'] as const).map((key) => (
            <div key={key} hidden={key !== scope}>
              <div className="grid gap-2">
                <Preferences
                  notes={history.preferences.filter((n) => n.scope === key)}
                  active={key === scope}
                  shared={included}
                />
              </div>
            </div>
          ))}
        </section>
        {(['project', 'personal'] as const).map((key) => (
          <div key={key} hidden={key !== scope} className={key === scope ? 'contents' : undefined}>
            <ReviewLessons
              active={key === scope}
              lessons={
                history.lessons?.filter(
                  (l) => l.scope === (key === 'project' ? 'project' : 'global'),
                ) ?? []
              }
            />
          </div>
        ))}
        {project && (
          <section className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3>
                Project guidance <span>{rules.length}</span>
              </h3>
              <Button size="xs" variant="ghost" onClick={() => visit('Skills')}>
                {rules.length ? 'Edit' : 'Set up'} project skills <ArrowUpRight />
              </Button>
            </div>
            {!rules.length && (
              <p className="text-muted-foreground">
                Add design principles, goals and research to guide the team.
              </p>
            )}
            {rules.map((k) => (
              <div key={k} className="border-t pt-2">
                <strong>{prompts[k].title}</strong>
                <p className="whitespace-pre-wrap">{data.skills[k]}</p>
              </div>
            ))}
          </section>
        )}
        <section className="grid gap-2">
          <h3>
            Agent skills <span>{skills.length}</span>
          </h3>
          {!skills.length && (
            <p className="text-muted-foreground">
              No {project ? 'project' : 'global'} skills yet. Teach a teammate a skill by name in
              Team.
            </p>
          )}
          {skills.map((s) => {
            const agent = agents.find((a) => a.id === s.agent)
            const overridden =
              !project && !installed(history.skills, s.agent).some((item) => item.id === s.id)
            return (
              <div key={s.id} className="border-t pt-2">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <strong>{s.name}</strong>
                  <span className="text-xs text-muted-foreground">
                    {agent?.name ?? s.agent} ·{' '}
                    {s.source === 'agent' ? 'Self-installed' : 'Taught by you'}
                    {(!agent || data.staffing?.excluded.includes(s.agent)) && ' · Off project'}
                    {overridden && ' · Project version used here'}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap">{s.guide}</p>
              </div>
            )
          })}
        </section>
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h3>
              Toolkits <span>{kits.length}</span>
            </h3>
            <Button size="xs" variant="ghost" onClick={() => visit('Skills')}>
              Manage toolkits <ArrowUpRight />
            </Button>
          </div>
          <p className="text-muted-foreground">
            {kits.length
              ? 'Agents draw on these packages, snippets and preferences when they match the task.'
              : 'No toolkits saved here yet.'}
          </p>
          {kits.map((kit) => (
            <div key={kit.id} className="grid gap-1 border-t pt-2">
              <strong>{kit.name}</strong>
              {kit.learned && (
                <small>
                  Learned from {kit.learned.landings} landings across {kit.learned.projects}{' '}
                  projects
                </small>
              )}
              {kit.items.map((i) => (
                <div key={i.kind + ':' + i.name}>
                  <span className="text-xs text-muted-foreground capitalize">{i.kind} · </span>
                  {i.name}
                  {i.value && (
                    <p
                      className="whitespace-pre-wrap"
                      style={i.kind === 'snippet' ? { fontFamily: 'monospace' } : undefined}
                    >
                      {i.value}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </section>
        {!project && history.landed > 0 && (
          <section className="grid gap-2">
            <h3>
              Past deliveries <span>{history.landed}</span>
            </h3>
            <Counts history={history} />
            {history.stacks.map((stack) => (
              <div key={stack.name} className="border-t pt-2">
                <strong>{stack.name}</strong>
                <Counts history={stack} />
              </div>
            ))}
          </section>
        )}
      </fieldset>
    </section>
  )
}
