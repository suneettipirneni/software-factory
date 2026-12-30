import { ChangingText } from '@/components/ui/changing-text'
import { Badge } from '@/components/ui/badge'
import { outcome } from './display'
import { colors, type Task } from './types'

export function Status({ task: t }: { task: Task }) {
  const status = outcome(t)
  const tone =
    status === 'Failed'
      ? 'var(--destructive)'
      : status === 'Approved'
        ? 'var(--success)'
        : ['Paused', 'Stopped', 'Interrupted'].includes(status)
          ? 'var(--muted-foreground)'
          : colors[t.stage]
  return (
    <Badge variant="secondary" className="status">
      <i style={{ background: tone }} />
      <ChangingText>{status}</ChangingText>
    </Badge>
  )
}
