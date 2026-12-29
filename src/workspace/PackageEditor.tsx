import type { RecordItem } from './library'
import { useState } from 'react'
import { ListOrdered, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Choice, Dialog } from '../ui'
import { packages, type Report } from './packages'
import { DependencyPicker } from './Dependencies'
import { validateGraph } from '../../shared/deliveries'
import type { useTasks } from '../tasks/useTasks'

type Package = ReturnType<typeof packages>[number] & { id: number; requires: number[] }
export function PackageEditor({
  report,
  agents,
  store,
  close,
  queued,
}: {
  report: Report
  agents: RecordItem[]
  store: ReturnType<typeof useTasks>
  close: () => void
  queued: () => void
}) {
  const [rows, set] = useState<Package[]>(() =>
    packages(report).map((row, i) => ({ ...row, id: i + 1, requires: [] })),
  )
  const [agent, assign] = useState(() => agents.find((a) => a.id === 'build') || agents[0])
  const selected = rows.filter((p) => p.selected)
  function patch(id: number, changes: Partial<Package>) {
    set(rows.map((row) => (row.id === id ? { ...row, ...changes } : row)))
  }
  function chain(enabled: boolean) {
    let previous: number | undefined
    set(
      rows.map((row) => {
        const requires = enabled && row.selected && previous ? [previous] : []
        if (row.selected) previous = row.id
        return { ...row, requires }
      }),
    )
  }
  let error = ''
  try {
    validateGraph(selected)
  } catch (e) {
    error = (e as Error).message
  }
  function submit() {
    validateGraph(selected)
    const ids = new Map(
      selected.map((row) => [
        row.id,
        store.enqueue(
          row.title.trim(),
          row.body.trim() || row.title,
          report.repo,
          agent,
          undefined,
          report.id,
        ).id,
      ]),
    )
    // All updates are batched in this event. Only persisted session IDs leave the editor.
    for (const row of selected)
      if (row.requires.length)
        store.update(ids.get(row.id)!, { requires: row.requires.map((id) => ids.get(id)!) })
    queued()
  }
  return (
    <Dialog
      title="Review work packages"
      close={close}
      description={report.repo + ' · ' + report.title}
    >
      <div className="package-editor">
        <header>
          <Choice
            label="Assigned agent"
            options={agents.map((a) => a.name)}
            value={agent.name}
            onChange={(name) => assign(agents.find((a) => a.name === name)!)}
          />
          {rows.length > 1 && (
            <>
              <Button variant="outline" onClick={() => chain(true)}>
                <ListOrdered />
                Run in order
              </Button>
              <Button
                variant="ghost"
                title="Clear dependencies"
                size="icon"
                onClick={() => chain(false)}
              >
                <Unlink />
              </Button>
            </>
          )}
        </header>
        <p>Linked packages wait for approval. Starting each session is a separate action.</p>
        {rows.map((row) => (
          <section className="package" key={row.id}>
            <header>
              <Checkbox
                aria-label={'Include task ' + row.id}
                checked={row.selected}
                onCheckedChange={(v) => patch(row.id, { selected: !!v })}
              />
              <Input
                aria-label={'Task ' + row.id}
                value={row.title}
                onChange={(e) => patch(row.id, { title: e.target.value })}
              />
            </header>
            {row.selected && (
              <>
                <Textarea
                  aria-label={'Instructions ' + row.id}
                  value={row.body}
                  onChange={(e) => patch(row.id, { body: e.target.value })}
                />
                <div className="package-links">
                  <DependencyPicker
                    row={row}
                    options={rows.filter((t) => t.selected || row.requires.includes(t.id))}
                    change={(requires) => patch(row.id, { requires })}
                  />
                  <span>{row.requires.map((id) => rows[id - 1].title).join(', ')}</span>
                </div>
              </>
            )}
          </section>
        ))}
        <footer>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button
            disabled={!selected.length || !!error || selected.some((row) => !row.title.trim())}
            onClick={submit}
          >
            Queue {selected.length} {selected.length === 1 ? 'task' : 'tasks'}
          </Button>
        </footer>
      </div>
    </Dialog>
  )
}
