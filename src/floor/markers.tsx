import { AlertTriangle, ClipboardCheck, Crown, Layers, ShieldCheck, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { FloorProps, Zone } from './Floor'
import { colors } from '../tasks/types'
type Point = { stage: Zone; at: [number, number, number]; icon: typeof Crown; names: string[] }
export const points: Point[] = [
  {
    stage: 'Queued',
    at: [-5.84, 3.42, -1.4],
    icon: Layers,
    names: ['Queue', 'Orders', 'Requests', 'Inbox'],
  },
  {
    stage: 'Planning',
    at: [0, 5.39, -2.48],
    icon: Crown,
    names: ['Lead', 'Chef', 'Director', 'Manager'],
  },
  {
    stage: 'Testing',
    at: [5.1, 3.62, -3.76],
    icon: ShieldCheck,
    names: ['Checks', 'Ovens', 'Soundcheck', 'Checks'],
  },
  {
    stage: 'Building',
    at: [-1.89, 2.75, 1.458],
    icon: Users,
    names: ['Workers', 'Cooks', 'Players', 'Team'],
  },
  {
    stage: 'Review',
    at: [4.05, 2.6, 4.97],
    icon: ClipboardCheck,
    names: ['Review', 'Tasting', 'Playback', 'Review'],
  },
  {
    stage: 'Friction',
    at: [-3.67, -0.55, 5.14],
    icon: AlertTriangle,
    names: ['Friction', 'Friction', 'Friction', 'Friction'],
  },
]
export function Marker({
  point,
  tasks,
  choose,
  skin,
  friction,
  selected,
}: FloorProps & { point: Point }) {
  const { stage, icon: Icon, names } = point
  const name = names[['Factory', 'Kitchen', 'Studio', 'Office'].indexOf(skin)]
  const count = stage === 'Friction' ? friction : tasks.filter((t) => t.stage === stage).length
  const color =
    stage === 'Friction'
      ? '#f8938b'
      : stage === 'Planning'
        ? '#ffcd66'
        : stage === 'Building'
          ? '#74e5ab'
          : stage === 'Testing'
            ? '#75d7fa'
            : stage === 'Review'
              ? '#cfacf9'
              : colors.Queued
  return (
    <Button
      variant="outline"
      data-empty={!count}
      data-zone={stage}
      title={'Focus ' + name}
      aria-label={name + ' ' + count}
      data-focused={selected?.stage === stage}
      style={{ '--led': color } as React.CSSProperties}
      className="marker-label"
      onClick={() => choose(stage)}
    >
      <Icon />
      {name} <span>{count}</span>
    </Button>
  )
}
