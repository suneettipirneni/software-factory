import { useLocalList } from './CatchUp'
import { MessagesSquare, Pin, Star, Users } from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Profile } from './Profile'
import { Portrait } from '../workspace/Crew'
import { agentRole } from '../../shared/pipelines'
import type { RecordItem } from '../../shared/contracts'
import './roomTools.css'

export function useFavorites(repo: string) {
  const { items, toggle } = useLocalList(repo, 'favorites')
  return { favorites: items, toggle }
}
export function RoomTools({
  people,
  active,
  starred,
  star,
  pinned,
  pins,
  switchTab,
  direct,
}: {
  people: RecordItem[]
  active: Set<string>
  starred: boolean
  star: () => void
  pinned: boolean
  pins: number
  switchTab: (pin: boolean) => void
  direct: boolean
}) {
  const roster = [...people].sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)))
  return (
    <div className="room-tools">
      <div className="room-tabs" role="group" aria-label="Conversation view">
        <Pressable type="button" aria-pressed={!pinned} onClick={() => switchTab(false)}>
          <MessagesSquare />
          Messages
        </Pressable>
        <Pressable
          type="button"
          title="View pinned messages"
          aria-pressed={pinned}
          onClick={() => switchTab(!pinned)}
        >
          <Pin />
          Pins{pins ? ' ' + pins : null}
        </Pressable>
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        title={starred ? 'Remove from favorites' : 'Add to favorites'}
        aria-pressed={starred}
        onClick={star}
      >
        <Star fill={starred ? 'currentColor' : 'none'} />
      </Button>
      {!direct && roster.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              title="Project members"
              aria-label={
                roster.length + (roster.length === 1 ? ' project member' : ' project members')
              }
            >
              <span className="room-stack">
                {roster.slice(0, 3).map((a) => (
                  <Portrait key={a.id} name={agentRole(a)} />
                ))}
              </span>
              <Users className="room-members-icon" />
              {roster.length}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" collisionPadding={8} className="room-members">
            <h3>Project members</h3>
            {roster.map((a) => (
              <Profile key={a.id} id={a.id}>
                <span className="room-member">
                  <Portrait name={agentRole(a)} />
                  <span>
                    <strong>{a.name}</strong>
                    <small>{a.jobTitle || agentRole(a)}</small>
                  </span>
                  {active.has(a.id) && <small className="room-active">Working</small>}
                </span>
              </Profile>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

export function roomNames(rows: ReadonlyArray<{ channel: string }>) {
  return [
    ...new Set([
      'general',
      'engineering',
      'review',
      ...rows.map((row) => row.channel).filter((channel) => !channel.startsWith('@')),
    ]),
  ]
}
