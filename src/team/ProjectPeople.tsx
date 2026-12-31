import { installed } from '../../shared/production/training'
import { PersonSkills } from './PersonSkills'
import { useState } from 'react'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { agentRole } from '../../shared/pipelines'
import type { RecordItem } from '../../shared/contracts'
import { useProjectWork } from '../production/ProjectWork'
import { Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'

export function ProjectPeople({ agents }: { agents: RecordItem[] }) {
  const [open, setOpen] = useState(false)
  const [query, find] = useState('')
  const { desk, run } = useProjectWork()
  const staffing = desk.data?.staffing
  if (!desk.data) return null
  const matching = new Set(
    agents
      .filter((a) =>
        [
          a.name,
          a.jobTitle,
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
  const working =
    desk.data.tickets.some((t) => t.phase === 'researching' || t.phase === 'building') ||
    desk.data.trials.some((t) => t.phase === 'running')
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        title="Project team"
        aria-label="Project team"
        onClick={() => {
          setOpen(true)
          void run({ type: 'read' })
        }}
      >
        <Users />
      </Button>
      {open && (
        <Dialog
          title="Project team"
          close={() => setOpen(false)}
          description="Factory matches each goal to available specialists. Prioritize people for this project or leave them off future assignments. You can still message anyone directly."
        >
          <input
            type="search"
            value={query}
            onChange={(e) => find(e.target.value)}
            aria-label="Find a specialist"
            placeholder="Search by name, job or expertise"
            className="w-full rounded-md border px-3 py-2 text-sm"
          />
          {desk.error && (
            <p className="text-xs text-warning" role="alert">
              {desk.error}
            </p>
          )}
          <div className="grid min-h-0 gap-2 overflow-y-auto pr-1">
            {working && (
              <p role="status" className="text-xs text-muted-foreground">
                The current team is working. Change assignments after this run.
              </p>
            )}
            {matching.size === 0 && (
              <p role="status" className="text-sm text-muted-foreground">
                No specialists match this search.
              </p>
            )}
            {agents.map((a) => (
              <div
                style={matching.has(a.id) ? undefined : { display: 'none' }}
                key={a.id}
                className="flex min-w-0 flex-wrap items-center gap-3 border-b py-3 last:border-0"
              >
                <Portrait name={agentRole(a)} />
                <div className="min-w-32 flex-1 text-sm wrap-anywhere">
                  <strong className="font-medium">{a.name}</strong>{' '}
                  <span className="text-muted-foreground">· {a.jobTitle ?? agentRole(a)}</span>
                  <p className="text-xs text-muted-foreground">
                    {a.expertise?.join(' · ') || 'Generalist'}
                  </p>
                  <PersonSkills person={a} />
                </div>
                <select
                  className="rounded-md border bg-background px-2 py-1.5 text-xs"
                  aria-label={'Assignment for ' + a.name}
                  value={
                    staffing?.excluded.includes(a.id)
                      ? 'exclude'
                      : staffing?.included.includes(a.id)
                        ? 'include'
                        : 'auto'
                  }
                  disabled={working || desk.phase === 'writing'}
                  onChange={(e) =>
                    void run({
                      type: 'staff',
                      id: a.id,
                      mode: e.currentTarget.value as 'auto' | 'include' | 'exclude',
                    })
                  }
                >
                  <option value="auto">Auto assign</option>
                  <option value="include">Prioritize</option>
                  <option value="exclude">Off project</option>
                </select>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
}
