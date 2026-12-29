import { toast } from 'sonner'
import { useEffect, useReducer, useRef, useState } from 'react'
import type { TeamPost } from '../../shared/contracts'
import type { BranchTopic } from '../../shared/branchTopic'
import { repairReceipt, type RepairReceipt } from '../../shared/repairReceipt'
import { quoteReply, repairReplies, prepareRepair, repairInstructions } from '../../shared/repairs'
import { flushWrites, request } from '../workspace/storage'
import { openRepair } from './openRepair'
import type { RepairFields } from './RepairBrief'
import { repairTransition } from './repairFlow'

const blank: RepairFields = { branch: '', title: '', instructions: '', checks: '', selected: [] }

export function useRepairHandoff(post: TeamPost, topic: BranchTopic, destination?: { id: string }) {
  const root = post.id
  const [rows, setRows] = useState<RepairReceipt[]>([])
  const [history, setHistory] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [flow, send] = useReducer(repairTransition, { phase: 'idle' })
  const [id] = useState(() => crypto.randomUUID())
  const [fields, setFields] = useState(blank)
  const [replies, setReplies] = useState<TeamPost[]>([])
  const generation = useRef(0)
  const active = useRef(false)
  const busy = flow.phase === 'saving' || flow.phase === 'opening'
  async function refresh() {
    const n = ++generation.current
    setHistory('loading')
    try {
      const list = repairReceipt.array().parse(await request('repairs', { action: 'list', root }))
      if (n !== generation.current) return
      setRows(list)
      setHistory('ready')
    } catch {
      if (n === generation.current) setHistory('failed')
    }
  }
  useEffect(() => {
    void refresh()
    return () => {
      generation.current++
      active.current = false
    }
    // The project list can point at a fix created in another window after
    // this thread mounted. Re-read history even on a same-thread jump.
  }, [root, destination])
  const checked = replies.filter((p) => fields.selected.includes(p.id))
  const parsed = prepareRepair.safeParse({
    action: 'prepare',
    id,
    root,
    topic,
    branch: fields.branch.trim(),
    title: fields.title,
    instructions: fields.instructions,
    checks: fields.checks
      .split('\n')
      .map((c) => c.trim())
      .filter(Boolean),
    replies: checked.map(quoteReply),
  })
  const invalid = !parsed.success ? parsed.error.issues[0].path[0] : undefined
  const tooLong =
    parsed.success &&
    repairInstructions(parsed.data).length + parsed.data.instructions.length > 16000
  const enabled = parsed.success && !tooLong && checked.length === fields.selected.length
  async function recover(id: string) {
    if (active.current) return
    active.current = true
    send({ type: 'recover', id })
    try {
      const body = prepareRepair.parse(await request('repairs', { action: 'recover', id, root }))
      if (!active.current) return
      if (body.id !== id || body.root !== root || body.topic.head !== topic.head)
        throw Error('The repair changed. Refresh Team.')
      setFields({
        title: body.title,
        instructions: body.instructions,
        checks: body.checks.join('\n'),
        branch: body.branch,
        selected: body.replies.map((p) => p.id),
      })
      setReplies(
        body.replies.map((r) => ({ ...r, parent: root, channel: post.channel, repo: post.repo })),
      )
      send({ type: 'restored', request: body })
    } catch (e) {
      send({ type: 'close' })
      toast.error(e instanceof Error ? e.message : 'Unable to recover this repair.')
      if (active.current) void refresh()
    } finally {
      active.current = false
    }
  }
  async function save() {
    if (active.current || !enabled || !parsed.success) return
    active.current = true
    const body =
      flow.phase === 'refused' || flow.phase === 'recovered'
        ? flow.request
        : { ...parsed.data, id: crypto.randomUUID() }
    send({ type: 'submit', request: body })
    try {
      await flushWrites()
      if (!active.current) return
      const receipt = repairReceipt.parse(await request('repairs', body))
      if (!active.current) return
      const event = { type: 'confirmed' as const, receipt }
      if (
        repairTransition({ phase: 'saving', request: body }, event).phase !== 'saved' ||
        receipt.project !== post.repo
      )
        throw Error('Could not confirm the draft. Retry the same request.')
      send(event)
      setFields(blank)
    } catch (e) {
      send({
        type: 'error',
        id: body.id,
        message: e instanceof Error ? e.message : 'Could not confirm the draft.',
      })
    } finally {
      if (active.current) void refresh()
      active.current = false
    }
  }
  async function open(receipt: RepairReceipt) {
    if (active.current || receipt.phase !== 'ready') return
    active.current = true
    send({ type: 'open', receipt })
    try {
      await openRepair(receipt, () => active.current)
    } catch (e) {
      active.current = false
      send({
        type: 'error',
        id: receipt.id,
        message: e instanceof Error ? e.message : 'Could not switch checkout.',
      })
    }
  }
  return {
    rows,
    history,
    flow,
    fields,
    replies,
    busy,
    invalid,
    tooLong,
    enabled,
    refresh,
    recover,
    save,
    open,
    edit(posts: TeamPost[]) {
      setReplies(repairReplies(posts, post))
      send({ type: 'edit' })
    },
    change(value: RepairFields) {
      send({ type: 'edit' })
      setFields(value)
    },
    close() {
      send({ type: 'close' })
    },
  }
}
