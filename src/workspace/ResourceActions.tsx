import {taskName} from '../tasks/identity.ts'
import { useRef, useState } from 'react'
import { Clock3, FileUp, History, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Menu, Dialog } from '../ui'
import type { Task } from '../tasks/types'
import type { Library, Collection, RecordItem } from './library'
import { importReference, playbookFromSession, specialists } from './resourceTools'
import { newest } from '../tasks/metrics'

type Actions = {
  kind: Collection
  library: Library
  tasks: Task[]
  create: (values: Partial<RecordItem>) => void
}

export function ResourceActions({ kind, library, tasks, create }: Actions) {
  const [selecting, select] = useState(false)
  const [search, setSearch] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const [conflict, setConflict] = useState<{ record: RecordItem; body: string }>()
  if (kind === 'Knowledge')
    return (
      <>
        <input
          type="file"
          ref={picker}
          hidden
          aria-label="Local reference file"
          accept=".md,.markdown,.txt"
          onChange={async (event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            try {
              const imported = await importReference(file)
              const record = library
                .list('Knowledge')
                .find((r) => r.name.trim().toLowerCase() === imported.name.toLowerCase())
              if (record) setConflict({ record, body: imported.body })
              else create(imported)
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Unable to read document.')
            }
          }}
        />
        <Button variant="outline" onClick={() => picker.current?.click()}>
          <FileUp data-icon="inline-start" /> Import file
        </Button>
        {conflict && (
          <Dialog decision title="Reference already exists" close={() => setConflict(undefined)}>
            <p>
              “{conflict.record.name}” is saved in {conflict.record.repo || 'all projects'}. Review
              the imported text before saving.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                create({ name: conflict.record.name.slice(0, 54) + ' copy', body: conflict.body })
                setConflict(undefined)
              }}
            >
              Create a separate copy
            </Button>
            {conflict.record.body === conflict.body ? (
              <p className="text-muted-foreground">
                The imported text matches the current version.
              </p>
            ) : (
              <Button
                onClick={() => {
                  create({ ...conflict.record, body: conflict.body })
                  setConflict(undefined)
                }}
              >
                Review as new version
              </Button>
            )}
          </Dialog>
        )}
      </>
    )
  if (kind === 'Agents')
    return (
      <Menu
        trigger={
          <>
            <Sparkles data-icon="inline-start" />
            Specialists
          </>
        }
        label="Specialist templates"
        chevron
      >
        {specialists.map((agent) => (
          <DropdownMenuItem
            key={agent.name}
            onSelect={() => create({ ...agent, jobTitle: agent.name })}
          >
            {agent.name}
          </DropdownMenuItem>
        ))}
      </Menu>
    )
  if (kind === 'Automations') {
    const active = library.list(kind).filter((r) => r.enabled)
    if (!active.length) return null
    return (
      <>
        <Button variant="outline" onClick={() => select(true)}>
          <Clock3 data-icon="inline-start" /> Pause all
        </Button>
        {selecting && (
          <Dialog decision title="Pause all schedules?" close={() => select(false)}>
            <p>
              Pause {active.length} active {active.length === 1 ? 'schedule' : 'schedules'} in{' '}
              {library.repo}. Existing queue entries will remain available.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => select(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  active.forEach((item) => library.save({ ...item, enabled: false }))
                  select(false)
                }}
              >
                Pause schedules
              </Button>
            </div>
          </Dialog>
        )}
      </>
    )
  }

  const sources = tasks
    .filter(
      (task) =>
        task.source !== 'Transcript' &&
        [task.title, task.profile, task.repo]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort(newest)
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setSearch('')
          select(true)
        }}
      >
        <History data-icon="inline-start" /> From session
      </Button>
      {selecting && (
        <Dialog title="Turn a session into a playbook" close={() => select(false)}>
          <p className="text-muted-foreground">
            Review the task, plan and acceptance criteria before saving. Transcripts, attachments
            and tool output stay in the session.
          </p>
          <Input
            type="search"
            aria-label="Find source session"
            placeholder="Search by task, project or agent…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="resource-sources">
            {sources.map((task) => (
              <Button
                key={task.id}
                variant="ghost"
                onClick={() => {
                  create(playbookFromSession(task, library.list('Agents')))
                  select(false)
                }}
              >
                <span className="truncate">{task.title}</span>
                <small>
                  {taskName(task)} · {task.repo} · {task.stage}
                </small>
              </Button>
            ))}
            {!sources.length && <p>No matching sessions in this view.</p>}
          </div>
        </Dialog>
      )}
    </>
  )
}
