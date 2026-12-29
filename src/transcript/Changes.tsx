import { RevisionBar } from './RevisionBar'
import { usePatches } from './usePatches'
import { reviewProgress, type ReviewCursor } from './patchIndex'
import { Button } from '@/components/ui/button'
import { EditorSplit } from '../workspace/EditorSplit'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FileTree, useFileTree } from '@pierre/trees/react'
import { PanelLeft, WrapText, Columns2, ListFilter } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { Empty, EmptyTitle } from '@/components/ui/empty'
import type { Entry, Task } from '../tasks/types'
import { PatchReview } from './PatchNotes'

export function Paths({
  paths,
  select,
  active,
}: {
  paths: string[]
  select: (s: string) => void
  active: string
}) {
  // Pierre retains the model's initial callback. A programmatic selection
  // must not replace a specific revision or thread with a file-only cursor.
  const current = useRef(select)
  useLayoutEffect(() => {
    current.current = select
  }, [select])
  const { model } = useFileTree({
    paths,
    initialExpansion: 'open',
    initialSelectedPaths: [active],
    flattenEmptyDirectories: true,
    onSelectionChange(values) {
      const path = values.at(-1)
      if (path && paths.includes(path)) current.current(path)
    },
  })
  useEffect(() => {
    if (active && model.getSelectedPaths().at(-1) !== active) {
      model.restoreSelection([active], active)
      model.scrollToPath(active)
    }
  }, [active, model])
  return (
    <div className="change-tree">
      <Input
        type="search"
        aria-label="Filter files"
        placeholder="Filter files…"
        onChange={(e) => model.setSearch(e.target.value || null)}
      />
      <FileTree model={model} style={{ height: '100%' }} />
    </div>
  )
}

export function WrapToggle({
  wrap,
  toggleWrap,
}: {
  wrap: boolean
  toggleWrap: (next: boolean) => void
}) {
  return (
    <Toggle size="sm" title="Wrap lines" pressed={wrap} onPressedChange={toggleWrap}>
      <WrapText />
    </Toggle>
  )
}

export default function Changes({
  entries,
  task,
  change,
  cursor,
  navigate,
}: {
  entries: Entry[]
  task?: Task
  cursor?: ReviewCursor
  navigate?: (cursor: ReviewCursor) => void
  change?: (patch: Partial<Task>) => void
}) {
  const [local, move] = useState<ReviewCursor>({ phase: 'browse', filter: 'All revisions' })
  const position = cursor ?? local
  const go = navigate ?? move
  const [tree, toggleTree] = useState<boolean>()
  const [split, toggleSplit] = useState(false)
  const [wrap, toggleWrap] = useState(true)
  const [raw, toggleRaw] = useState(false)
  const lookup = usePatches(entries, !!task && !task.following && task.source !== 'Transcript')
  const progress = reviewProgress(lookup.patches, task?.reviewedPatches, task?.comments)
  const { paths, active, target, selected, filter, next } = progress.locateCursor(position)
  const showTree = tree ?? paths.length > 1
  const focusNote =
    position.phase === 'thread' ? task?.comments?.find((c) => c.id === position.note.id) : undefined
  const select = (file: string) => {
    if (file !== active) go({ phase: 'browse', filter, file })
  }
  if (!entries.length)
    return (
      <Empty>
        <EmptyTitle>No changes recorded</EmptyTitle>
      </Empty>
    )
  return (
    <>
      <div className="change-toolbar">
        <Toggle size="sm" title="File tree" pressed={showTree} onPressedChange={toggleTree}>
          <PanelLeft />
        </Toggle>
        <span className="truncate">
          {paths.length} {paths.length === 1 ? 'file' : 'files'}
        </span>
        <div className="flex-1" />
        <Toggle size="sm" title="Show raw patch" pressed={raw} onPressedChange={toggleRaw}>
          <ListFilter />
        </Toggle>
        <Toggle
          size="sm"
          title="Split diff"
          disabled={raw}
          pressed={split}
          onPressedChange={toggleSplit}
        >
          <Columns2 />
        </Toggle>
        <WrapToggle wrap={wrap} toggleWrap={toggleWrap} />
      </div>
      {lookup.phase === 'ready' && (
        <RevisionBar
          progress={progress}
          filter={filter}
          navigate={(to) => go(to.phase === 'browse' ? { ...to, file: active } : to)}
          next={next?.id}
        />
      )}
      {lookup.phase === 'error' && (
        <p role="alert" className="revision-help">
          Unable to identify revisions. Reload before reviewing.
        </p>
      )}
      {lookup.phase === 'ready' && position.phase === 'thread' && !target && (
        <p role="status" className="revision-help">
          The original patch is unavailable. This thread remains in Review.
        </p>
      )}
      {selected.length === 0 ? (
        <Empty>
          <EmptyTitle>
            {filter === 'Unreviewed' ? 'All patches reviewed' : 'No matching revisions'}
          </EmptyTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={() => go({ phase: 'browse', filter: 'All revisions' })}
          >
            Show all revisions
          </Button>
        </Empty>
      ) : (
        <div className="change-layout">
          <EditorSplit name="changes">
            {showTree && (
              <Paths key={JSON.stringify(paths)} paths={paths} active={active} select={select} />
            )}
            <div key={active} className="change-reader">
              {selected.map((patch) => (
                <PatchReview
                  key={patch.id ?? patch.index}
                  patch={patch}
                  focused={patch === target}
                  focusNote={patch === target ? focusNote : undefined}
                  reviewed={progress.reviewed.includes(patch)}
                  mark={() => change?.({ reviewedPatches: progress.toggle(patch) })}
                  raw={raw}
                  split={split}
                  wrap={wrap}
                  task={task}
                  change={change}
                />
              ))}
            </div>
          </EditorSplit>
        </div>
      )}
    </>
  )
}
