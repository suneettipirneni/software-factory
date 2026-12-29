import { staffed } from './staffing'
import { sessionCode } from '../../shared/sessionCode.ts'
import { taskName } from '../tasks/identity'
import { useState, useEffect, type RefObject } from 'react'
import {
  MessageCircle,
  ArrowRight,
  Terminal,
  FileDiff,
  Pause,
  CircleCheck,
  AlertCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Task } from '../tasks/types'
import { commandLabel } from '../tasks/activity'
import './bubbles.css'
const shorten = (s: string) =>
  s
    .replace(/[*_~\x60#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
function detail(t: Task) {
  const entry = t.entries.at(-1)
  if (t.paused) return { Icon: Pause, text: 'Paused · ' + t.title }
  if (t.outcome === 'failed') return { Icon: AlertCircle, text: 'Failed · ' + t.title }
  if (entry?.kind === 'tool')
    return {
      Icon: Terminal,
      text: (entry.toolState === 'input-available' ? 'Running · ' : '') + commandLabel(entry.text),
    }
  if (entry?.kind === 'diff') return { Icon: FileDiff, text: 'Updated ' + entry.text }
  if (entry?.kind === 'assistant' && entry.text.trim())
    return { Icon: MessageCircle, text: entry.text }
  if (t.handoff) return { Icon: MessageCircle, text: t.handoff.topic }
  if (t.stage === 'Review') return { Icon: CircleCheck, text: 'Ready for review · ' + t.title }
  return { Icon: MessageCircle, text: t.title }
}
export function ActivityBubbles({
  tasks,
  selected,
  moving,
  show,
  plane,
}: {
  tasks: Task[]
  selected?: Task
  moving: boolean
  show: (t: Task) => void
  plane: RefObject<HTMLDivElement | null>
}) {
  const [turn, next] = useState(0)
  const [held, hold] = useState(false)
  const visible = staffed(tasks, selected).map((x) => x.task)
  const pinned = visible.find((t) => t.id === selected?.id)
  const live = visible.filter((t) => t.following && !t.paused)
  const active = visible.filter((t) => !t.paused && t.stage !== 'Review')
  const choices = live.length ? live : active.length ? active : visible
  useEffect(() => {
    if (!moving || held || pinned || choices.length < 2) return
    const timer = setInterval(() => next((i) => i + 1), 6500)
    return () => clearInterval(timer)
  }, [moving, held, !!pinned, choices.length])
  const t = pinned || choices[turn % choices.length]
  if (!t) return null
  const { Icon, text } = detail(t)
  const previous = t.handoff?.previous ?? t.parent
  const sender = tasks.find((p) => p.id === previous)
  const name = taskName(t)
  const from = t.handoff?.from || sender?.profile
  return (
    <div
      ref={plane}
      className="signals"
      data-task={t.id}
      data-from={previous}
      data-motion={moving}
      data-active={t.following || (!t.paused && t.stage !== 'Review' && t.source === 'Demo')}
    >
      <svg aria-hidden>
        <path className="relay" />
        <path className="packet" />
        <path className="leader" />
        <circle r="3" />
      </svg>
      <div
        className="speech"
        key={t.id}
        onMouseEnter={() => hold(true)}
        onMouseLeave={() => hold(false)}
        onFocus={() => hold(true)}
        onBlur={() => hold(false)}
      >
        <Button
          variant="ghost"
          title={'Open ' + sessionCode(t.id) + ' · ' + t.title}
          onClick={() => show(t)}
        >
          <span>
            <Icon />
            {from && (
              <>
                {from}
                <ArrowRight />
              </>
            )}
            {name}
            <small>{t.handoff ? '#' + t.handoff.channel : t.stage}</small>
            <i />
          </span>
          <span>{shorten(text)}</span>
        </Button>
        {sender && (
          <Button size="xs" variant="ghost" className="sender" onClick={() => show(sender)}>
            View handoff · {sessionCode(sender.id)}
          </Button>
        )}
      </div>
    </div>
  )
}
