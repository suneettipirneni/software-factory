import type { RecordItem } from '../../shared/contracts'
import { MemoryPage } from './MemoryPage'
import { Experience } from './Experience'
import { useLayoutEffect, useRef } from 'react'
import { Button, Pressable } from '@/components/ui/button'
import { WorkspacePage } from '@/components/ui/workspace'
import { ShieldCheck, Plus } from 'lucide-react'
import { useProjectWork, ProjectError } from './ProjectWork'
import { Interview, complete } from './Interview'
import { Experiment } from './Forms'
import { TrialView } from './Proof'
import { WeeklyReview } from './WeeklyReview'
import './production.css'

export function KnowledgeTabs() {
  const { desk, visit } = useProjectWork()
  const nav = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const bar = nav.current
    const tab = bar?.querySelector<HTMLElement>('[aria-current]')
    if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return
    const bounds = bar.getBoundingClientRect()
    const selected = tab.getBoundingClientRect()
    if (selected.left < bounds.left || selected.right > bounds.right)
      bar.scrollLeft += selected.left - bounds.left - (bounds.width - selected.width) / 2
  }, [desk.screen, !!desk.data])
  if (!desk.data) return <ProjectError />
  return (
    <nav ref={nav} aria-label="Knowledge" className="knowledge-tabs">
      {(
        [
          ['Work', 'References'],
          ['ProjectMemory', 'Project memory'],
          ['GlobalMemory', 'Global memory'],
          ['Skills', 'Project skills'],
          ['Trials', 'Skill trials'],
        ] as const
      ).map(([screen, label]) => (
        <Pressable
          type="button"
          key={screen}
          disabled={desk.phase === 'writing'}
          aria-current={
            desk.screen === screen || (screen === 'Trials' && desk.screen === 'Experiment')
              ? 'page'
              : undefined
          }
          onClick={() => visit(screen)}
        >
          {label}
        </Pressable>
      ))}
    </nav>
  )
}

export function ProjectKnowledge({ agents }: { agents: RecordItem[] }) {
  const { desk, run, visit, openTicket, audit } = useProjectWork()
  const { data, screen } = desk
  if (!data) return null
  if (screen === 'ProjectMemory' || screen === 'GlobalMemory')
    return (
      <WorkspacePage className="resource-page" data-collection="Knowledge">
        <KnowledgeTabs />
        <MemoryPage
          key={desk.project}
          scope={screen === 'ProjectMemory' ? 'project' : 'personal'}
          agents={agents}
        />
      </WorkspacePage>
    )
  const ready = complete(data.skills)
  const trials = data.trials
    .slice()
    .sort(
      (a, b) =>
        Number(b.id === desk.trialId) - Number(a.id === desk.trialId) ||
        Number(b.phase === 'won') - Number(a.phase === 'won'),
    )
  const due = data.auditDue
  return (
    <WorkspacePage className="resource-page" data-collection="Knowledge">
      <KnowledgeTabs />
      <div className="production project-rules">
        <ProjectError />
        <fieldset className="prod-stack" disabled={desk.phase === 'writing'}>
          {screen === 'Skills' ? (
            <>
              <Experience />
              <Interview key={JSON.stringify(data.skills)} skills={data.skills} run={run} />
              {ready && (
                <div className="prod-row">
                  <Button variant="outline" size="sm" onClick={audit}>
                    <ShieldCheck />
                    Audit agent rules
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => visit('Experiment')}>
                    Test a change
                  </Button>
                </div>
              )}
            </>
          ) : screen === 'Experiment' ? (
            <Experiment key={JSON.stringify(data.skills)} skills={data.skills} run={run} />
          ) : (
            <>
              <div className="prod-row">
                <h3 className="flex-1">Skill trials</h3>
                <Button size="sm" onClick={() => visit(ready ? 'Experiment' : 'Skills')}>
                  <Plus />
                  {ready ? 'New trial' : 'Set up skills'}
                </Button>
              </div>
              {!trials.length && (
                <p>
                  Compare one rule change on identical tasks. Blind reviewers score each version
                  before you decide whether to adopt the edit.
                </p>
              )}
              {trials.map((t) => (
                <TrialView key={t.id + t.phase} trial={t} run={run} />
              ))}
              <WeeklyReview data={data} run={run} open={openTicket} />
              {!!due && (
                <p className="text-xs">
                  {due <= Date.now()
                    ? 'Weekly review due'
                    : 'Next review · ' + new Date(due).toLocaleDateString()}
                </p>
              )}
            </>
          )}
        </fieldset>
      </div>
    </WorkspacePage>
  )
}
