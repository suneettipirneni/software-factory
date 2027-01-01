import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useState, useRef } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { RecordItem } from '../../shared/contracts'
import { catalog, trainingChange } from '../../shared/production/training'
import { useProjectWork } from '../production/ProjectWork'

export function PersonSkills({ person }: { person: RecordItem }) {
  const { desk, run } = useProjectWork()
  const revision = useRef(0)
  const [scope, setScope] = useState<'global' | 'project'>('project')
  const [name, title] = useState('')
  const [guide, edit] = useState('')
  const [remove, ask] = useState<string>()
  const [error, warn] = useState('')
  const skills = desk.data?.experience?.skills?.filter((s) => s.agent === person.id) ?? []
  const existing = skills.find(
    (s) => s.scope === scope && s.name.toLowerCase() === name.trim().toLowerCase(),
  )
  const writing = desk.phase === 'writing'
  return (
    <div className="mt-1 text-xs">
      {skills.map((s) => (
        <div key={s.id} className="my-1 flex flex-wrap items-start gap-1">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer text-muted-foreground">
              {s.name} · {s.scope === 'project' ? 'Project' : 'Global'}
              {s.source === 'agent' ? ' · Self-installed' : ''}
            </summary>
            <p className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap">{s.guide}</p>
          </details>
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={writing}
            aria-label={'Remove ' + s.scope + ' ' + s.name + ' from ' + person.name}
            onClick={() => ask(remove === s.id ? undefined : s.id)}
          >
            <X />
          </Button>
          {remove === s.id && (
            <div role="status" className="basis-full py-1">
              {s.scope === 'global'
                ? 'Remove this skill for ' + person.name + ' across all projects?'
                : skills.some(
                      (other) =>
                        other.scope === 'global' &&
                        other.name.toLowerCase() === s.name.toLowerCase(),
                    )
                  ? 'Removing this project skill restores the global version.'
                  : 'Remove this skill from this project?'}
              <Button size="xs" variant="outline" disabled={writing} onClick={() => ask(undefined)}>
                Cancel
              </Button>
              <Button
                size="xs"
                disabled={writing}
                onClick={async () => {
                  const saved = await run({
                    type: 'training',
                    agent: person.id,
                    scope: s.scope,
                    remove: true,
                    lessons: [{ name: s.name, guide: s.guide, previous: s.id }],
                  })
                  if (saved) ask(undefined)
                }}
              >
                Remove skill
              </Button>
            </div>
          )}
        </div>
      ))}
      <details className="group">
        <summary className="flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground">
          <ChevronRight size={13} className="group-open:rotate-90" />
          Add skill
        </summary>
        <form
          className="mt-2 grid gap-2"
          onChangeCapture={() => {
            revision.current++
          }}
          onSubmit={async (e) => {
            e.preventDefault()
            const attempt = ++revision.current
            const result = trainingChange.safeParse({
              type: 'training',
              agent: person.id,
              scope,
              lessons: [{ name, guide, previous: existing?.id }],
            })
            if (!result.success) {
              warn('Check the name and instructions. Remove private paths and credentials.')
              return
            }
            const saved = await run(result.data)
            if (revision.current !== attempt) return
            if (saved) {
              edit('')
              title('')
              warn('')
            } else warn('Couldn’t confirm the change. Refresh skills and try again.')
          }}
        >
          <NativeSelect
            className="min-w-0 w-full"
            aria-label="Skill catalog"
            disabled={writing}
            value=""
            onChange={(e) => {
              const skill = catalog.find(([name]) => name === e.target.value)
              if (skill) {
                title(skill[0])
                edit(skill[1])
                warn('')
              }
            }}
          >
            <NativeSelectOption value="">Choose a starting point…</NativeSelectOption>
            {catalog.map(([name]) => (
              <NativeSelectOption key={name}>{name}</NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            aria-label="Skill name"
            placeholder="Skill name"
            maxLength={40}
            value={name}
            onChange={(e) => title(e.target.value)}
            disabled={writing}
          />
          <Textarea
            aria-label="Skill instructions"
            placeholder="What should they do when using this skill?"
            rows={4}
            maxLength={12000}
            value={guide}
            onChange={(e) => edit(e.target.value)}
            disabled={writing}
          />
          <label>
            Import Markdown instructions
            <Input
              type="file"
              accept=".md,text/markdown"
              className="block w-full"
              disabled={writing}
              onChange={async (e) => {
                const attempt = revision.current
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                if (file.size > 48000) {
                  warn('Use up to 12,000 characters.')
                  return
                }
                try {
                  const content = await file.text()
                  if (attempt !== revision.current) return
                  if (content.length > 12000) {
                    warn('Use up to 12,000 characters.')
                    return
                  }
                  edit(content)
                  title(
                    content.match(/^name:\s*([^\n]+)/m)?.[1] ??
                      content.match(/^# (.+)$/m)?.[1] ??
                      file.name.replace(/\.md$/i, ''),
                  )
                  warn('')
                } catch {
                  if (attempt === revision.current) warn('Couldn’t read the file.')
                }
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              className="min-w-0 max-w-full"
              aria-label="Skill scope"
              disabled={writing}
              value={scope}
              onChange={(e) => setScope(e.target.value === 'global' ? 'global' : 'project')}
            >
              <NativeSelectOption value="project">This project</NativeSelectOption>
              <NativeSelectOption value="global">All projects</NativeSelectOption>
            </NativeSelect>
            <Button type="submit" size="xs" disabled={writing || !guide.trim() || !name.trim()}>
              {existing ? 'Update skill' : 'Install skill'}
            </Button>
          </div>
          <p className="text-muted-foreground">
            Instructions only. Project skills take precedence over global skills.
          </p>
          {error && <p role="alert">{error}</p>}
        </form>
      </details>
    </div>
  )
}
