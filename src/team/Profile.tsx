import type { Ticket } from '../../shared/production/contracts'
import { createContext, useContext, useState, type ReactElement, type ReactNode } from 'react'
import { MessageCircle, UserRound } from 'lucide-react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Button, Pressable } from '@/components/ui/button'
import { Dialog } from '../ui'
import { Portrait } from '../workspace/Crew'
import { profileInfo, publicProfile } from '../../shared/profileInfo'
import type { RecordItem } from '../../shared/contracts'
import { type Skill } from '../../shared/production/training'
import type { Library } from '../workspace/library'
import { RuntimeEditor, RuntimeLabel } from './RuntimeEditor'
import './profile.css'

type Directory = {
  library: Library
  people: RecordItem[]
  skills?: Skill[]
  working: Set<string>
  tickets?: Ticket[]
  excluded: Set<string>
  message: (a: RecordItem) => void
}
type Selection = { id: string; onMessage?: () => void }
export const ProfileExit = createContext<(() => void) | undefined>(undefined)
const Profiles = createContext<
  | (Directory & { edit: (person: RecordItem) => void; show: (selection: Selection) => void })
  | undefined
>(undefined)

export function useMentionRoster() {
  return useContext(Profiles)?.people ?? []
}

export function ProfileRuntime({ person }: { person: RecordItem }) {
  const directory = useContext(Profiles)
  return <RuntimeLabel person={person} edit={directory?.edit} />
}

function Details({ person, full = false }: { person: RecordItem; full?: boolean }) {
  const directory = useContext(Profiles)!
  const bio = publicProfile(person, directory.skills, full ? directory.tickets : [])
  const { training: lessons, contributions } = bio
  return (
    <div className="person-details" data-role={bio.role}>
      {full && <div className="profile-cover" aria-hidden="true" />}
      <div className="person-identity">
        <Portrait name={bio.role} />
        <div className="min-w-0">
          <strong>{bio.name}</strong>
          <p>
            {bio.title}
            {directory.excluded.has(person.id) ? ' · Off project' : ''}
          </p>
        </div>
      </div>
      {full && (
        <div className="profile-contact">
          <Button onClick={() => directory.message(person)}>
            <MessageCircle /> Message {person.name}
          </Button>
          {directory.working.has(person.id) && <span>Working now</span>}
        </div>
      )}
      {full ? <ProfileRuntime person={person} /> : <RuntimeLabel person={person} />}
      <section>
        {full && <h3>About</h3>}
        <p>
          {bio.description} {full && bio.approach}
        </p>
      </section>
      {full && contributions.length > 0 && (
        <section>
          <h3>Recent project work</h3>
          {contributions.map((ticket) => (
            <article key={ticket.id}>
              <strong>
                {ticket.issue && ticket.issue + ' · '}
                {ticket.title}
              </strong>
              <small>
                {ticket.stage} ·{' '}
                {new Date(ticket.at).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </small>
              <p>{ticket.text}</p>
            </article>
          ))}
        </section>
      )}
      {full && bio.expertise.length > 0 && <h3>Expertise</h3>}
      {bio.expertise.length > 0 && (
        <div className="person-skills">
          {bio.expertise.slice(0, full ? undefined : 3).map((skill) => (
            <span key={skill}>{skill}</span>
          ))}
          {!full && bio.expertise.length > 3 && <span>+{bio.expertise.length - 3}</span>}
        </div>
      )}
      {full && lessons.length > 0 && (
        <div className="person-training">
          <strong>Installed skills</strong>
          {lessons.map((s) => (
            <div key={s.name}>
              {s.name}
              <span>{s.scope === 'project' ? 'Project' : 'Global'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
export function ProfileDirectory({ children, ...directory }: Directory & { children: ReactNode }) {
  const [editing, edit] = useState<RecordItem>()
  const [selection, show] = useState<Selection>()
  const person = directory.people.find((p) => p.id === selection?.id)
  return (
    <Profiles.Provider
      value={{
        ...directory,
        edit,
        show,
        message: (a) => {
          show(undefined)
          selection?.onMessage?.()
          directory.message(a)
        },
      }}
    >
      {children}
      {person && (
        <Dialog wide title="Teammate profile" close={() => show(undefined)}>
          <div className="person-full">
            <Details person={person} full />
          </div>
        </Dialog>
      )}
      {editing && (
        <RuntimeEditor
          key={editing.id}
          person={editing}
          library={directory.library}
          close={() => edit(undefined)}
        />
      )}
    </Profiles.Provider>
  )
}

export function Profile({
  id,
  children,
  asChild = false,
  preview = false,
  mention,
}: {
  id?: string
  children: ReactElement
  asChild?: boolean
  preview?: boolean
  mention?: string
}) {
  const directory = useContext(Profiles)
  const onMessage = useContext(ProfileExit)
  const person = id && directory?.people.find((p) => p.id === id)
  if (!person || !directory) return children
  const show = () => directory.show({ id: person.id, onMessage })
  return (
    <HoverCard openDelay={280} closeDelay={160}>
      <HoverCardTrigger asChild>
        {asChild ? (
          children
        ) : (
          <Pressable
            type="button"
            className={mention ? 'person-link team-mention' : 'person-link'}
            tabIndex={preview ? -1 : 0}
            aria-label={mention ? mention + ', view profile' : 'View profile for ' + person.name}
            aria-description={[
              profileInfo(person).title,
              directory.working.has(person.id)
                ? 'Working now'
                : directory.excluded.has(person.id)
                  ? 'Off project'
                  : '',
              ...(person.expertise ?? []),
            ]
              .filter(Boolean)
              .join(', ')}
            onClick={show}
          >
            {children}
          </Pressable>
        )}
      </HoverCardTrigger>
      <HoverCardContent
        className="person-preview"
        collisionPadding={10}
        align="start"
        side={asChild ? 'right' : 'top'}
      >
        <Details person={person} />
        <Button variant="ghost" size="sm" onClick={show}>
          <UserRound />
          View profile
        </Button>
      </HoverCardContent>
    </HoverCard>
  )
}
