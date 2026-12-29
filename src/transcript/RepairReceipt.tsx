import { DeliveryHistory } from './DeliveryHistory'
import { RepairDelivery } from './RepairDelivery'
import { Button } from '@/components/ui/button'
import type { RepairProof, RepairReview } from '../../shared/repairChanges'
import { compareApproval } from './repairReviewFlow'

export function RepairReceipt({
  id,
  head,
  proof,
  data,
  select,
}: {
  id: string
  head: string
  proof: RepairProof
  data?: RepairReview
  select: (ids: string[]) => void
}) {
  const comparison = data && compareApproval(proof, data)
  const count = proof.selected.length
  return (
    <div className="flex flex-col gap-1 px-3 py-2 text-muted-foreground">
      <p>
        Approved snapshot <code title={proof.revision}>{proof.revision.slice(0, 10)}</code> ·{' '}
        {count} new {count === 1 ? 'file' : 'files'} included
        {proof.acknowledged ? ' · exclusions acknowledged' : ''}
      </p>
      <div role="status">
        {comparison?.phase === 'matches' && (
          <span className="text-foreground">Preview matches the approved revision.</span>
        )}
        {comparison?.phase === 'changed' && (
          <span className="text-foreground">
            Checkout changed since approval. The saved decision is unchanged.
          </span>
        )}
        {comparison?.phase === 'unavailable' &&
          'An approved file is no longer available for preview. The full comparison is unavailable.'}
        {comparison?.phase === 'different-selection' && (
          <div className="flex flex-col items-start gap-1">
            {comparison.paths.length > 0 && (
              <p className="max-h-16 overflow-auto wrap-anywhere">
                Compare using current contents of{' '}
                {comparison.paths.map((path, i) => (
                  <bdi key={path} dir="ltr">
                    {i ? ', ' : ''}
                    {path}
                  </bdi>
                ))}
                .
              </p>
            )}
            <Button
              size="xs"
              variant="outline"
              className="text-foreground"
              onClick={() => select(proof.selected)}
            >
              {count ? 'Preview approved selection' : 'Compare tracked files only'}
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {comparison?.phase === 'matches' &&
          data &&
          (data.files.length + data.additions.length > 0 ? (
            <RepairDelivery key={id + proof.revision} id={id} head={head} review={data} />
          ) : (
            <p>No approved files to deliver.</p>
          ))}
        <DeliveryHistory key={id} goal={id} head={head} revision={proof.revision} />
      </div>
    </div>
  )
}
