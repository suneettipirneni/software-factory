import { useProjectWork } from '../production/ProjectWork'
import { Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { workLink } from '../team/workLinks'
import { copy } from '../transcript/copy'

export function CopyGoalLink({ repo, id }: { repo: string; id: string }) {
  const { linkScope } = useProjectWork()
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label="Copy goal link"
      title="Copy Team link"
      onClick={() => copy(workLink(linkScope(repo), 'GOAL-' + id))}
    >
      <Link2 />
    </Button>
  )
}
