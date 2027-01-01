import { ArrowUpRight, Brain, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Task } from '../tasks/types'
import { useContext, useEffect, useRef } from 'react'
import { ProjectWork } from '../production/ProjectWork'
import { savedLesson } from './LearnedLesson'

export function LearnedLessonNotice({ task }: { task: Task }) {
  const work = useContext(ProjectWork)
  const last = task.entries.at(-1)
  const job =
    task.repo &&
    task.repo === work?.desk.project &&
    task.source === 'Codex' &&
    task.access === 'workspace-write' &&
    !task.goal &&
    !task.side &&
    !task.following &&
    task.stage === 'Done' &&
    task.outcome === 'completed' &&
    !last?.reconnecting &&
    last?.sessionReview === 'passed'
      ? task.job
      : undefined
  const lesson = job ? savedLesson(work?.desk.data?.experience, job) : undefined
  const observed = useRef<string | undefined>(undefined)
  // A fast session can finish between delivery polls. Queue one read after
  // any older read/write settles. Never write results into local component
  // state. The desk owns request tokens, checkout changes and cancellation.
  const key = job ? JSON.stringify([task.repo, job]) : undefined
  useEffect(() => {
    if (
      !key ||
      !work ||
      work.desk.phase !== 'ready' ||
      !work.desk.data ||
      work.desk.error ||
      observed.current === key
    )
      return
    observed.current = key
    if (!lesson) void work.run({ type: 'read' }, undefined, true)
  }, [key, work, lesson])
  if (!work || work.desk.error || !lesson) return null
  const { desk, openMemory } = work
  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1) + '.'
  const project = lesson.scope === 'project'
  return (
    <details key={lesson.id} className="group my-2 min-w-0 text-[13px] wrap-anywhere">
      <summary className="flex cursor-pointer list-none items-start gap-1.5 py-1 hover:text-primary">
        <Brain className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0">
          <span className="text-muted-foreground">
            {project ? 'Saved for this project' : 'Saved across projects'} ·{' '}
          </span>
          {lesson.trigger}
        </span>
        <ChevronRight className="mt-0.5 size-4 shrink-0 group-open:rotate-90" aria-hidden="true" />
      </summary>
      <div className="ml-2 grid gap-1.5 border-l-2 pl-3">
        <div className="text-muted-foreground">{sentence(lesson.failure)}</div>
        <div>
          <strong>Suggested check</strong> · {sentence(lesson.check)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>
            {lesson.corrected ? 'Edited by you · ' : ''}
            {lesson.sessions + (lesson.sessions === 1 ? ' session review' : ' session reviews')}
            {lesson.landings > 0 &&
              ' · ' + lesson.landings + (lesson.landings === 1 ? ' landing' : ' landings')}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={desk.phase === 'writing'}
            onClick={() => openMemory(project ? 'project' : 'personal', lesson.id)}
          >
            View in Team memory <ArrowUpRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </details>
  )
}
