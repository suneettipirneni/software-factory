import { useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { areaBetween, type Area, type Point } from './chatBrowser'
import type { Preview } from '../../shared/browser'
import type { BrowserChat } from './useChatBrowser'
type Selection =
  | { phase: 'select' }
  | { phase: 'drag'; start: Point; end: Point; pointer: number }
  | { phase: 'edit'; area: Area; text: string }

export function PreviewComments({
  page,
  chat,
  cancel,
}: {
  page: Preview
  chat: BrowserChat
  cancel: () => void
}) {
  const [state, change] = useState<Selection>({ phase: 'select' })
  const { width, height } = page
  const point = (e: PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(
        0,
        Math.min(width - 1, Math.floor(((e.clientX - rect.left) * width) / rect.width)),
      ),
      y: Math.max(
        0,
        Math.min(height - 1, Math.floor(((e.clientY - rect.top) * height) / rect.height)),
      ),
    }
  }
  const selected =
    state.phase === 'edit'
      ? state.area
      : state.phase === 'drag'
        ? areaBetween(state.start, state.end)
        : undefined
  const original = chat.recovery ? chat.attachment?.comments[chat.placed] : undefined
  const areas = (chat.attachment?.comments ?? []).slice(0, chat.placed).map((c) => c.area)
  if (selected) areas.push(selected)
  return (
    <>
      <div
        className="preview-markup"
        aria-label="Select a point or drag an area"
        onPointerDown={(e) => {
          if (state.phase !== 'select' || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          change({ phase: 'drag', pointer: e.pointerId, start: point(e), end: point(e) })
        }}
        onPointerMove={(e) => {
          if (state.phase === 'drag' && e.pointerId === state.pointer)
            change({ ...state, end: point(e) })
        }}
        onPointerCancel={() => change({ phase: 'select' })}
        onPointerUp={(e) => {
          if (state.phase === 'drag' && e.pointerId === state.pointer)
            change({
              phase: 'edit',
              area: areaBetween(state.start, point(e)),
              text: original?.text ?? '',
            })
        }}
      >
        {areas.map((a, i) => (
          <div
            className="preview-marker"
            key={i}
            style={{
              left: (a.x / width) * 100 + '%',
              top: (a.y / height) * 100 + '%',
              width: (a.width / width) * 100 + '%',
              height: (a.height / height) * 100 + '%',
            }}
          >
            <span>{i + 1}</span>
          </div>
        ))}
      </div>
      {state.phase === 'edit' && (
        <form
          className="preview-comment"
          onSubmit={(e) => {
            e.preventDefault()
            if (!state.text.trim()) return
            const save = original ? chat.replace : chat.attach
            save(page, { area: state.area, text: state.text.trim() })
            cancel()
          }}
        >
          <Textarea
            autoFocus
            rows={2}
            maxLength={1500}
            aria-label="Browser comment"
            placeholder="What should change here?"
            value={state.text}
            onChange={(e) => change({ ...state, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                cancel()
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey))
                e.currentTarget.form?.requestSubmit()
            }}
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
            <Button size="sm" disabled={!state.text.trim()}>
              Save comment
            </Button>
          </div>
        </form>
      )}
    </>
  )
}
