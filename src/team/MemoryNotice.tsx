import { Pressable } from '@/components/ui/button'
import { ArrowUpRight, Brain, CircleAlert } from 'lucide-react'
import type { MemoryReceipt } from '../../shared/contracts'
import { useProjectWork } from '../production/ProjectWork'

export function SkillNotice({ scope, label }: { scope: 'project' | 'global'; label: string }) {
  const { desk, openMemory } = useProjectWork()
  return (
    <Pressable
      type="button"
      className="mt-1 flex items-center gap-1.5 rounded text-left text-xs text-muted-foreground hover:text-foreground"
      disabled={desk.phase === 'writing'}
      onClick={() => openMemory(scope === 'project' ? 'project' : 'personal')}
    >
      <Brain className="size-3.5 shrink-0 text-primary" /> {label}
      <ArrowUpRight className="size-3.5 shrink-0" />
    </Pressable>
  )
}
export function MemoryNotice({ receipt }: { receipt: MemoryReceipt }) {
  const { desk, openMemory } = useProjectWork()
  const { phase, scope } = receipt
  const notes = desk.data?.experience?.preferences
  const note =
    'id' in receipt ? notes?.find((n) => n.id === receipt.id && n.scope === scope) : undefined
  if ('id' in receipt && !note)
    return notes ? (
      <small className="block pt-1 text-xs text-muted-foreground">Memory changed or removed</small>
    ) : null
  const unconfirmed = phase === 'unconfirmed'
  const label = unconfirmed
    ? 'Memory update unconfirmed'
    : phase === 'removed'
      ? 'Memory removed'
      : phase === 'updated'
        ? 'Memory updated'
        : scope === 'project'
          ? 'Remembered in this project'
          : 'Remembered across projects'
  const Icon = unconfirmed ? CircleAlert : Brain
  return (
    <div role="status" className="mt-1 flex min-w-0">
      <Pressable
        type="button"
        disabled={desk.phase === 'writing'}
        title={note?.text}
        onClick={() => openMemory(scope, note?.id)}
        className="group inline-flex min-w-0 flex-wrap items-center gap-x-1.5 rounded py-0.5 text-left text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={unconfirmed ? 'size-3.5 text-warning' : 'size-3.5 text-primary'} />
        <span>{label}</span>
        {unconfirmed && <span className="underline">Check memory</span>}
        {phase !== 'saved' && <span>· {scope === 'project' ? 'Project' : 'Global'}</span>}
        {note && phase === 'updated' && <span className="truncate">· {note.text}</span>}
        <ArrowUpRight className="size-3.5 opacity-65 group-hover:opacity-100" />
      </Pressable>
    </div>
  )
}
