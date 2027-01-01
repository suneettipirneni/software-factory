import { Pause, Play, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Ticket } from '../../shared/production/contracts'
import { workLabel } from '../team/workMessages'
import { ticketActions } from './desk'
import { useProjectWork } from './ProjectWork'

export function WorkControls({ ticket, compact = false }: { ticket: Ticket; compact?: boolean }) {
  const { desk, run } = useProjectWork()
  const [action] = ticketActions(ticket)
  if (action !== 'pause' && action !== 'resume') return null
  const pausing = action === 'pause'
  const label = pausing ? 'Pause work' : 'Resume work'
  const disabled = desk.phase === 'writing'
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        variant={pausing ? 'outline' : 'default'}
        size={compact ? 'xs' : 'sm'}
        disabled={disabled}
        data-work-toggle={ticket.id}
        aria-label={compact ? workLabel(ticket, label) : label}
        onKeyDown={(e) => {
          if (e.repeat) e.preventDefault()
        }}
        onClick={() => run({ type: action, id: ticket.id })}
      >
        {pausing ? <Pause /> : <Play />}
        {compact ? (pausing ? 'Pause' : 'Resume') : label}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size={compact ? 'xs' : 'sm'}
        disabled={disabled}
        data-work-command={ticket.id}
        aria-label={compact ? workLabel(ticket, 'Stop work') : undefined}
        onClick={() => run({ type: 'cancel', id: ticket.id })}
      >
        {!compact && <Square />}
        {compact ? 'Stop work' : 'Cancel run'}
      </Button>
    </div>
  )
}
