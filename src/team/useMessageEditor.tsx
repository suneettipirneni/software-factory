import { Pressable } from '@/components/ui/button'
import { WorkOption } from './WorkCards'
import { useId, useLayoutEffect, useReducer, useState } from 'react'
import {
  createEditor,
  Editor,
  Node,
  Range,
  Text,
  Transforms,
  type NodeEntry,
  type DecoratedRange,
} from 'slate'
import { HistoryEditor, withHistory } from 'slate-history'
import { Editable, ReactEditor, Slate, withReact } from 'slate-react'
import { toast } from 'sonner'
import { FileCode2, Hash } from 'lucide-react'
import { portrait, Portrait } from '../workspace/Crew'
import { accept, completion, menu, richItems, type Catalog } from './completions'
import { formatDraft, type Format, type Selection } from './formatDraft'
import type { RefObject } from 'react'

// One editable text leaf keeps Slate offsets identical to the plain-text journal.
// Decorations never add markup or hidden IDs to a post or steering command.
const documentFor = (text: string) => [{ children: [{ text }] }]
const point = (offset: number) => ({ path: [0, 0], offset })
function createMessageEditor() {
  const editor = withReact(withHistory(createEditor()))
  editor.insertBreak = editor.insertSoftBreak = () => editor.insertText('\n')
  editor.insertData = (data) =>
    editor.insertText(data.getData('text/plain').replace(/\r\n?/g, '\n'))
  return editor
}

