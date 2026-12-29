import { sessionCode } from '../../shared/sessionCode.ts'
import { useState } from 'react'
import { ClipboardCheck, MessagesSquare } from 'lucide-react'
import { Choice, Dialog } from '../ui'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { TeamPost } from '../../shared/contracts'
import type { Task } from '../tasks/types'
import { stored } from '../workspace/storage'

export function Decision({
  post,
  tasks,
  apply,
  close,
}: {
  post: TeamPost
  tasks: Task[]
  apply: (task: Task, text: string) => void
  close: () => void
}) {
  const [id, select] = useState<number | undefined>(
    tasks.find((t) => t.id === post.task)?.id ?? tasks[0]?.id,
  )
  const [text, edit] = useState(post.body.slice(0, 1000))
  const task = tasks.find((t) => t.id === id)
  const label = (t: Task) => sessionCode(t.id) + ' · ' + t.title
  const duplicate = task?.acceptance?.some((check) => check.post === post.id)
  return (
    <Dialog
      title="Create acceptance check"
      close={close}
      description={'From ' + post.author + ' in #' + post.channel}
    >
      <Choice
        label="Review session"
        options={tasks.map(label)}
        value={task ? label(task) : ''}
        onChange={(value) => select(tasks.find((t) => label(t) === value)?.id)}
      />
      <Textarea
        aria-label="Check description"
        maxLength={1000}
        value={text}
        onChange={(e) => edit(e.target.value)}
      />
      {duplicate && <p>A check from this message already exists in this session.</p>}
      <Button
        disabled={!task || duplicate || !text.trim()}
        onClick={() => task && apply(task, text.trim())}
      >
        <ClipboardCheck />
        Add to review
      </Button>
    </Dialog>
  )
}

export function DecisionSource({ id }: { id: string }) {
  const [open, set] = useState(false)
  const post = stored<TeamPost[]>('team', []).find((p) => p.id === id)
  if (!post) return null
  return (
    <>
      <Button size="icon-xs" variant="ghost" title="View team message" onClick={() => set(true)}>
        <MessagesSquare />
      </Button>
      {open && (
        <Dialog
          title={post.author + ' · #' + post.channel}
          close={() => set(false)}
          description={new Date(post.created).toLocaleString()}
        >
          <p className="whitespace-pre-wrap wrap-anywhere">{post.body}</p>
        </Dialog>
      )}
    </>
  )
}
