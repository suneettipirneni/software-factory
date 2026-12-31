import { Button } from '@/components/ui/button'
import type { ProductionState } from '../../shared/production/contracts'
import type { Run } from './desk'

export function WeeklyReview({
  data,
  run,
  open,
}: {
  data: ProductionState
  run: Run
  open: (id: string) => void
}) {
  const { review } = data
  const titles = new Map(data.tickets.map((t) => [t.id, t.title]))
  return (
    <article className="prod-stack" aria-label="Weekly review">
      <div className="prod-row">
        <h3 className="flex-1">Weekly review</h3>
        <Button size="sm" variant="outline" onClick={() => run({ type: 'review' })}>
          Review now
        </Button>
      </div>
      <p>Last seven days of local activity. No Codex turns.</p>
      {review && (
        <>
          <div aria-live="polite" className="prod-stack">
            <p>
              {new Date(review.from).toLocaleDateString()} – {new Date(review.at).toLocaleString()}
            </p>
            <dl className="prod-totals">
              <div>
                <dt>Active tickets</dt>
                <dd>{review.tickets}</dd>
              </div>
              <div>
                <dt>Landed</dt>
                <dd>{review.landed}</dd>
              </div>
              <div>
                <dt>Returned</dt>
                <dd>{review.returned}</dd>
              </div>
              <div>
                <dt>Edits adopted</dt>
                <dd>{review.adopted}</dd>
              </div>
              <div>
                <dt>Edits discarded</dt>
                <dd>{review.discarded}</dd>
              </div>
            </dl>
          </div>
          {!review.recurring.length ? (
            <p>No repeated failures across tickets.</p>
          ) : (
            <strong>Repeated failures</strong>
          )}
          {review.recurring.map(({ name, verify, count, ticketIds }) => (
            <div key={JSON.stringify([name, verify])}>
              <strong>
                {name} · {count} tickets
              </strong>
              <p>
                <code>{verify}</code>
              </p>
              <div className="prod-row">
                {ticketIds.map((id) =>
                  titles.has(id) ? (
                    <button
                      className="text-primary hover:underline text-left"
                      key={id}
                      onClick={() => open(id)}
                    >
                      {titles.get(id)}
                    </button>
                  ) : (
                    <span key={id}>Ticket unavailable</span>
                  ),
                )}
              </div>
            </div>
          ))}
        </>
      )}
    </article>
  )
}
