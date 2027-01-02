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
  const policy = library.policy
  const inherited = policy?.supported ? policy.assign({ ...person, model: undefined }) : undefined
  const preset = inherited && {
    usage: policy.usage,
    allowed: policy.allowed,
    model: inherited.model,
    effort: inherited.effort,
  }
  const saved = library.data?.find((row) => row.id === person.id) ?? person
  const pin = preset && !preset.allowed.includes(saved.model ?? '') ? undefined : saved.model
  const [draft, set] = useState({ model: pin, effort: person.effort ?? 'medium' })
  const [invalid, validate] = useState(false)
  const parsed = runtime.safeParse({ ...draft, model: draft.model?.trim() || undefined })
  const current = library.list('Agents').find((a) => a.id === person.id)
  const stale = current !== person
  const changed =
    parsed.success &&
    (parsed.data.model !== saved.model || parsed.data.effort !== (person.effort ?? 'medium'))
  const ready = !stale && !invalid && changed && !policy?.blocked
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
          preset={preset}
          value={draft}
          onChange={(next) => set((old) => ({ ...old, ...next }))}
          onInvalidChange={validate}
        />
        {preset && (
          <p className="text-xs text-muted-foreground">
            {pin === undefined && saved.model
              ? saved.model + ' is saved but outside ' + policy.usage + '. '
              : ''}
            Changing effort pins this model. Choose the {policy.usage} team option to reset both.
          </p>
        )}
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
