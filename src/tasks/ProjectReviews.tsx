import { ChevronRight, CircleAlert, FlaskConical, GitCompareArrows, GitMerge } from 'lucide-react'
import { useProjectWork } from '../production/ProjectWork'
import type { ReviewItem } from '../production/reviews'
import './project-reviews.css'

const icons = { ticket: GitCompareArrows, trial: FlaskConical, landing: GitMerge }

export function ProjectReviews({
  items,
  withSessions,
}: {
  items: ReviewItem[]
  withSessions: boolean
}) {
  const { openItem, desk } = useProjectWork()
  if (!items.length) return null
  return (
    <section aria-label="Project decisions" className="project-reviews" data-mixed={withSessions}>
      <h3>
        Project decisions <span>{items.length}</span>
      </h3>
      {items.map((item) => {
        const Icon = item.failed ? CircleAlert : icons[item.kind]
        return (
          <button
            type="button"
            key={item.id}
            data-failed={item.failed}
            disabled={desk.phase === 'writing'}
            onClick={() => openItem(item)}
          >
            <Icon aria-hidden="true" />
            <span>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
            </span>
            <span>{item.action}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        )
      })}
    </section>
  )
}
