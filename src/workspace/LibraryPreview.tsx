import { agentRole, resolveAgent } from '../../shared/pipelines'
import { useState } from 'react'
import { BookOpen, Bot, CalendarClock, Copy, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import { SchedulePreview } from './SchedulePreview'
import type { Task } from '../tasks/types'
import { Choice, Dialog } from '../ui'
import { copy } from '../transcript/copy'
import { buildPrompt, type Draft, type Library, type RecordItem } from './library'

export function consumers(item: RecordItem, records: RecordItem[]) {
  if (item.kind === 'Agents')
    return records.filter((r) => r.kind === 'Playbooks' && r.profile === item.name)
  if (item.kind === 'Playbooks')
    return records.filter((r) => r.kind === 'Automations' && r.body === item.id)
  return []
}
type PreviewProps = {
  item: RecordItem
  library: Library
  onClose: () => void
  onRun: (draft: Draft) => void
  tasks: Task[]
  show: (task: Task) => void
  onSelect: (item: RecordItem) => void
}

export function LibraryPreview({
  item,
  library,
  onClose,
  onRun,
  onSelect,
  tasks,
  show,
}: PreviewProps) {
  const [title, setTitle] = useState(item.name)
  const linked =
    item.kind === 'Automations'
      ? library.visible.find((b) => b.kind === 'Playbooks' && b.id === item.body)
      : item.kind === 'Playbooks'
        ? item
        : undefined
  const agents = library.list('Agents')
  const books = library.list('Playbooks')
  const notes = library.list('Knowledge')
  const [role, setRole] = useState(
    item.kind === 'Agents'
      ? item.name
      : linked?.profile || resolveAgent(agents, 'Builder')?.name || 'Builder',
  )
  const [bookId, setBookId] = useState(linked?.id)
  const [selected, setSelected] = useState<string[]>(item.kind === 'Knowledge' ? [item.id] : [])
  const agent = resolveAgent(agents, role)
  const book = books.find((b) => b.id === bookId)
  const prompt = agent
    ? buildPrompt(
        title.trim(),
        '',
        agent,
        book,
        notes.filter((note) => selected.includes(note.id)),
      )
    : ''
  const related = consumers(item, library.visible)
  if (item.kind === 'Automations' && linked) related.unshift(linked)
  const defaultRole = agents.find((a) => a.name === linked?.profile)
  if (linked && defaultRole) related.unshift(defaultRole)
  const otherProject = !!item.repo && item.repo !== library.repo
  return (
    <Dialog title={item.name} close={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{item.kind}</Badge>
        <span className="text-muted-foreground">
          {item.repo || 'All projects'} · {agent?.name || 'Missing agent'}
        </span>
      </div>
      <Tabs defaultValue="instructions" className="resource-preview">
        <TabsList>
          <TabsTrigger value="instructions">Instructions</TabsTrigger>
          <TabsTrigger value="preview">Test prompt</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="instructions" className="flex flex-col gap-4">
          {item.kind === 'Agents' && (
            <p>
              {[item.jobTitle, agentRole(item), ...(item.expertise ?? [])]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <p className="max-h-56 overflow-y-auto whitespace-pre-wrap leading-relaxed">
            {linked?.body || (item.kind === 'Automations' ? 'Missing playbook' : item.body)}
          </p>
          {item.kind === 'Automations' && <SchedulePreview item={item} />}
          {!!related.length && (
            <div className="flex flex-col gap-1">
              <h3>Linked records</h3>
              {related.map((record) => {
                const Icon =
                  record.kind === 'Agents'
                    ? Bot
                    : record.kind === 'Playbooks'
                      ? BookOpen
                      : CalendarClock
                return (
                  <Button
                    key={record.id}
                    variant="ghost"
                    className="justify-start"
                    onClick={() => onSelect(record)}
                  >
                    <Icon data-icon="inline-start" />
                    <span className="truncate">{record.name}</span>
                    <span className="ml-auto truncate text-muted-foreground">
                      {record.repo || record.kind}
                    </span>
                  </Button>
                )
              })}
            </div>
          )}
        </TabsContent>
        <TabsContent value="activity">
          <div className="resource-sources">
            {item.kind === 'Automations' && (
              <p className="text-muted-foreground">
                Runs linked to this automation, including earlier names.
              </p>
            )}
            {!tasks.length && (
              <p className="text-muted-foreground">No matching sessions in this view.</p>
            )}
            {tasks.map((task) => (
              <Button key={task.id} variant="ghost" onClick={() => show(task)}>
                <span className="truncate">{task.title}</span>
                <small>
                  {task.stage} · {task.repo} ·{' '}
                  {task.createdAt ? new Date(task.createdAt).toLocaleString() : task.source}
                </small>
              </Button>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="preview" className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor="try-title">Example session title</FieldLabel>
            <Input
              id="try-title"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <div className="resource-prompt">
            <Field>
              <FieldLabel>Agent</FieldLabel>
              <Choice
                label="Preview agent"
                value={role}
                options={agents.map((a) => a.name)}
                onChange={setRole}
              />
            </Field>
            <Field>
              <FieldLabel>Playbook</FieldLabel>
              <Choice
                label="Preview playbook"
                value={book?.name || 'No playbook'}
                options={['No playbook', ...books.map((b) => b.name)]}
                onChange={(name) => setBookId(books.find((b) => b.name === name)?.id)}
              />
            </Field>
          </div>
          {notes.length > 0 && (
            <fieldset className="resource-references">
              <legend>Knowledge · {selected.length} attached</legend>
              {notes.map((note) => (
                <label key={note.id}>
                  <Checkbox
                    checked={selected.includes(note.id)}
                    onCheckedChange={(checked) =>
                      setSelected((prev) =>
                        checked ? [...prev, note.id] : prev.filter((id) => id !== note.id),
                      )
                    }
                  />
                  <span className="truncate">{note.name}</span>
                </label>
              ))}
            </fieldset>
          )}
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs">
            {prompt}
          </pre>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(prompt)}>
              <Copy data-icon="inline-start" />
              Copy prompt
            </Button>
            <span className="text-xs text-muted-foreground">
              {prompt.length.toLocaleString()} characters · Local preview
            </span>
          </div>
        </TabsContent>
      </Tabs>
      {prompt.length > 65000 && (
        <p role="alert">Detach references to fit the 65,000-character prompt limit.</p>
      )}
      {otherProject ? (
        <p>Switch to {item.repo} to start this workflow.</p>
      ) : (
        <Button
          disabled={
            !title.trim() ||
            !agent ||
            prompt.length > 65000 ||
            (!linked && item.kind === 'Automations')
          }
          onClick={() =>
            onRun({
              automationId: item.kind === 'Automations' ? item.id : undefined,
              repo: library.repo,
              title: title.trim(),
              profile: role,
              profileId: agent?.id,
              playbook: book?.id,
              references: notes.filter((n) => selected.includes(n.id)).map((n) => n.id),
            })
          }
        >
          <Play data-icon="inline-start" />
          Open as draft
        </Button>
      )}
    </Dialog>
  )
}
