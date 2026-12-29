import { memo, Component, useCallback, useMemo, type ReactNode } from 'react'
import { getSingularPatch, parseDiffFromFile, type SelectedLineRange } from '@pierre/diffs'
import { FileDiff, type FileDiffOptions } from '@pierre/diffs/react'
import { CheckCircle2, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Entry, PatchNote } from '../tasks/types'
import { threadJump, threadMarkers, wantedThread, type LineNote } from './diffThreads'
import { location } from './threads'
import './diffThreads.css'

class PatchBoundary extends Component<{ children: ReactNode; source: string }> {
  state = { phase: 'render' }
  static getDerivedStateFromError() {
    return { phase: 'raw' }
  }
  render() {
    return this.state.phase === 'raw' ? <pre>{this.props.source}</pre> : this.props.children
  }
}

type Props = {
  entry: Entry
  split?: boolean
  wrap?: boolean
  onComment?: (range: SelectedLineRange) => void
  notes?: PatchNote[]
  focusNote?: PatchNote
}

export default memo(function CodeDiff(props: Props) {
  const source = props.entry.detail || ''
  return (
    <PatchBoundary key={source} source={source}>
      <Patch {...props} />
    </PatchBoundary>
  )
})

// Parse once with the same helpers as Pierre's PatchDiff and MultiFileDiff so
// markers and the renderer use exactly the same line coordinates.
function parse(path: string, source: string) {
  const name = path.replace(/[\r\n]/g, ' ')
  if (/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(source)) {
    return getSingularPatch(
      /^--- /m.test(source) ? source : '--- a/' + name + '\n+++ b/' + name + '\n' + source,
    )
  }
  if (!/^[+-]/m.test(source)) return
  const lines = source.split('\n')
  function side(exclude: string) {
    return {
      name,
      contents: lines
        .filter((line) => !line.startsWith(exclude) && !line.startsWith('@@'))
        .map((line) => line.replace(/^[-+ ]/, ''))
        .join('\n'),
    }
  }
  return parseDiffFromFile(side('+'), side('-'))
}

function visible(node: HTMLElement) {
  return (
    node.isConnected &&
    !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
    node.getClientRects().length > 0 &&
    getComputedStyle(node).visibility === 'visible'
  )
}

function openThread(marker: HTMLElement, { id, patchId }: LineNote) {
  const section = marker.closest<HTMLElement>('[data-patch-id]')
  if (!section || (patchId && section.dataset.patchId !== patchId) || !visible(marker)) return
  const thread = Array.from(section.querySelectorAll<HTMLElement>('[data-thread-id]')).find(
    (node) => node.dataset.threadId === id,
  )
  const trigger = thread?.querySelector<HTMLButtonElement>('button[aria-expanded]')
  if (!trigger || !visible(trigger)) return
  if (trigger.getAttribute('aria-expanded') === 'false') trigger.click()
  trigger.focus({ preventScroll: true })
  trigger.scrollIntoView({ block: 'center', inline: 'nearest' })
}

function Marker({ note }: { note: LineNote }) {
  const Icon = note.resolved ? CheckCircle2 : MessageSquare
  const replies = note.replies?.length ?? 0
  const { start, end, side, endSide } = note.line
  const range =
    start === end && side !== endSide
      ? location(note.line) + '–' + location({ start: end, end, side: endSide })
      : location(note.line)
  const label = (note.resolved ? 'Open resolved thread at ' : 'Open thread at ') + range
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="diff-thread-marker"
      data-thread-marker={note.id}
      data-resolved={note.resolved}
      aria-label={
        label +
        ' · ' +
        note.body +
        (replies ? ' · ' + replies + (replies === 1 ? ' reply' : ' replies') : '')
      }
      title={note.body}
      onClick={(event) => openThread(event.currentTarget, note)}
    >
      <Icon />
      <span>{range}</span>
      <span className="truncate">{note.body}</span>
      {replies > 0 && <small>{replies}</small>}
    </Button>
  )
}

type PostRender = NonNullable<FileDiffOptions<LineNote[], undefined>['onPostRender']>

// Pierre positions its comment button across the gutter boundary by default.
// Keep its native hit target beside the number and clear of the first token.
const commentGutter = `
  [data-column-number] { padding-left: 28px }
  [data-gutter-utility-slot] { left: 5px; right: auto }
  [data-utility-button] {
    margin-right: 0;
    background: var(--primary, #c1b6ff);
    color: var(--primary-foreground, #171527);
  }
`

function Patch({ entry, split = false, wrap = true, onComment, notes, focusNote }: Props) {
  const file = useMemo(() => parse(entry.text, entry.detail || ''), [entry.text, entry.detail])
  const markers = useMemo(
    () => (file && notes ? threadMarkers(file, entry.text, notes) : undefined),
    [file, entry.text, notes],
  )
  const target = markers && wantedThread(markers, focusNote)
  const jump = useMemo(threadJump, [])
  const onPostRender = useCallback<PostRender>(
    (host, view, phase) => {
      if (!target || phase === 'unmount') return jump.reset()
      const { line, id } = target
      const key = JSON.stringify([target.path, target.index, target.patchId, id, line])
      jump.schedule(key, () => {
        if (!visible(host)) return false
        const section = host.closest<HTMLElement>('[data-patch-id]')
        if (
          !section ||
          section.dataset.target === 'false' ||
          (target.patchId && target.patchId !== section.dataset.patchId)
        )
          return false
        const marker = Array.from(host.querySelectorAll<HTMLElement>('[data-thread-marker]')).find(
          (node) => node.dataset.threadMarker === id,
        )
        if (!marker) return false
        try {
          view.revealLine(line.start, line.side)
          view.revealLine(line.end, line.endSide)
          if (!visible(marker)) return false
          view.setSelectedLines(line, {
            notify: false,
            activeLineSide: line.side === line.endSide ? line.side : undefined,
          })
        } catch {
          // A missing render row must leave the section focused by PatchReview.
          return false
        }
        marker.scrollIntoView({ block: 'center', inline: 'nearest' })
        return true
      })
    },
    [jump, target],
  )
  const options: FileDiffOptions<LineNote[], undefined> = {
    diffStyle: split ? 'split' : 'unified',
    theme: 'github-dark-default',
    themeType: 'dark',
    disableFileHeader: true,
    overflow: wrap ? 'wrap' : 'scroll',
    enableLineSelection: true,
    enableGutterUtility: !!onComment,
    onGutterUtilityClick: onComment,
    unsafeCSS: onComment ? commentGutter : undefined,
    onLineSelectionStart: jump.cancel,
    onPostRender,
  }
  if (!file) return <pre>{entry.detail || 'No patch supplied'}</pre>
  return (
    <FileDiff<LineNote[]>
      fileDiff={file}
      options={options}
      lineAnnotations={markers}
      renderAnnotation={({ metadata }) =>
        metadata.map((note) => <Marker key={note.id} note={note} />)
      }
    />
  )
}
