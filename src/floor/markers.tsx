import { useProjectWork } from '../production/ProjectWork'
import { AlertTriangle, ClipboardCheck, Crown, Layers, ShieldCheck, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { FloorProps, Zone } from './Floor'
import { center, departmentColors, departmentNames } from './departments'
import { colors } from '../tasks/types'
type Point = { stage: Zone; at: [number, number, number]; icon: typeof Crown; names: string[] }
export const points: Point[] = [
  {
    stage: 'Queued',
    at: [-5.39, 4.43, 1.32],
    icon: Layers,
    names: ['Queue', 'Orders', 'Requests', 'Inbox'],
  },
  {
    stage: 'Planning',
    at: [0, 5.88, -2.48],
    icon: Crown,
    names: ['Lead', 'Chef', 'Director', 'Manager'],
  },
  {
    stage: 'Testing',
    at: [5.1, 4.19, -3.76],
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
export function markerPosition(point: Point, skin: FloorProps['skin']): [number, number, number] {
  if (skin !== 'Factory') return point.at
  const { stage } = point
  if (stage === 'Queued') return [-8.56, 1.31, -0.28]
  if (stage === 'Friction') return [-0.52, -0.92, 7.2]
  const [x, , z] = center(stage)
  return z < 0 ? [x, 4.15, z - 2.36] : [x, 0.33, z + 2.71]
}
export function Marker({
  point,
  tasks,
  choose,
  skin,
  friction,
  selected,
  people,
  zoomDepartment,
}: FloorProps & { point: Point }) {
  const { stage, icon: Icon, names } = point
  const room =
    skin === 'Factory' &&
    stage !== 'Queued' &&
    stage !== 'Friction' &&
    people?.some((p) => p.agent.jobTitle || p.index > 0)
      ? stage
      : undefined
  const name = room
    ? departmentNames[room]
    : names[['Factory', 'Kitchen', 'Studio', 'Office'].indexOf(skin)]
  const { stations } = useProjectWork()
  const count = room
    ? (people?.filter((p) => p.zone === room).length ?? 0)
    : stage === 'Friction'
      ? friction
      : tasks.filter((t) => t.stage === stage).length +
        stations.filter((s) => s.stage === stage).length
  const color = room
    ? departmentColors[room]
    : stage === 'Friction'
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
      data-up={(skin === 'Factory' && (stage === 'Review' || stage === 'Building')) || undefined}
      title={room ? 'Zoom into ' + name : 'Focus ' + name}
      aria-label={name + ' ' + count}
      data-focused={selected?.stage === stage}
      style={{ '--led': color } as React.CSSProperties}
      className="marker-label"
      onClick={() => (room ? zoomDepartment?.(room) : choose(stage))}
    >
      <Icon />
      {name} <span>{count}</span>
    </Button>
  )
}
