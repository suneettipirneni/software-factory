import { agentExpertise } from '../../shared/contracts'
import { expertiseList } from './agentProfiles'
import { AgentRuntime } from './AgentRuntime'
import { modelId } from '../../shared/models'
import { agentInstructionLimit, builtins, roles } from '../../shared/pipelines'
import { useState } from 'react'
import { toast } from 'sonner'
import { Choice, Dialog } from '../ui'
import { Button } from '@/components/ui/button'
import { FieldGroup, Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { localMinute, intervals, resumeTime } from '../../shared/schedule'
import { matchingReference } from './resourceTools'
import { SchedulePreview } from './SchedulePreview'
import { duplicateName } from './knowledge'
import { consumers } from './LibraryPreview'
import type { Library, RecordItem } from './library'

type EditorProps = {
  initial: RecordItem
  library: Library
  noun: string
  deleting: boolean
  onSaved: () => void
  onClose: () => void
}

export function LibraryEditor({ initial, library, noun, deleting, onSaved, onClose }: EditorProps) {
  const existing = library.visible.find((r) => r.id === initial.id)
  const [opened] = useState(existing)
  const [confirmed, confirm] = useState(false)
  const scoped = initial.kind === 'Knowledge' || initial.kind === 'Playbooks'
  const [edit, setEdit] = useState(() =>
    scoped && !existing && !initial.repo ? { ...initial, repo: library.repo } : initial,
  )
  const [areas, setAreas] = useState(initial.expertise?.join(', ') || '')
  const expertise = expertiseList(areas)
  const [invalidRuntime, setInvalidRuntime] = useState(false)
  const kind = initial.kind
  const tooLong = kind === 'Agents' && edit.body.length > agentInstructionLimit
  const links = existing ? consumers(existing, library.visible) : []
  const crossRename =
    kind === 'Agents' &&
    existing &&
    edit.name.trim() !== existing.name &&
    library.data.some(
      (i) =>
        i.kind === 'Playbooks' && i.profile === existing.name && i.repo && i.repo !== library.repo,
    )
  const needsConfirmation = !!((existing && scoped && !existing.repo) || crossRename)
  const confirmation = needsConfirmation && (
    <Field orientation="horizontal">
      <Checkbox
        id="shared-confirm"
        checked={confirmed}
        onCheckedChange={(value) => confirm(value === true)}
      />
      <FieldLabel htmlFor="shared-confirm">
        {crossRename
          ? 'Rename this agent in all linked projects'
          : deleting
            ? 'Remove this resource from all projects'
            : 'Update this resource in all projects'}
      </FieldLabel>
    </Field>
  )
  const invalidExpertise = kind === 'Agents' && !agentExpertise.safeParse(expertise).success
  const blocked =
    (!deleting && invalidExpertise) || opened !== existing || (needsConfirmation && !confirmed)
  const auto = kind === 'Automations'
  const match = matchingReference(library.list('Knowledge'), edit)
  const books = library.list('Playbooks')
  const agents = library.list('Agents')
  function patch(change: Partial<RecordItem>) {
    setEdit((prev) => ({ ...prev, ...change }))
  }
  return (
    <Dialog
      close={onClose}
      decision={deleting}
      initialFocus={deleting ? 'cancel-resource-removal' : undefined}
      title={deleting ? 'Remove ' + edit.name + '?' : (existing ? 'Edit ' : 'New ') + noun}
    >
      {opened !== existing && <p role="alert">This item changed. Reopen it to continue.</p>}
      {deleting ? (
        <>
          {kind === 'Knowledge' && (
            <p>
              Removing this reference also removes its {(edit.history?.length || 0) + 1} saved{' '}
              {edit.history?.length || 0 ? 'versions' : 'version'}. Existing sessions keep their
              prompts.
            </p>
          )}
          {confirmation}
          <div className="flex flex-wrap justify-end gap-2">
            <Button id="cancel-resource-removal" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={blocked}
              variant="destructive"
              onClick={() => {
                if (library.remove(edit.id, confirmed)) onClose()
              }}
            >
              Remove {noun}
            </Button>
          </div>
        </>
      ) : (
        <form
          className="library-editor"
          onSubmit={(e) => {
            e.preventDefault()
            if (blocked || invalidRuntime || tooLong || !edit.body.trim() || !edit.name.trim())
              return
            if (kind === 'Agents' && !modelId.optional().safeParse(edit.model).success) {
              toast.error('Choose a valid Codex model ID.')
              return
            }
            if (
              kind === 'Agents' &&
              Object.entries(builtins).some(
                ([role, id]) =>
                  role.toLowerCase() === edit.name.trim().toLowerCase() && edit.id !== id,
              )
            ) {
              toast.error('Choose a name distinct from another built-in role.')
              return
            }
            if (duplicateName(library.data, edit)) {
              toast.error('Choose a unique name.')
              return
            }
            if (kind === 'Agents' && ['factory', 'you'].includes(edit.name.trim().toLowerCase())) {
              toast.error('Choose a name distinct from the team system and operator.')
              return
            }
            if (
              auto &&
              edit.enabled &&
              (!edit.next || (edit.next !== existing?.next && edit.next <= Date.now()))
            ) {
              toast.error('Choose a future start time.')
              return
            }
            if (
              library.save(
                {
                  ...edit,
                  ...(kind === 'Agents'
                    ? { expertise, jobTitle: edit.jobTitle?.trim() || undefined }
                    : {}),
                  name: edit.name.trim(),
                  next: auto ? edit.next : undefined,
                },
                confirmed || (scoped && !existing && !edit.repo),
              )
            )
              onSaved()
          }}
        >
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input
                id="name"
                required
                maxLength={62}
                value={edit.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            {kind === 'Agents' && (
              <Field>
                <FieldLabel htmlFor="jobTitle">Job title</FieldLabel>
                <Input
                  id="jobTitle"
                  placeholder="e.g. Product designer"
                  maxLength={60}
                  value={edit.jobTitle ?? ''}
                  onChange={(e) => patch({ jobTitle: e.target.value })}
                />
              </Field>
            )}
            {auto ? (
              <>
                {books.length ? (
                  <Field>
                    <FieldLabel>Playbook</FieldLabel>
                    <Choice
                      label="Playbook"
                      options={books.map((b) => b.name)}
                      value={books.find((b) => b.id === edit.body)?.name || ''}
                      onChange={(name) =>
                        patch({ body: books.find((b) => b.name === name)?.id || '' })
                      }
                    />
                  </Field>
                ) : (
                  <Badge>Create a playbook first</Badge>
                )}
                <Field>
                  <FieldLabel>Repeat</FieldLabel>
                  <Choice
                    label="Repeat"
                    options={['Once', ...Object.keys(intervals)]}
                    value={edit.cadence!}
                    onChange={(cadence) => patch({ cadence: cadence as RecordItem['cadence'] })}
                  />
                </Field>
                <Field orientation="horizontal">
                  <Switch
                    id="enabled"
                    checked={!!edit.enabled}
                    onCheckedChange={(enabled) =>
                      patch({
                        enabled,
                        next: resumeTime(edit, Date.now()),
                      })
                    }
                  />
                  <FieldLabel htmlFor="enabled">Enable schedule for {library.repo}</FieldLabel>
                </Field>
                {edit.enabled && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="next-occurrence">Next run</FieldLabel>
                      <Input
                        id="next-occurrence"
                        type="datetime-local"
                        required
                        value={edit.next ? localMinute(edit.next) : ''}
                        onChange={(e) =>
                          patch({
                            next: e.target.value ? new Date(e.target.value).getTime() : undefined,
                          })
                        }
                      />
                    </Field>
                    <SchedulePreview item={edit} />
                    <p className="text-xs text-muted-foreground">
                      Runs enter the local queue for approval.{' '}
                      {edit.cadence !== 'Once' && 'Missed runs are combined into one task.'}
                    </p>
                  </>
                )}
              </>
            ) : (
              <Field>
                <FieldLabel htmlFor="body">
                  {kind === 'Knowledge' ? 'Reference text' : 'Instructions'}
                </FieldLabel>
                <Textarea
                  className="min-h-36 max-h-[40dvh] leading-relaxed"
                  rows={6}
                  id="body"
                  aria-invalid={tooLong}
                  aria-describedby={kind === 'Agents' ? 'instruction-length' : undefined}
                  value={edit.body}
                  required
                  onChange={(e) => patch({ body: e.target.value })}
                />
                {kind === 'Agents' && (
                  <p
                    id="instruction-length"
                    className={
                      tooLong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
                    }
                    role={tooLong ? 'alert' : undefined}
                  >
                    {tooLong
                      ? 'Shorten instructions by ' +
                        (edit.body.length - agentInstructionLimit).toLocaleString() +
                        ' characters to save this agent.'
                      : edit.body.length.toLocaleString() +
                        ' / ' +
                        agentInstructionLimit.toLocaleString() +
                        ' characters'}
                  </p>
                )}
              </Field>
            )}
            {kind === 'Agents' && (
              <>
                {!Object.values(builtins).includes(edit.id) && (
                  <Field>
                    <FieldLabel>Default role</FieldLabel>
                    <Choice
                      label="Default role"
                      options={[...roles]}
                      value={edit.role || 'Builder'}
                      onChange={(role) => patch({ role: roles.find((r) => r === role) })}
                    />
                  </Field>
                )}
                <Field>
                  <FieldLabel htmlFor="expertise">Expertise</FieldLabel>
                  <Input
                    id="expertise"
                    value={areas}
                    onChange={(event) => setAreas(event.target.value)}
                    placeholder="React, API design, accessibility"
                    aria-invalid={invalidExpertise}
                    aria-describedby="expertise-help"
                  />
                  <p
                    id="expertise-help"
                    className={
                      invalidExpertise
                        ? 'text-xs text-destructive'
                        : 'text-xs text-muted-foreground'
                    }
                    role={invalidExpertise ? 'alert' : undefined}
                  >
                    Separate up to 12 areas with commas. Each can have up to 40 characters.
                  </p>
                </Field>
                <AgentRuntime onInvalidChange={setInvalidRuntime} value={edit} onChange={patch} />
              </>
            )}
            {kind === 'Playbooks' && (
              <Field>
                <FieldLabel>Default agent</FieldLabel>
                <Choice
                  label="Default agent"
                  options={agents.map((a) => a.name)}
                  value={edit.profile || 'Builder'}
                  onChange={(profile) => patch({ profile })}
                />
              </Field>
            )}
            {kind === 'Agents' && (
              <p className="text-xs text-muted-foreground">
                Effort guides how long Codex reasons. Set file permissions when you start each
                session.
              </p>
            )}
            {match && (
              <p className="text-sm text-amber-300" role="status">
                This text also appears in “{match.name}”.
              </p>
            )}
            {kind === 'Knowledge' && existing && (
              <p className="text-xs text-muted-foreground">
                Current version {(existing.history?.length || 0) + 1} · Changes are saved as a new
                version.
              </p>
            )}
            {kind === 'Knowledge' && (
              <p className="text-xs text-muted-foreground">
                {edit.repo || 'All projects'} · {edit.body.length.toLocaleString()} characters ·
                Only attached when selected.
              </p>
            )}
            {existing && links.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Used by {links.map((r) => r.name).join(', ')}
              </p>
            )}
            {scoped && !existing && (
              <Field orientation="horizontal">
                <Checkbox
                  id="shared-create"
                  checked={!edit.repo}
                  onCheckedChange={(v) =>
                    patch({ repo: v === true ? undefined : initial.repo || library.repo })
                  }
                />
                <FieldLabel htmlFor="shared-create">Share with all projects</FieldLabel>
              </Field>
            )}
            {kind === 'Playbooks' && (
              <p className="text-xs text-muted-foreground">{edit.repo || 'All projects'}</p>
            )}
            {confirmation}
            <Button
              disabled={
                blocked || invalidRuntime || tooLong || !edit.name.trim() || !edit.body.trim()
              }
            >
              Save {noun}
            </Button>
          </FieldGroup>
        </form>
      )}
    </Dialog>
  )
}
