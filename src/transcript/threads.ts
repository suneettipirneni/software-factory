import type { Task, Entry, PatchNote } from '../tasks/types'

export function location(line?: PatchNote['line']) {
  if (!line) return 'File'
  const label = (n: number, side?: string) => (side === 'deletions' ? 'Old L' : 'L') + n
  return (
    label(line.start, line.side) +
    (line.start === line.end ? '' : '–' + label(line.end, line.endSide || line.side))
  )
}

// A note belongs to one diff event. Never silently transplant it onto a later patch.
export function outdated(entries: Entry[], note: PatchNote) {
  const versions = entries.filter((e) => e.kind === 'diff' && e.text === note.path)
  return (
    !versions[note.index] ||
    versions.slice(note.index + 1).some((e) => e.detail !== versions[note.index].detail)
  )
}
export function reviewDraft(task: Task) {
  const notes = task.comments
    ?.filter((c) => !c.resolved)
    .map((c) =>
      [
        '- ' +
          c.path +
          ' (' +
          location(c.line) +
          (outdated(task.entries, c) ? ', outdated patch' : '') +
          ') — ' +
          c.body,
        ...(c.replies || []).map((r) => '  ↳ ' + r.body),
      ].join('\n'),
    )
  return [task.feedback?.trim(), notes?.length ? 'Open review comments\n' + notes.join('\n') : '']
    .filter(Boolean)
    .join('\n\n')
}
