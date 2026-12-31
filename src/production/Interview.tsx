import { useState } from 'react'
import { Download, Compass, Target, Microscope, Check, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { skillKeys, type Skills } from '../../shared/production/contracts'
import type { Run } from './desk'
import './skills.css'

export const prompts = {
  'design-principles': {
    title: 'Design principles',
    icon: Compass,
    question: 'Which trade-offs should guide the team?',
    example: 'Prefer a small, reversible change over a new dependency.',
  },
  'project-goals': {
    title: 'Project goals',
    icon: Target,
    question: 'What outcome should every change support?',
    example: 'Keep cold startup under two seconds.',
  },
  'empirical-research': {
    title: 'Empirical research',
    icon: Microscope,
    question: 'What evidence would convince you?',
    example: 'Run the regression suite before and after each fix.\nnode --test',
  },
}
export const complete = (skills: Skills) =>
  skillKeys.every((key) => skills[key]?.trim().length >= 10)

export function Interview({ skills, run }: { skills: Skills; run: Run }) {
  const [answers, set] = useState<Partial<Skills>>({})
  const next = { ...skills }
  for (const k of skillKeys) next[k] = [skills[k], answers[k]?.trim()].filter(Boolean).join('\n')
  const changed = skillKeys.some((k) => next[k] !== skills[k])
  const saved = skillKeys.filter((k) => skills[k]).length
  return (
    <form
      className="skill-editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (changed) run({ type: 'skills', skills: next })
      }}
    >
      <div className="prod-row">
        <h3 className="flex-1">Project skills</h3>
        <span className="skill-progress">
          {saved === 3 ? (
            <>
              <Check size={14} />
              Configured
            </>
          ) : (
            saved + ' of 3 saved'
          )}
        </span>
      </div>
      <p>
        These decisions guide new Codex sessions and goals in this checkout. Write one per line.
      </p>
      {skillKeys.map((key) => {
        const { icon: Icon, title, question, example } = prompts[key]
        const value = skills[key]
        const limit = 3000 - (value ? value.length + 1 : 0)
        return (
          <div className="skill-row" key={key}>
            <Icon size={17} aria-hidden="true" />
            <div>
              <div className="prod-row">
                <label htmlFor={key}>{title}</label>
                {value && (
                  <a
                    className="ml-auto"
                    aria-label={'Download ' + key + '.md'}
                    title={'Download ' + key + '.md'}
                    href={
                      'data:text/markdown;charset=utf-8,' +
                      encodeURIComponent('# ' + title + '\n\n' + value + '\n')
                    }
                    download={key + '.md'}
                  >
                    <Download size={14} />
                  </a>
                )}
              </div>
              {value && <div className="skill-text">{value}</div>}
              {value && answers[key] === undefined ? (
                limit > 0 && (
                  <Button
                    size="xs"
                    variant="ghost"
                    type="button"
                    onClick={() => set({ ...answers, [key]: '' })}
                  >
                    <Plus />
                    Add decision
                  </Button>
                )
              ) : (
                <>
                  <p>
                    {question}
                    {key === 'empirical-research' &&
                      ' Put one test command on its own line to reuse it in new comparisons.'}
                  </p>
                  <Textarea
                    id={key}
                    aria-label={title}
                    placeholder={value ? 'Add a decision…' : example}
                    minLength={value ? 1 : 10}
                    maxLength={limit}
                    value={answers[key] ?? ''}
                    onChange={(e) => set({ ...answers, [key]: e.target.value })}
                  />
                </>
              )}
            </div>
          </div>
        )
      })}
      {(saved < 3 || changed) && (
        <div className="prod-row">
          <Button type="submit" disabled={!changed}>
            Save skills
          </Button>
          {changed && !complete(next) && (
            <span className="text-xs">You can finish setup later.</span>
          )}
        </div>
      )}
    </form>
  )
}
