import { Compass, Code2, FlaskConical, ScanSearch, SlidersHorizontal, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { agentRole } from '../../shared/pipelines'
import { publicProfile, workingOn } from '../../shared/profileInfo'
import type { RecordItem } from '../../shared/contracts'
import type { Ticket } from '../../shared/production/contracts'
import type { Skill } from '../../shared/production/training'
import { Portrait } from '../workspace/Crew'
import { ProfileRuntime, Profile } from './Profile'
import './directory.css'

const departments = [
  ['Lead', 'Leadership', Compass, 'Planning · Delegation'],
  ['Builder', 'Design & engineering', Code2, 'Implementation · Debugging'],
  ['Tester', 'Quality assurance', FlaskConical, 'Reproduction · Regression testing'],
  ['Reviewer', 'Independent review', ScanSearch, 'Code review · Risk analysis'],
] as const

export function OrgChart({
  people,
  tickets,
  excluded,
  priority,
  skills,
  manage,
}: {
  people: RecordItem[]
  tickets: Ticket[]
  excluded: string[]
  priority: string[]
  skills?: Skill[]
  manage: (person: RecordItem) => void
}) {
  const groups = departments
    .map(([role, title, Icon, fallback]) => ({
      role,
      title,
      Icon,
      fallback,
      members: people.filter((p) => agentRole(p) === role),
    }))
    .filter((g) => g.members.length)
  return (
    <div
      className="org-chart"
      aria-label="Org chart by function"
      data-branches={groups.filter((g) => g.role !== 'Lead').length}
    >
      {groups.map(({ role, title, Icon, fallback, members }) => (
        <section key={role} data-role={role}>
          <h3>
            <Icon size={15} />
            {title}
            <span>{members.length}</span>
          </h3>
          <div>
            {members.map((a) => {
              const info = publicProfile(a, skills)
              const live = tickets.find((t) => workingOn([t], a.id))
              const status = live
                ? (live.boardIssue || live.title) + ' · ' + (live.turn?.kind ?? live.phase)
                : excluded.includes(a.id)
                  ? 'Off project'
                  : priority.includes(a.id)
                    ? 'Prioritized'
                    : 'Auto assign'
              const tags = info.expertise.length ? info.expertise.join('  ·  ') : fallback
              return (
                <article key={a.id} data-live={!!live} data-off={excluded.includes(a.id)}>
                  <Profile id={a.id}>
                    <span className="org-name">
                      <span className="org-face" title={status}>
                        <span className="org-status">
                          {live ? 'Working on ' : ''}
                          {status}
                        </span>
                        <Portrait name={info.role} />
                      </span>
                      <span className="org-title">
                        <strong>
                          {a.name}
                          {priority.includes(a.id) && (
                            <Star size={13} aria-label="Prioritized" fill="currentColor" />
                          )}
                        </strong>
                        <small>
                          {a.name === info.title ? title : info.title}{' '}
                          {live ? (
                            <em>{live.turn?.kind === 'review' ? 'Reviewing' : 'Working'}</em>
                          ) : excluded.includes(a.id) ? (
                            ' · Off project'
                          ) : (
                            ''
                          )}
                        </small>
                      </span>
                    </span>
                  </Profile>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title={'Manage ' + a.name}
                    aria-label={'Manage ' + a.name}
                    onClick={() => manage(a)}
                  >
                    <SlidersHorizontal />
                  </Button>
                  <div className="org-specialty" title={tags}>
                    {info.expertise.length > 2 ? (
                      <>
                        {info.expertise.slice(0, 2).join(' · ')} <b>+{info.expertise.length - 2}</b>
                      </>
                    ) : (
                      tags
                    )}
                  </div>
                  <ProfileRuntime person={a} />
                </article>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
