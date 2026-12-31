import { Trash2, Lightbulb, Heart, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useProjectWork } from './ProjectWork'
import type { Experience as History } from '../../shared/production/learning'

function Counts({ history }: { history: History }) {
  return (
    <ul className="grid gap-1 text-[13px]">
      {[...history.tools, ...history.flows].map(({ name, count }) => (
        <li key={name} className="flex items-center justify-between gap-3">
          <span>{name}</span>
          <span className="tabular-nums text-muted-foreground">
            {count} of {history.landed}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Experience() {
  const { desk, run } = useProjectWork()
  const history = desk.data?.experience
  if (!history) return <p role="status">Local memory unavailable.</p>
  const { preferences, stacks, stack, landed } = history
  return (
    <section aria-label="Team memory" className="grid min-w-0 gap-3 rounded-xl border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Team memory</h3>
        <small className="text-muted-foreground">On this device</small>
      </div>
      <p className="text-muted-foreground">
        In Team, say “I prefer short demos” or “Remember this workflow: test the API before building
        the form.” Start with “In this project,” to keep a note here.
      </p>
      {preferences.map((p) => {
        const Icon = { idea: Lightbulb, preference: Heart, workflow: ListChecks }[p.kind]
        return (
          <div key={p.id} className="flex min-w-0 items-center gap-3 border-t pt-2">
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1 wrap-anywhere">
              <small className="text-muted-foreground">
                {p.scope === 'personal' ? 'Across projects' : 'This project'} · {p.kind}
              </small>
              <p>{p.text}</p>
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={'Forget ' + p.text}
              title="Forget"
              onClick={() => run({ type: 'forget', id: p.id })}
            >
              <Trash2 />
            </Button>
          </div>
        )
      })}
      <div className="grid gap-2 border-t pt-3">
        <strong className="font-medium">Experience across projects</strong>
        <p className="text-xs text-muted-foreground">
          {stack.length ? 'Detected ' + stack.join(', ') + ' · ' : ''}
          {landed
            ? landed +
              ' verified local ' +
              (landed === 1 ? 'merge' : 'merges') +
              '. A change can use several stacks.'
            : 'Tool and workflow history appears after a verified merge.'}
        </p>
        {stacks.map((group) => (
          <details key={group.name}>
            <summary className="cursor-pointer py-1">
              {group.name} {stack.includes(group.name) ? ' · In this project' : ''} · {group.landed}{' '}
              {group.landed === 1 ? 'change' : 'changes'}
            </summary>
            <Counts history={group} />
          </details>
        ))}
        {landed > 0 && (
          <details open={!stacks.length}>
            <summary className="cursor-pointer py-1">All projects</summary>
            <Counts history={history} />
          </details>
        )}
      </div>
    </section>
  )
}
