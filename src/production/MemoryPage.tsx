import { SectionIndex } from '@/components/ui/SectionIndex'
import { BookOpen, Lightbulb, Layers, Wrench, ClipboardList, History } from 'lucide-react'
import './memoryBook.css'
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
  const lessons = history.lessons?.filter((l) => l.scope === (project ? 'project' : 'global')) ?? []
  const sections = [
    { id: 'notes', label: 'Saved notes', count: notes.length, icon: BookOpen },
    ...(lessons.length
      ? [{ id: 'lessons', label: 'Review lessons', count: lessons.length, icon: Lightbulb }]
      : []),
    ...(project
      ? [{ id: 'guidance', label: 'Guidance', count: rules.length, icon: ClipboardList }]
      : []),
    { id: 'training', label: 'Agent skills', count: skills.length, icon: Wrench },
    { id: 'toolkits', label: 'Toolkits', count: kits.length, icon: Layers },
    ...(!project && history.landed
      ? [{ id: 'history', label: 'Past deliveries', count: history.landed, icon: History }]
      : []),
  ]
  return (
    <section
      aria-label={title}
      className="memory-page mx-auto grid w-full max-w-5xl gap-7 pt-7 pb-10 text-sm wrap-anywhere"
    >
      <ProjectError />
      <header>
        <div className="memory-scope">
          <Icon size={15} />{' '}
          {project ? desk.project?.split('/').pop() : 'All projects on this device'}
        </div>
        <h2>{title}</h2>
        <p>
          {project
            ? 'Your team uses these preferences first when working here.'
            : 'Shared preferences and lessons follow you between projects.'}
        </p>
      </header>
      <div className="memory-book">
        <SectionIndex label="Memory contents" sections={sections} />
        <fieldset className="grid min-w-0 gap-7" disabled={desk.phase === 'writing'}>
          <section tabIndex={-1} id="notes" className="grid gap-2">
            <h3>
              Saved notes <span>{notes.length}</span>
            </h3>
            {notes.some((n) => !included.has(n.id)) && (
              <p className="text-muted-foreground">
                Routine prompts include the latest {noteWindow} notes across both scopes. Older
                notes are marked “Saved only”.
              </p>
            )}
            {notes.length === 0 && (
              <div className="memory-example">
                <p>Try this in Team chat</p>
                <blockquote>
                  “
                  {project
                    ? 'In this project, I prefer mobile layouts first.'
                    : 'I prefer concise release notes.'}
                  ”
                </blockquote>
                <p>Edit notes here or move them between project and global memory.</p>
              </div>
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
            <div
              key={key}
              hidden={key !== scope}
              className={key === scope ? 'contents' : undefined}
            >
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
            <section tabIndex={-1} id="guidance" className="grid gap-2">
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
          <section tabIndex={-1} id="training" className="grid gap-2">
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
          <section tabIndex={-1} id="toolkits" className="grid gap-2">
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
            <section tabIndex={-1} id="history" className="grid gap-2">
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
      </div>
    </section>
  )
}
