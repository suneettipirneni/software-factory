import { useRef, useState } from 'react'
import {
  Boxes,
  ChevronRight,
  CodeXml,
  Copy,
  Heart,
  Package,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { toolkitDraft, type Toolkit } from '../../shared/production/toolkits'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { useProjectWork } from './ProjectWork'
import './toolkits.css'

type Item = Toolkit['items'][number]
type Draft = Pick<Toolkit, 'scope' | 'name' | 'items'>
const kinds = {
  package: { label: 'Package', icon: Package, hint: 'Usage notes (optional)' },
  snippet: { label: 'Snippet', icon: CodeXml, hint: 'Code or command' },
  preference: { label: 'Preference', icon: Heart, hint: 'What should the team do?' },
}
const scope = { personal: 'Across projects', project: 'This project' }
const empty = (): Item => ({ kind: 'package', name: '', value: '' })

type Editor = {
  phase: 'editing' | 'discard' | 'remove' | 'saving' | 'deleting' | 'refreshing'
  original?: Toolkit
  draft: Draft
  dirty?: boolean
  failed?: boolean
  issue?: string
}

export function Toolkits({ kits }: { kits: Toolkit[] }) {
  const { desk, run } = useProjectWork()
  const [editor, set] = useState<Editor>()
  const opener = useRef<HTMLElement | null>(null)
  const pending = useRef(false)
  const added = useRef<number | undefined>(undefined)
  const [query, search] = useState('')
  const filtered = kits.filter((kit) =>
    [kit.name, ...kit.items.map((i) => i.name)].some((text) =>
      text.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  )
  const { phase, original, draft } = editor ?? {}
  const stale =
    original &&
    !kits.some((k) => k.id === original.id && k.revision === original.revision && !k.learned)
  const busy = phase === 'saving' || phase === 'deleting' || phase === 'refreshing'
  const confirming = phase === 'remove' || phase === 'discard'
  function open(source?: Toolkit, copy = false) {
    if (editor) return
    opener.current = document.activeElement as HTMLElement
    set({
      phase: 'editing',
      original: copy ? undefined : source,
      draft: source
        ? {
            name: copy ? source.name.slice(0, 53) + ' (copy)' : source.name,
            scope: source.scope,
            items: source.items,
          }
        : { name: '', scope: 'project', items: [empty()] },
    })
  }
  function change(changes: Partial<Draft>) {
    if (!editor || phase !== 'editing') return
    set({
      ...editor,
      draft: { ...editor.draft, ...changes },
      dirty: true,
      failed: false,
      issue: undefined,
    })
  }
  function dismiss() {
    if (!editor || busy || pending.current) return
    if (confirming) set({ ...editor, phase: 'editing' })
    else if (editor.dirty) set({ ...editor, phase: 'discard' })
    else set(undefined)
  }
  async function submit(operation: 'saving' | 'deleting' | 'refreshing') {
    if (!editor || pending.current || busy) return
    if (operation === 'deleting' && (!original || phase !== 'remove' || stale)) return
    if (operation === 'saving' && (phase !== 'editing' || stale)) return
    if (operation === 'saving') {
      const validation = toolkitDraft.safeParse(editor.draft)
      if (!validation.success) {
        const issue = validation.error.issues[0]
        const row = issue.path[1]
        set({
          ...editor,
          issue: (typeof row === 'number' ? 'Item ' + (row + 1) + ' · ' : '') + issue.message,
        })
        return
      }
    }
    pending.current = true
    set({ ...editor, phase: operation })
    try {
      const result = await run(
        operation === 'refreshing'
          ? { type: 'read' }
          : operation === 'deleting' && original
            ? { type: 'forgetToolkit', id: original.id, revision: original.revision }
            : {
                type: 'saveToolkit',
                kit: { ...editor.draft, id: original?.id, revision: original?.revision },
              },
      )
      if (result && operation !== 'refreshing') {
        search('')
        set(undefined)
      } else set({ ...editor, phase: 'editing', failed: !result })
    } finally {
      pending.current = false
    }
  }
  return (
    <section className="toolkit-shelf" aria-label="Task toolkits">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="flex items-center gap-2">
          <Boxes size={16} />
          Task toolkits
        </strong>
        <Button variant="outline" size="xs" onClick={() => open()}>
          <Plus />
          New toolkit
        </Button>
      </div>
      <p className="text-xs">
        The team uses matching packages, snippets and preferences as guidance.{' '}
        {kits.length === 0 && 'Package suggestions appear after verified merges.'}
      </p>
      {(kits.length > 4 || query) && (
        <Input
          type="search"
          aria-label="Find a toolkit"
          placeholder="Find a task or item"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {query && !filtered.length && <p role="status">No matching toolkits.</p>}
      {filtered.map((kit) => (
        <details className="toolkit" key={kit.id}>
          <summary>
            <ChevronRight size={14} />
            <span>
              <strong>{kit.name}</strong>
              <small>
                {scope[kit.scope]}
                {kit.learned &&
                  ' · Learned from ' +
                    kit.learned.landings +
                    (kit.learned.landings === 1 ? ' merge' : ' merges') +
                    ' in ' +
                    kit.learned.projects +
                    (kit.learned.projects === 1 ? ' project' : ' projects')}
              </small>
            </span>
            <small>
              {kit.items.length} {kit.items.length === 1 ? 'item' : 'items'}
            </small>
          </summary>
          <ul>
            {kit.items.map((item, index) => {
              const { icon: Icon, label } = kinds[item.kind]
              return (
                <li key={index}>
                  <Icon size={14} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>{label}</small>
                    {item.value &&
                      (item.kind === 'snippet' ? (
                        <pre tabIndex={0}>{item.value}</pre>
                      ) : (
                        <p className="whitespace-pre-wrap">{item.value}</p>
                      ))}
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap justify-end gap-1 pb-2">
            <Button size="xs" variant="ghost" onClick={() => open(kit, true)}>
              <Copy />
              Make a copy
            </Button>
            {!kit.learned && (
              <Button size="xs" variant="outline" onClick={() => open(kit)}>
                <Pencil />
                Edit toolkit
              </Button>
            )}
          </div>
        </details>
      ))}
      <Dialog
        open={!!editor}
        onOpenChange={(next) => {
          if (!next) dismiss()
        }}
      >
        <DialogContent
          className="toolkit-editor"
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            opener.current?.focus()
          }}
        >
          {editor && draft && (
            <>
              <div>
                <DialogTitle>
                  {phase === 'remove'
                    ? 'Delete toolkit?'
                    : phase === 'discard'
                      ? 'Discard changes?'
                      : original
                        ? 'Edit toolkit'
                        : 'New toolkit'}
                </DialogTitle>
                <DialogDescription>
                  {confirming
                    ? phase === 'remove'
                      ? 'Remove “' +
                        original?.name +
                        '” from ' +
                        (original?.scope === 'personal' ? 'all projects' : 'this project') +
                        '? Unsaved edits will also be lost.'
                      : 'Your edits will be lost.'
                    : 'Save reusable guidance on this device. Leave out secrets.'}
                </DialogDescription>
              </div>
              {confirming ? (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={dismiss}>
                    Keep editing
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={phase === 'remove' && !!stale}
                    onClick={() => (phase === 'remove' ? submit('deleting') : set(undefined))}
                  >
                    {phase === 'remove' ? 'Delete toolkit' : 'Discard'}
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void submit('saving')
                  }}
                >
                  <fieldset disabled={busy}>
                    <div className="kit-name">
                      <label>
                        Task name
                        <Input
                          required
                          maxLength={60}
                          value={draft.name}
                          placeholder="What kind of work?"
                          onChange={(e) => change({ name: e.target.value })}
                        />
                      </label>
                      <label>
                        Use in
                        <NativeSelect
                          value={draft.scope}
                          disabled={!!original}
                          onChange={(e) => change({ scope: e.target.value as Draft['scope'] })}
                        >
                          <NativeSelectOption value="project">This project</NativeSelectOption>
                          <NativeSelectOption value="personal">Across projects</NativeSelectOption>
                        </NativeSelect>
                      </label>
                    </div>
                    {draft.items.map((item, index) => {
                      const patch = (fields: Partial<Item>) =>
                        change({
                          items: draft.items.map((old, i) =>
                            i === index ? { ...old, ...fields } : old,
                          ),
                        })
                      const hint = kinds[item.kind].hint
                      return (
                        <div key={index} className="kit-item">
                          <div className="flex min-w-0 items-center gap-1">
                            <NativeSelect
                              size="sm"
                              ref={(node) => {
                                if (node && index === added.current) {
                                  node.focus()
                                  added.current = undefined
                                }
                              }}
                              aria-label={'Item ' + (index + 1) + ' type'}
                              value={item.kind}
                              onChange={(e) => patch({ kind: e.target.value as Item['kind'] })}
                            >
                              {Object.entries(kinds).map(([key, { label }]) => (
                                <NativeSelectOption key={key} value={key}>
                                  {label}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              disabled={draft.items.length === 1}
                              className="ml-auto"
                              aria-label={'Remove item ' + (index + 1)}
                              onClick={() =>
                                change({ items: draft.items.filter((_, i) => i !== index) })
                              }
                            >
                              <X />
                            </Button>
                          </div>
                          <Input
                            aria-label={'Item ' + (index + 1) + ' name'}
                            placeholder={item.kind === 'package' ? 'Package identifier' : 'Name'}
                            required
                            maxLength={80}
                            value={item.name}
                            onChange={(e) => patch({ name: e.target.value })}
                          />
                          <Textarea
                            aria-label={hint}
                            placeholder={hint}
                            rows={item.kind === 'snippet' ? 3 : 1}
                            className={item.kind === 'snippet' ? 'font-mono' : ''}
                            required={item.kind !== 'package'}
                            value={item.value}
                            maxLength={item.kind === 'snippet' ? 2000 : 300}
                            onChange={(e) => patch({ value: e.target.value })}
                          />
                          {item.kind !== 'snippet' && item.value.length > 300 && (
                            <span role="alert">
                              Shorten this note to 300 characters or choose Snippet.
                            </span>
                          )}
                        </div>
                      )
                    })}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={draft.items.length >= 16}
                      onClick={() => {
                        added.current = draft.items.length
                        change({ items: [...draft.items, empty()] })
                      }}
                    >
                      <Plus />
                      Add item
                    </Button>
                  </fieldset>
                  {!stale && editor.issue && <div role="alert">{editor.issue}</div>}
                  {stale ? (
                    <div role="alert">
                      This toolkit changed. Keep your draft as a separate copy.
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        disabled={busy}
                        onClick={() =>
                          set({
                            ...editor,
                            original: undefined,
                            dirty: true,
                            failed: false,
                            draft: { ...draft, name: draft.name.slice(0, 53) + ' (copy)' },
                          })
                        }
                      >
                        Make a copy
                      </Button>
                    </div>
                  ) : (
                    editor.failed && (
                      <div role="alert">
                        {desk.error || 'Could not confirm this change. Your draft is still here.'}
                        <Button
                          type="button"
                          variant="link"
                          size="xs"
                          disabled={busy}
                          onClick={() => submit('refreshing')}
                        >
                          Refresh
                        </Button>
                      </div>
                    )
                  )}
                  <div className="kit-controls">
                    {original && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete toolkit"
                        disabled={busy || !!stale}
                        onClick={() => set({ ...editor, phase: 'remove' })}
                      >
                        <Trash2 />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                      disabled={busy}
                      onClick={dismiss}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      disabled={
                        busy ||
                        !!stale ||
                        !draft.name.trim() ||
                        draft.items.some(
                          (i) =>
                            !i.name.trim() ||
                            (i.kind !== 'package' && !i.value.trim()) ||
                            i.value.length > (i.kind === 'snippet' ? 2000 : 300),
                        )
                      }
                    >
                      {phase === 'saving' ? 'Saving…' : 'Save toolkit'}
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
