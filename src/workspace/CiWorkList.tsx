import { ArrowUpRight, History, MessagesSquare, SearchCode } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { WorkflowSnapshot } from '../../shared/github'
import { sessionCode } from '../../shared/sessionCode'
import { outcome } from '../tasks/display'
import type { Task } from '../tasks/types'
import type { CiWork } from './ciWork'
import './ciWorkList.css'

type Props = {
  work: CiWork[]
  show: (task: Task) => void
  data: WorkflowSnapshot
  compact?: boolean
}

function provenance(row: CiWork, data: WorkflowSnapshot) {
  if (row.head !== data.head)
    return {
      current: false,
      ref: 'Attempt ' + row.attempt + ' · Other commit ' + row.head.slice(0, 8),
    }
  if (!row.current || row.attempt !== data.attempt)
    return { current: false, ref: 'Past attempt ' + row.attempt }
  return { current: true, ref: 'Current' }
}

export function CiWorkList({ work, show, data, compact = false }: Props) {
  if (!work.length) return null
  const names = new Map(data.jobs.map((job) => [job.id, job.name]))
  const Container = compact ? 'div' : 'section'
  return (
    <Container
      className="ci-work-list"
      data-compact={compact}
      aria-label={compact ? undefined : 'Related CI work'}
    >
      {!compact && (
        <h3>
          Related CI work <Badge variant="secondary">{work.length}</Badge>
        </h3>
      )}
      <ul>
        {work.map((row) => {
          const { task } = row
          const { current, ref } = provenance(row, data)
          const jobs = row.jobs.map((id) => (current && names.get(id)) || 'Job #' + id).join(', ')
          const code = sessionCode(task.id)
          const discussion = row.kind === 'discussion'
          const Icon = discussion ? MessagesSquare : SearchCode
          const kind = discussion ? 'Discussion' : 'Investigation'
          const turn = discussion && task.handoff?.turn ? 'Turn ' + task.handoff.turn : undefined
          const profile = task.profile || task.profileRole || task.agent
          const status = outcome(task)
          return (
            <li key={task.id}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-description={task.title}
                title={[
                  code + ' · ' + task.title,
                  profile + ' · ' + task.repo,
                  jobs,
                  'Attempt ' + row.attempt + ' · ' + row.head,
                ].join('\n')}
                data-current={current}
                onClick={() => show(task)}
              >
                <code>
                  <span className="sr-only">Inspect </span>
                  {code}
                </code>
                <span className="ci-work-kind">
                  <Icon aria-hidden />
                  {kind}
                </span>
                <bdi className="ci-work-jobs">{jobs}</bdi>
                <span className="ci-work-meta">
                  <span className="ci-work-ref">
                    {!current && <History aria-hidden />}
                    {ref}
                  </span>
                  <bdi>{profile}</bdi>
                  {turn && <span>{turn}</span>}
                  <bdi>{task.repo}</bdi>
                </span>
                <Badge variant="secondary">{status}</Badge>
                <ArrowUpRight aria-hidden />
              </Button>
            </li>
          )
        })}
      </ul>
    </Container>
  )
}
