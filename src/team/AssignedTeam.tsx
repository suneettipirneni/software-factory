import { teamMembers, type Crew } from '../../shared/production/staffing'
import { useProjectWork } from '../production/ProjectWork'

export function AssignedTeam({ crew, active }: { crew?: Crew; active?: string[] }) {
  const { desk } = useProjectWork()
  const members = teamMembers(crew)
  if (!crew || !members.length) return null
  const owner = crew.delivery ?? crew.lead
  const learning = desk.data?.experience
  const related = learning?.stacks.find((s) => learning.stack.includes(s.name) && s.landed)
  return (
    <details className="min-w-0 text-xs text-muted-foreground">
      <summary className="cursor-pointer py-1 hover:text-foreground">
        {owner ? owner.name + ' coordinates' : 'Assigned team'} · {members.length}{' '}
        {members.length === 1 ? 'person' : 'people'}
      </summary>
      <div className="mt-1 grid max-h-52 min-w-0 gap-2 overflow-auto rounded-lg border p-3 wrap-anywhere">
        {members.map((member) => (
          <div key={member.id}>
            <p className="text-foreground">
              <strong className="font-medium">{member.name}</strong> ·{' '}
              {member.jobTitle ?? member.role}
              {active?.includes(member.id) && (
                <span className="text-emerald-400"> · Working now</span>
              )}
            </p>
            <p>
              {member === crew.delivery
                ? 'Updates & changes'
                : member === crew.lead
                  ? 'Scope & plan'
                  : member === crew.quality
                    ? 'Final quality review'
                    : member.role === 'Builder'
                      ? 'Implementation'
                      : 'Independent check'}
              {member.expertise.length > 0 ? ' · ' + member.expertise.join(', ') : ''}
            </p>
          </div>
        ))}
        {related && (
          <p>
            Experience with {related.name} · {related.landed} merged changes
            {related.tools[0] ? ' · ' + related.tools[0].name : ''}
          </p>
        )}
      </div>
    </details>
  )
}
