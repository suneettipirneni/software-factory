import { canSnooze } from './sessionQueue'
import { CompareSessions } from './CompareSessions'
import { useState } from 'react'
import {
  BookmarkPlus,
  BookMarked,
  Trash2,
  X,
  Pin,
  PinOff,
  Download,
  AlarmClock,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Dialog, Menu } from '../ui'
import { stored, persist } from '../workspace/storage'
import type { SessionView } from '../../shared/contracts'
import type { Task } from './types'
import { outcome } from './display'
import { metrics } from './metrics'
import { toast } from 'sonner'

export function SessionViews({
  state,
  restore,
}: {
  state: Omit<SessionView, 'name'>
  restore: (v: SessionView) => void
}) {
  const [views, set] = useState(() => stored<SessionView[]>('sessionViews', []))
  const [open, edit] = useState(false)
  const [name, rename] = useState('')
  const scoped = views.filter((v) => v.page === state.page && v.project === state.project)
  function save(next: SessionView[]) {
    set(next)
    persist('sessionViews', next)
  }
  const conflict = scoped.some((v) => v.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <>
      <Menu
        label="Saved views"
        trigger={
          <>
            <BookMarked />
            Views{scoped.length ? ' · ' + scoped.length : ''}
          </>
        }
      >
        {scoped.map((v) => (
          <DropdownMenuItem key={v.name} aria-label={v.name} onSelect={() => restore(v)}>
            <span className="grid max-w-64">
              <span className="truncate">{v.name}</span>
              <small className="truncate text-muted-foreground">
                {[v.filter, v.agent, v.source, v.folder, v.query].filter(Boolean).join(' · ')}
              </small>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          onSelect={() => {
            edit(true)
            rename('')
          }}
        >
          <BookmarkPlus />
          Save current view
        </DropdownMenuItem>
      </Menu>
      {open && (
        <Dialog
          title="Saved views"
          description={state.project + ' · ' + state.page}
          close={() => edit(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || conflict) return
              save([...views, { ...state, name: name.trim() }])
              edit(false)
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="view-name">View name</FieldLabel>
                <Input
                  id="view-name"
                  autoFocus
                  value={name}
                  maxLength={56}
                  placeholder="e.g. Backend reviews"
                  onChange={(e) => rename(e.target.value)}
                  required
                />
              </Field>
              <p>
                {[
                  state.layout,
                  state.filter,
                  state.agent,
                  state.source,
                  state.folder,
                  state.sort,
                  state.query,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {conflict && <p role="alert">A view with that name already exists.</p>}
              <Button disabled={!name.trim() || conflict}>Save view</Button>
            </FieldGroup>
          </form>
          {scoped.map((v) => (
            <div key={v.name} className="flex items-center justify-between">
              <span>{v.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={'Remove ' + v.name}
                onClick={() => {
                  save(views.filter((item) => item !== v))
                  toast('View removed', {
                    action: {
                      label: 'Undo',
                      onClick: () => {
                        const current = stored<SessionView[]>('sessionViews', [])
                        if (
                          !current.some(
                            (row) =>
                              row.name === v.name &&
                              row.page === v.page &&
                              row.project === v.project,
                          )
                        )
                          save([...current, v])
                      },
                    },
                  })
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </Dialog>
      )}
    </>
  )
}
function download(rows: Task[]) {
  const data = rows.map((t) => ({
    id: t.id,
    title: t.title,
    project: t.repo,
    profile: t.profile,
    source: t.source,
    status: outcome(t),
    seconds: t.seconds,
    ...metrics(t),
  }))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  )
  a.download = 'factory-sessions.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function SelectionActions({
  organize,
  review,
  select,
  rows,
  apply,
  clear,
}: {
  rows: Task[]
  review: () => void
  organize: () => void
  select: (t: Task, tab?: string) => void
  apply: (patch: Partial<Task>) => void
  clear: () => void
}) {
  const pinned = rows.every((t) => t.pinned)
  return (
    <div className="selection-actions">
      <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={clear}>
        <X />
      </Button>
      <strong>{rows.length} selected</strong>
      <Button size="sm" variant="outline" onClick={organize}>
        Move to folder
      </Button>
      {rows.length === 2 && <CompareSessions rows={rows} select={select} />}
      <Button size="sm" variant="outline" onClick={() => apply({ pinned: !pinned })}>
        {pinned ? <PinOff /> : <Pin />}
        {pinned ? 'Unpin selected' : 'Pin selected'}
      </Button>
      {canSnooze(rows) && (
        <>
          <Button size="sm" variant="outline" onClick={review}>
            Review selected
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => apply({ snooze: Date.now() + 3600000 })}
          >
            <AlarmClock />
            Snooze 1h
          </Button>
        </>
      )}
      {rows.every((t) => !!t.snooze && t.snooze > Date.now()) && (
        <Button size="sm" variant="outline" onClick={() => apply({ snooze: undefined })}>
          Unsnooze selected
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => download(rows)}>
        <Download />
        Export metadata
      </Button>
    </div>
  )
}