type Props = {
  composer: RefObject<HTMLDivElement | null>
  catalog: Catalog
  draft: string
  edit: (body: string) => boolean
  send: () => void
  back?: () => void
  locked: boolean
  saving: boolean
  placeholder: string
}
export function useMessageEditor({
  composer,
  catalog,
  draft,
  edit,
  send,
  back,
  locked,
  saving,
  placeholder,
}: Props) {
  const [editor] = useState(createMessageEditor)
  const [state, dispatch] = useReducer(menu, { phase: 'closed' })
  const list = useId()
  const text = () => Node.string(editor)
  function query() {
    if (
      !editor.selection ||
      !Range.isCollapsed(editor.selection) ||
      locked ||
      ReactEditor.isComposing(editor)
    )
      return
    return completion(text(), editor.selection.anchor.offset, catalog)
  }
  function reset(value: string) {
    HistoryEditor.withoutSaving(editor, () => Transforms.setChildren(editor, documentFor(value)))
    editor.history = { undos: [], redos: [] }
    if (ReactEditor.isFocused(editor)) Transforms.select(editor, Editor.end(editor, []))
    dispatch({ type: 'close' })
  }
  useLayoutEffect(() => {
    if (text() !== draft) reset(draft)
    if (locked) dispatch({ type: 'close' })
  }, [draft, locked])
  function replace(next: Selection) {
    if (locked || draft !== text()) return
    if (next.body.length > 9000) return toast.error('Message exceeds 9,000 characters.')
    HistoryEditor.withNewBatch(editor, () => {
      Transforms.insertText(editor, next.body, { at: Editor.range(editor, []) })
      Transforms.select(editor, { anchor: point(next.start), focus: point(next.end) })
    })
    ReactEditor.focus(editor)
  }
  function selection(): Selection {
    const dom = window.getSelection()
    const range =
      dom?.rangeCount &&
      composer.current?.contains(dom.anchorNode) &&
      composer.current.contains(dom.focusNode)
        ? (ReactEditor.toSlateRange(editor, dom, { exactMatch: false, suppressThrow: true }) ??
          editor.selection)
        : editor.selection
    const [start, end] = range
      ? Range.edges(range).map((p) => p.offset)
      : [draft.length, draft.length]
    return { body: draft, start, end }
  }
  function format(kind: Format, target = selection()) {
    if (target.body !== draft || locked) return
    const next = formatDraft(target, kind)
    if (next.phase === 'too-long') toast.error('Formatting would exceed 9,000 characters.')
    if (next.phase === 'ready') replace(next)
  }
  function choose(item: string) {
    const next = accept(state, query(), item)
    dispatch({ type: 'close' })
    if (next) replace(next)
  }
  function decorate([node, path]: NodeEntry): DecoratedRange[] {
    if (!Text.isText(node)) return []
    return richItems(node.text, catalog).map(({ start, end, kind }) => ({
      anchor: { path, offset: start },
      focus: { path, offset: end },
      kind,
    }))
  }
  const active = state.phase === 'choosing' && !locked ? state : undefined
  useLayoutEffect(() => {
    if (active)
      document.getElementById(list + '-' + active.index)?.scrollIntoView({ block: 'nearest' })
  }, [active, list])
  const input = (
    <div className="team-editor">
      <Slate
        editor={editor}
        initialValue={documentFor(draft)}
        onValueChange={() => {
          const value = text()
          if (value === draft) return
          if (locked || !edit(value)) reset(draft)
          else if (value && !value.trim()) reset('')
        }}
        onChange={() =>
          dispatch({ type: 'observe', query: ReactEditor.isFocused(editor) ? query() : undefined })
        }
      >
        <Editable
          ref={composer}
          className="team-editable"
          tabIndex={0}
          aria-readonly={locked}
          role="textbox"
          aria-label="Team message"
          aria-multiline="true"
          aria-busy={saving}
          aria-autocomplete="list"
          aria-controls={active ? list : undefined}
          aria-activedescendant={active ? list + '-' + active.index : undefined}
          readOnly={locked}
          data-placeholder={draft ? undefined : placeholder}
          aria-placeholder={placeholder}
          decorate={decorate}
          renderLeaf={({ attributes, children, leaf }) => {
            const kind = 'kind' in leaf ? String(leaf.kind) : undefined
            const profile = kind === 'profile' ? portrait(leaf.text.slice(1)) : undefined
            return (
              <span
                {...attributes}
                data-item={kind}
                style={profile ? { backgroundImage: 'url(/' + profile + '.webp)' } : undefined}
              >
                {kind === 'source' && (
                  <span contentEditable={false} aria-hidden="true" className="team-source-icon">
                    <FileCode2 size={13} />
                  </span>
                )}
                {children}
              </span>
            )
          }}
          onBlur={() => dispatch({ type: 'close' })}
          onKeyDownCapture={(event) => {
            // Slate skips its editable keyboard handler in read-only mode.
            // Keep navigation on the overflowing draft while a save is pending.
            if (!locked || event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) return
            const field = event.currentTarget
            if (field.scrollHeight <= field.clientHeight) return
            switch (event.key) {
              case 'Home':
                field.scrollTop = 0
                break
              case 'End':
                field.scrollTop = field.scrollHeight
                break
              case 'PageUp':
                field.scrollTop -= field.clientHeight
                break
              case 'PageDown':
                field.scrollTop += field.clientHeight
                break
              default:
                return
            }
            event.preventDefault()
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || ReactEditor.isComposing(editor)) return
            // A single Slate leaf can contain many lines and decorated mentions.
            // Move to the document boundary, even when suggestions are open.
            if (!event.altKey && (event.metaKey || event.ctrlKey)) {
              const start = event.key === 'Home' || (event.metaKey && event.key === 'ArrowUp')
              const end = event.key === 'End' || (event.metaKey && event.key === 'ArrowDown')
              if (start || end) {
                event.preventDefault()
                const focus = start ? Editor.start(editor, []) : Editor.end(editor, [])
                const anchor = event.shiftKey && editor.selection ? editor.selection.anchor : focus
                Transforms.select(editor, { anchor, focus })
                dispatch({ type: 'close' })
                return
              }
            }
            if (
              active &&
              !event.shiftKey &&
              ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(event.key)
            ) {
              event.preventDefault()
              if (event.key === 'Escape') dispatch({ type: 'dismiss' })
              else if (event.key === 'Enter' || event.key === 'Tab')
                choose(active.query.items[active.index])
              else dispatch({ type: 'move', step: event.key === 'ArrowDown' ? 1 : -1 })
              return
            }
            if (event.key === 'Escape' && back) {
              event.preventDefault()
              back()
              return
            }
            if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
              const kind = ({ b: 'bold', i: 'italic', e: 'code' } as const)[
                event.key.toLowerCase() as 'b' | 'i' | 'e'
              ]
              if (kind) {
                event.preventDefault()
                format(kind)
                return
              }
            }
            if (event.key === 'Enter' && event.shiftKey) {
              event.preventDefault()
              if (locked || draft !== text()) return
              // The DOM caret can advance before Slate sees selectionchange.
              // Native line insertion can then restore an old formatting range,
              // making the next Backspace delete the previously selected text.
              const { start, end } = selection()
              Transforms.select(editor, { anchor: point(start), focus: point(end) })
              Editor.insertSoftBreak(editor)
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (!locked && draft === text()) send()
            }
          }}
        />
      </Slate>
      {active && (
        <div
          className="team-suggestions"
          data-work={!!active.query.work}
          id={list}
          role="listbox"
          aria-label="Message suggestions"
        >
          {active.query.items.map((item, index) => (
            <Pressable
              key={item}
              type="button"
              role="option"
              tabIndex={-1}
              id={list + '-' + index}
              aria-selected={index === active.index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
            >
              {active.query.work ? (
                <WorkOption item={active.query.work[index]} />
              ) : (
                <>
                  {item.startsWith('@') ? <Portrait name={item.slice(1)} /> : <Hash size={15} />}
                  <span className="truncate">{item}</span>
                </>
              )}
            </Pressable>
          ))}
        </div>
      )}
    </div>
  )
  return { input, format, replace, selection }
}
