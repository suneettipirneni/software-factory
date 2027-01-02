import { useInheritedModel } from '../workspace/inheritedModel'
import { useState } from 'react'
import { Cpu, Pencil } from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import { Dialog } from '../ui'
import { AgentRuntime } from '../workspace/AgentRuntime'
import type { Library } from '../workspace/library'
import type { RecordItem } from '../../shared/contracts'
import { runtime } from '../../shared/models'
import './runtimeEditor.css'

export function RuntimeLabel({
  person,
  edit,
}: {
  person: RecordItem
  edit?: (person: RecordItem) => void
}) {
  const inheritedModel = useInheritedModel()
  const model = person.model || inheritedModel
  const effort = person.effort ?? 'medium'
  const title = model + ' · ' + effort + ' effort'
  if (!edit) return <p className="text-xs wrap-anywhere">{title}</p>
  return (
    <Pressable
      type="button"
      className="person-runtime"
      title={title}
      aria-label={'Change model and effort for ' + person.name + ' · ' + title}
      aria-haspopup="dialog"
      onClick={() => edit(person)}
    >
      <Cpu />
      <span className="truncate">{model}</span>
      <span>· {effort}</span>
      <Pencil />
    </Pressable>
  )
}

export function RuntimeEditor({
  person,
  library,
  close,
}: {
  person: RecordItem
  library: Library
  close: () => void
}) {
  const [draft, set] = useState({ model: person.model, effort: person.effort ?? 'medium' })
  const [invalid, validate] = useState(false)
  const parsed = runtime.safeParse({ ...draft, model: draft.model?.trim() || undefined })
  const current = library.list('Agents').find((a) => a.id === person.id)
  const stale = current !== person
  const changed =
    parsed.success &&
    (parsed.data.model !== person.model || parsed.data.effort !== (person.effort ?? 'medium'))
  const ready = !stale && !invalid && changed
  return (
    <Dialog title={'Model and effort · ' + person.name} close={close}>
      <form
        className="profile-runtime-editor grid min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready && parsed.success && library.setAgentRuntime(person, parsed.data)) close()
        }}
      >
        <p className="text-sm text-muted-foreground">
          Defaults for new work {person.repo ? 'in this project' : 'across all projects'}. Explicit
          assignments and independent review requirements take priority.
        </p>
        <AgentRuntime
          value={draft}
          onChange={(next) => set((old) => ({ ...old, ...next }))}
          onInvalidChange={validate}
        />
        {stale ? (
          <p role="alert">The profile changed. Reopen it to edit the latest settings.</p>
        ) : (
          !parsed.success && (
            <p role="alert">
              Enter a valid model ID or leave it blank to inherit the configured model.
            </p>
          )
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready}>
            Save defaults
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
