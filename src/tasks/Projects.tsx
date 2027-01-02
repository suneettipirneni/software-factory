import { stored, persist } from '../workspace/storage'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Field, FieldLabel, FieldGroup } from '@/components/ui/field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useState } from 'react'
import { GitBranch, Check, ChevronDown, Plus, FolderGit2 } from 'lucide-react'

import { Dialog, Menu } from '../ui'

function loadProjects(): string[] {
  try {
    const names: unknown = stored<string[]>('projects', [])
    if (Array.isArray(names)) return names.filter((name) => typeof name === 'string')
  } catch {
    /* Storage can be disabled in private windows. */
  }
  return []
}
export function Projects({
  switcher,
  repo,
  known,
  select,
  adding,
  add,
  close,
}: {
  switcher?: () => void
  repo: string
  known: string[]
  select: (name: string) => void
  adding: boolean
  add: () => void
  close: () => void
}) {
  const [projects, setProjects] = useState(loadProjects)
  const options = [...new Set(['All projects', ...projects, ...known])]
  return (
    <>
      <Menu
        label="Repository"
        trigger={
          <>
            <FolderGit2 />
            <span className="max-w-36 truncate">{repo}</span>
            <ChevronDown />
          </>
        }
      >
        {switcher && (
          <DropdownMenuItem onSelect={switcher}>
            <GitBranch />
            Projects & worktrees
          </DropdownMenuItem>
        )}
        <div className="px-2 pt-2 pb-1 text-xs text-muted-foreground">Session filters</div>
        {options.map((r) => (
          <DropdownMenuItem key={r} onSelect={() => select(r)}>
            <span className="max-w-36 truncate">{r}</span>
            {repo === r && <Check />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={add}>
          <Plus />
          Add session filter
        </DropdownMenuItem>
      </Menu>
      {adding && (
        <Dialog title="Add session filter" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const name = String(new FormData(e.currentTarget).get('name')).trim()
              if (!name) return
              if (!options.includes(name)) {
                const next = [...projects, name]
                setProjects(next)
                try {
                  persist('projects', next)
                } catch {
                  /* Session only. */
                }
              }
              select(name)
              close()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="project">Filter name</FieldLabel>
                <Input
                  id="project"
                  autoFocus
                  required
                  name="name"
                  pattern=".*\S.*"
                  maxLength={64}
                  placeholder="Client work"
                />
              </Field>
              <p>
                This label groups sessions. To start a new app in Factory for desktop, choose File →
                New project.
              </p>
              <Button>Save filter</Button>
            </FieldGroup>
          </form>
        </Dialog>
      )}
    </>
  )
}
