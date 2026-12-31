import { inspectDeliveryIndex } from './deliveryIndex.ts'
import type { DeliveryReceipt } from '../shared/deliveryReceipt.ts'
import { lstatSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { readdir, realpath, stat, lstat, mkdir } from 'node:fs/promises'
import { basename, join, resolve, delimiter, dirname } from 'node:path'
import { homedir } from 'node:os'
import { z } from 'zod'
import { git, exportSelection } from './workingTree.ts'
import { prepareTransfer, stageTransfer } from './transfer.ts'
import { branchTopic, type BranchTopic } from '../shared/branchTopic.ts'
import { checkRepairConfig, outsideSource, verifyRepairFiles, verifyTopic } from './repairTree.ts'
import type { Checkout, CheckoutStatus, ScopeList } from '../shared/scopes.ts'

const destination = {
  branch: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,79}$/,
      'Use a branch name with letters, numbers, dots, slashes, underscores or hyphens.',
    ),
  head: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
}
const scopeRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('create'), ...destination }).strict(),
  z.object({ action: z.literal('transfer'), ...destination, selection: exportSelection }).strict(),
])
// Only the service can supply a prepared delivery. The public project
// request schema accepts neither patches nor a bypass for review.
type Delivery = {
  action: 'delivery'
  branch: string
  head: string
  prepared: Awaited<ReturnType<typeof prepareTransfer>>
  check: () => void
  revalidate: () => Promise<void>
  created?: (target: string) => void
}
const previewRequest = z
  .object({
    id: z.string().regex(/^(root|[a-f0-9]{24})$/),
    head: z
      .string()
      .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
      .nullable(),
    branch: z.string().min(1).max(4096),
  })
  .strict()

const stalePreview = 'Checkout changed or is unavailable. Refresh checkouts and try again.'
// A space is invalid in a Git branch name, so this label cannot alias a ref.
const detachedHead = 'Detached HEAD'

// Read only the requested checkout. Porcelain v2 supplies local tracking data
// without fetching. No paths, conflict details or lock reasons leave the server.
async function checkoutStatus(
  path: string,
  input: z.infer<typeof previewRequest>,
): Promise<CheckoutStatus> {
  const keys = await git(path, ['config', '--includes', '--list', '--name-only', '-z'], 128 * 1024)
  if (
    keys
      .toString()
      .split('\0')
      .some((key) => /^filter\..*\.(clean|process)$/i.test(key))
  )
    throw Error('Git status unavailable because this repository uses external filters.')
  const output = await git(path, [
    'status',
    '--porcelain=v2',
    '--branch',
    '--ahead-behind',
    '-z',
    '--untracked-files=all',
    '--renames',
    '--ignore-submodules=dirty',
  ])
  let branch, head, upstream, divergence
  let staged = 0,
    unstaged = 0,
    untracked = 0,
    conflicts = 0
  const records = output.toString().split('\0')
  for (let i = 0; i < records.length; i++) {
    const row = records[i]
    if (row.startsWith('# branch.head ')) branch = row.slice(14)
    else if (row.startsWith('# branch.oid ')) head = row.slice(13)
    else if (row.startsWith('# branch.upstream ')) upstream = row.slice(18)
    else if (row.startsWith('# branch.ab ')) divergence = /^# branch\.ab \+(\d+) -(\d+)$/.exec(row)
    else if (row.startsWith('u ')) conflicts++
    else if (row.startsWith('? ')) untracked++
    else if (row.startsWith('1 ') || row.startsWith('2 ')) {
      if (row[2] !== '.') staged++
      if (row[3] !== '.') unstaged++
      if (row[0] === '2') i++ // Original name is another NUL-delimited field.
    }
  }
  // Porcelain v2 uses "(detached)" for two states. Verify the actual ref
  // against worktree metadata below, including a literal "(detached)" ref.
  const expectedHead = input.branch === detachedHead ? '(detached)' : input.branch
  if (branch !== expectedHead || (head === '(initial)' ? null : head) !== input.head)
    throw Error(stalePreview)

  const worktrees = await git(path, ['worktree', 'list', '--porcelain', '-z'])
  const record = worktrees
    .toString()
    .split('\0\0')
    .find((block) => block.startsWith('worktree ' + path + '\0'))
  const attributes = record?.split('\0')
  const expectedBranch =
    input.branch === detachedHead ? 'detached' : 'branch refs/heads/' + input.branch
  if (
    !attributes ||
    attributes.some((attr) => attr.startsWith('prunable')) ||
    !attributes.includes(expectedBranch) ||
    (input.head
      ? !attributes.includes('HEAD ' + input.head)
      : !attributes.some((attr) => /^HEAD 0+$/.test(attr)))
  )
    throw Error(stalePreview)
  return {
    ...input,
    staged,
    unstaged,
    untracked,
    conflicts,
    locked: attributes.some((attr) => attr.startsWith('locked')),
    tracking:
      upstream && divergence
        ? {
            phase: 'tracked',
            upstream,
            ahead: Number(divergence[1]),
            behind: Number(divergence[2]),
          }
        : { phase: 'unavailable', upstream },
  }
}

const markers = ['.git', 'package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'pom.xml']
const excluded = new Set(['node_modules', 'dist', 'build', 'release', 'vendor', 'target'])
const digest = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 24)
export const checkoutId = (dir: string, key: string) => digest(dir + '\0' + key)
const missing = 'This checkout is unavailable. Return to the original workspace.'

type Phase =
  'ready' | 'discovering' | 'preparing' | 'creating' | 'verifying' | 'staging' | 'refresh-required'
const transitions: Record<Phase, Phase[]> = {
  ready: ['discovering'],
  discovering: ['ready', 'preparing', 'creating', 'verifying', 'refresh-required'],
  preparing: ['creating', 'refresh-required'],
  creating: ['verifying', 'refresh-required'],
  verifying: ['ready', 'staging', 'refresh-required'],
  staging: ['ready', 'refresh-required'],
  'refresh-required': ['discovering'],
}

// Sessions outlive the picker. A removed directory can be replaced at exactly
// the same pathname while a runtime still has its database and jobs open.
export function identity(path: string) {
  const info = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (!info?.isDirectory()) return
  const actual = realpathSync(path)
  const marker = lstatSync(join(path, '.git'), { bigint: true, throwIfNoEntry: false })
  if (!info?.isDirectory() || actual !== path || marker?.isSymbolicLink()) return
  const key = [info.dev, info.ino, info.birthtimeNs]
  // Git can retarget a linked checkout's metadata file without replacing the
  // surrounding directory. Ordinary file edits and branch changes keep the ID.
  if (marker?.isFile()) key.push(marker.dev, marker.ino, marker.birthtimeNs, marker.mtimeNs)
  // Directory mtime changes during normal Git operations. Pin the directory
  // itself so replacing a repository in place invalidates old tabs and jobs.
  if (marker?.isDirectory())
    return key.join(':') + ':git:' + [marker.dev, marker.ino, marker.birthtimeNs].join(':')
  return key.join(':')
}

async function commonDirectory(path: string) {
  const dir = await git(path, ['rev-parse', '--git-common-dir']).catch(() => null)
  if (!dir) return
  return realpath(resolve(path, dir.toString().replace(/\n$/, ''))).catch(() => null)
}

async function childrenOf(root: string) {
  const children = await readdir(root, { withFileTypes: true })
  const dirs = children
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !excluded.has(d.name))
    .slice(0, 120)
  return Promise.all(
    dirs.map(async (d) => {
      const path = join(root, d.name)
      const items = await readdir(path).catch((): string[] => [])
      // A child .git file may point outside the selected project. Only explicit
      // roots and Git's own worktree registry can introduce linked checkouts.
      if (
        items.includes('.git') &&
        !(await lstat(join(path, '.git')).catch(() => null))?.isDirectory()
      )
        return null
      if (!markers.some((f) => items.includes(f))) return null
      return (await realpath(path).catch(() => null)) === path ? path : null
    }),
  )
}

async function listTrees(path: string) {
  const gitPath = join(path, '.git')
  const marker = await lstat(gitPath).catch(() => null)
  if (!marker?.isFile() && !marker?.isDirectory()) return []
  const text = await git(path, ['worktree', 'list', '--porcelain', '-z'])
    .then((b) => b.toString())
    .catch(() => null)
  if (!text) return []
  const common = await commonDirectory(path)
  if (!common) return []
  const trees = []
  for (const [i, block] of text.split('\0\0').entries()) {
    const [first, ...attrs] = block.split('\0')
    if (!first.startsWith('worktree ') || attrs.some((a) => a.startsWith('prunable'))) continue
    const tree = await realpath(first.slice(9)).catch(() => null)
    if (!tree) continue
    const dot = await lstat(join(tree, '.git')).catch(() => null)
    if (!dot?.isFile() && !dot?.isDirectory()) continue
    // A stale registration may point at a new, unrelated repository. Require
    // Git on both sides to agree before exposing that directory to the runner.
    if (tree !== path && (await commonDirectory(tree)) !== common) continue
    const branch = attrs.find((s) => s.startsWith('branch refs/heads/'))
    const head = attrs.find((a) => a.startsWith('HEAD '))?.slice(5)
    trees.push({
      path: tree,
      main: i === 0,
      branch: branch?.slice('branch refs/heads/'.length) || detachedHead,
      head: head && !/^0+$/.test(head) ? head : undefined,
      locked: attrs.some((a) => a.startsWith('locked')),
    })
  }
  return trees
}

function destinationPath(base: string, source: string, branch: string) {
  return resolve(
    base,
    digest(source),
    branch.replaceAll('/', '-') + '-' + digest(branch).slice(0, 6),
  )
}

async function createTree(
  current: Checkout,
  branch: string,
  head: string,
  base: string,
  checkSource: () => void,
  beforeRepair?: () => Promise<void>,
) {
  if (!current.branch || current.head !== head)
    throw Error('Refresh the project list and select a committed checkout.')
  if (current.branch === branch) throw Error('Choose a new branch name.')
  await git(current.path, ['check-ref-format', '--branch', branch]).catch(() => {
    throw Error('Choose a valid Git branch name.')
  })
  const existing = await git(current.path, ['branch', '--list', '--format=%(refname)', branch])
  if (existing.length) throw Error('This branch already exists. Choose a new branch name.')
  // Checkout can execute repository-defined smudge/process programs even when
  // hooks and global config are disabled. Do not create a partial branch first.
  const config = await git(current.path, ['config', '--null', '--name-only', '--list'])
  if (
    config
      .toString()
      .split('\0')
      .some((key) => /^filter\..*\.(smudge|process)$/i.test(key))
  )
    throw Error(
      'This repository uses custom checkout filters. Create its worktree in Git and refresh the project list.',
    )
  const dest = destinationPath(base, current.path, branch)
  if (beforeRepair) outsideSource(current.path, dest)
  // Validate Factory's storage directory and each child before descending.
  // Recursive mkdir on the destination alone follows existing parent links.
  for (const dir of [dirname(resolve(base)), resolve(base), dirname(dest)]) {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    if (!(await lstat(dir)).isDirectory()) throw Error('Choose a worktree location without links.')
  }
  const parent = await realpath(dirname(dest))
  // The source may have changed during preflight. Still pass the pinned SHA to
  // Git so even a concurrent commit cannot silently change the new checkout.
  const latest = await git(current.path, ['rev-parse', '--verify', 'HEAD'])
  if (beforeRepair) await beforeRepair()
  checkSource()
  if (latest.toString().trim() !== head) throw Error('HEAD changed. Refresh the project list.')
  if (realpathSync(dirname(dest)) !== parent) throw Error('Worktree storage changed. Try again.')
  if (lstatSync(dest, { throwIfNoEntry: false }))
    throw Error('The checkout location is already in use.')
  const path = join(parent, basename(dest))
  try {
    await git(current.path, [
      ...(beforeRepair ? ['--no-replace-objects'] : []),
      'worktree',
      'add',
      '--no-track',
      '-b',
      branch,
      path,
      head,
    ])
  } catch {
    if (beforeRepair)
      throw Error(
        'Git could not finish repair creation. A branch or worktree may remain. Refresh checkouts before retrying.',
      )
    throw Error(
      'Git could not create this worktree. Refresh the project list and check permissions and existing branches.',
    )
  }
  return path
}

export async function discoverProjects(
  folder: string,
  configured = process.env.FACTORY_PROJECTS || '',
  base = join(homedir(), '.software-factory', 'worktrees'),
) {
  const root = await realpath(folder)
  const initial = identity(root)
  if (!initial) throw Error(missing)
  let original = initial
  // Keep the picker selection alive for the session that created this repo.
  const adopted = new Map<string, string>()
  const idOf = (dir: string, key: string) => {
    if (dir === root) return 'root'
    const id = checkoutId(dir, key)
    return adopted.get(id) ?? id
  }
  let paths = new Map([['root', { path: root, key: original }]])
  let phase: Phase = 'ready'
  let queue = Promise.resolve()
  function transition(next: Phase) {
    if (!transitions[phase].includes(next))
      throw Error(`Invalid project transition ${phase} → ${next}`)
    phase = next
    if (next === 'refresh-required') paths.clear()
  }

  async function scan() {
    if (identity(root) !== original) throw Error(missing)
    const candidates = await childrenOf(root)
    const entries = new Map<string, Checkout>()
    const found = new Map<string, { path: string; key: string }>()
    function add(path: string, meta: Partial<Checkout> = {}) {
      if (entries.has(path)) return
      const key = identity(path)
      if (!key || (path === root && key !== original)) return
      const id = idOf(path, key)
      found.set(id, { path, key })
      entries.set(path, {
        id,
        path,
        name: basename(path),
        root: id === 'root',
        main: true,
        ...meta,
      })
    }
    for (const dir of new Set([root, ...configured.split(delimiter), ...candidates])) {
      if (!dir) continue
      const path = await realpath(dir).catch(() => null)
      if (!path || entries.has(path) || !(await stat(path).catch(() => null))?.isDirectory())
        continue
      for (const tree of await listTrees(path)) add(tree.path, tree)
      add(path)
    }
    if (!found.has('root') || identity(root) !== original) throw Error(missing)
    return { paths: found, choices: [...entries.values()] }
  }
  async function checkout(id: string) {
    if (id !== 'root' && !/^[a-f0-9]{24}$/.test(id)) throw Error(missing)
    if (!paths.has(id)) await handle('root', { action: 'list' })
    const entry = paths.get(id)
    if (
      !entry ||
      (id !== 'root' && identity(root) !== original) ||
      identity(entry.path) !== entry.key
    )
      throw Error(missing)
    return entry
  }
  async function preview(scope: string, body: unknown) {
    const input = previewRequest.parse(body)
    // Only previously listed IDs are eligible. Never rescan sibling repos
    // to service a preview, even for an outdated selection.
    const source = paths.get(scope)
    const target = paths.get(input.id)
    if (!source || !target) throw Error(stalePreview)
    const validate = () => {
      if (
        paths.get(scope)?.key !== source.key ||
        paths.get(input.id)?.key !== target.key ||
        identity(root) !== original ||
        identity(source.path) !== source.key ||
        identity(target.path) !== target.key
      )
        throw Error(stalePreview)
    }
    validate()
    const status = await checkoutStatus(target.path, input)
    validate()
    return status
  }
  async function lookup(id: string) {
    return (await checkout(id)).path
  }
  function serialized<T>(operation: () => Promise<T>): Promise<T> {
    // Only one operation can publish a snapshot. A queued retry starts with
    // fresh discovery, even if Git failed after writing part of a checkout.
    const result = queue.then(async () => {
      transition('discovering')
      const value = await operation()
      transition('ready')
      return value
    })
    queue = result.then(
      () => undefined,
      () => transition('refresh-required'),
    )
    return result
  }
  async function handle(id: string, body: unknown): Promise<ScopeList> {
    return operate(id, scopeRequest.parse(body))
  }
  // Only a durable creation receipt can identify a delivery checkout.
  // Inspect its Git data without acquiring its journal or starting its runtime.
  async function inspectDelivery(
    row: Extract<DeliveryReceipt, { target: string }>,
    check: () => void,
    beforeIndex?: () => Promise<void>,
  ) {
    const { source, target, head, branch, expected } = row
    try {
      const { choices } = await handle(source, { action: 'list' })
      check()
      const current = choices.find((c) => c.id === source)
      const dest = choices.find((c) => c.id === target)
      if (
        !current ||
        !dest ||
        dest.locked ||
        dest.main ||
        dest.root ||
        dest.branch !== branch ||
        dest.head !== head
      )
        return 'unavailable'
      const path = dest.path
      function guard() {
        check()
        const key = identity(path)
        if (!key || checkoutId(path, key) !== target) throw Error(missing)
      }
      guard()
      const location = destinationPath(base, current.path, branch)
      if (join(await realpath(dirname(location)), basename(location)) !== path) return 'unavailable'
      const common = await commonDirectory(current.path)
      if (!common || (await commonDirectory(path)) !== common) return 'unavailable'
      // A Team read also verifies the original repair. Do that Git work
      // before the final destination check so edits during it are visible.
      if (beforeIndex) await beforeIndex()
      const status = await inspectDeliveryIndex(path, branch, head, expected, guard)
      guard()
      return status
    } catch {
      return 'unavailable' as const
    }
  }
  async function deliver(id: string, input: Omit<Delivery, 'action'>) {
    const result = await operate(id, { ...input, action: 'delivery' })
    const checkout = result.choices.find((item) => item.id === result.selected)
    if (!checkout || !result.transfer) throw Error('Inspect Projects & worktrees before retrying.')
    return { checkout, result: result.transfer }
  }
  function operate(id: string, input: z.infer<typeof scopeRequest> | Delivery): Promise<ScopeList> {
    return serialized(async () => {
      let snapshot = await scan()
      const current = snapshot.choices.find((t) => t.id === id)
      const source = snapshot.paths.get(id)
      if (!current || !source) throw Error('This project is no longer available.')
      const checkSource = () => {
        if (identity(root) !== original || identity(source.path) !== source.key)
          throw Error(missing)
      }
      checkSource()
      let selected = id
      let transfer: ScopeList['transfer']
      if (input.action !== 'list') {
        let prepared
        if (input.action === 'transfer') {
          transition('preparing')
          prepared = await prepareTransfer(source.path, input.head, input.selection)
          checkSource()
        }
        if (input.action === 'delivery') {
          if (current.locked || current.head !== input.head)
            throw Error('The repair checkout is locked or changed.')
          transition('preparing')
          input.check()
          prepared = input.prepared
        }
        transition('creating')
        const confirm =
          input.action === 'delivery'
            ? () => {
                checkSource()
                input.check()
              }
            : checkSource
        const path = await createTree(
          current,
          input.branch,
          input.head,
          base,
          confirm,
          input.action === 'delivery' ? input.revalidate : undefined,
        )
        transition('verifying')
        const key = identity(path)
        snapshot = await scan()
        const created = snapshot.choices.find((t) => t.path === path)
        if (
          !key ||
          !created ||
          created.id !== idOf(path, key) ||
          created.branch !== input.branch ||
          created.head !== input.head ||
          identity(path) !== key
        )
          throw Error('Worktree created. Refresh to find the new checkout.')
        selected = created.id
        if (input.action === 'delivery') {
          confirm()
          input.created?.(selected)
        }
        if (prepared) {
          transition('staging')
          const verify = () => {
            checkSource()
            if (identity(path) !== key) throw Error(missing)
          }
          transfer = await stageTransfer(
            path,
            input.branch,
            input.head,
            prepared,
            () => {
              verify()
              if (input.action === 'delivery') input.check()
            },
            input.action === 'delivery' ? input.revalidate : undefined,
          )
          verify()
        }
      }
      paths = snapshot.paths
      return { selected, choices: snapshot.choices, ...(transfer && { transfer }) }
    })
  }
  type Repair = { action: 'create' } | { action: 'retry'; id: string }
  async function repair(
    intent: Repair,
    scope: string,
    branch: string,
    value: BranchTopic,
    guard: () => void,
  ): Promise<Checkout> {
    const topic = branchTopic.parse(value)
    if (destination.branch.parse(branch) !== branch) throw Error('Choose a valid Git branch name.')
    return serialized(async () => {
      let snapshot = await scan()
      const current = snapshot.choices.find((t) => t.id === scope)
      const source = snapshot.paths.get(scope)
      if (!current || !source) throw Error(missing)
      const checkSource = () => {
        if (identity(root) !== original || identity(source.path) !== source.key)
          throw Error(missing)
        guard()
      }
      checkSource()
      const dest = destinationPath(base, current.path, branch)
      let created: string | undefined
      if (intent.action === 'create') {
        transition('creating')
        created = await createTree(current, branch, topic.head, base, checkSource, async () => {
          await verifyTopic(source.path, topic)
          await checkRepairConfig(source.path)
        })
      }
      transition('verifying')
      try {
        const parent = await realpath(dirname(dest)).catch(() => null)
        if (!parent) throw Error(missing)
        const expected = join(parent, basename(dest))
        outsideSource(current.path, expected)
        const key = identity(expected)
        if (!key || expected === source.path) throw Error(missing)
        const id = checkoutId(expected, key)
        if (intent.action === 'retry') {
          // The service supplies the exact id from its durable creation receipt.
          if (intent.id !== id) throw Error(missing)
        } else {
          if (created !== expected || snapshot.paths.has(id)) throw Error(missing)
          snapshot = await scan()
        }
        const target = snapshot.choices.find((t) => t.id === id)
        if (
          !target ||
          target.path !== expected ||
          target.main ||
          target.root ||
          target.head !== topic.head ||
          target.branch !== branch ||
          target.locked
        )
          throw Error('The repair checkout is missing, locked or changed.')
        const common = await commonDirectory(current.path)
        if (!common || (await commonDirectory(expected)) !== common) throw Error(missing)
        await Promise.all([
          verifyTopic(current.path, topic),
          verifyRepairFiles(expected, branch, topic.head),
        ])
        checkSource()
        if (identity(expected) !== key) throw Error(missing)
        paths = snapshot.paths
        return target
      } catch (error) {
        if (created)
          throw Error(
            'Repair verification failed. A worktree may remain. Refresh checkouts before retrying.',
            { cause: error },
          )
        throw error
      }
    })
  }
  function createRepair(scope: string, branch: string, topic: BranchTopic, guard: () => void) {
    return repair({ action: 'create' }, scope, branch, topic, guard)
  }
  function verifyRepair(
    scope: string,
    id: string,
    branch: string,
    topic: BranchTopic,
    guard: () => void,
  ) {
    return repair({ action: 'retry', id }, scope, branch, topic, guard)
  }
  // The picker calls every launch directory "root". Bind browser tabs to the
  // actual checkout even when another runner subsequently owns this port.
  return {
    lookup,
    handle,
    deliver,
    inspectDelivery,
    checkout,
    preview,
    createRepair,
    verifyRepair,
    // Called synchronously on either side of publishing a reviewed .git directory.
    prepareRepository(id: string) {
      const entry = paths.get(id)
      if (
        phase !== 'ready' ||
        !entry ||
        entry.key.includes(':git:') ||
        identity(entry.path) !== entry.key
      )
        throw Error('Workspace changed. Check the project and try again.')
      return () => {
        const key = identity(entry.path)
        if (!key?.startsWith(entry.key + ':git:')) throw Error(missing)
        if (id === 'root') original = key
        else adopted.set(checkoutId(entry.path, key), id)
        paths.set(id, { path: entry.path, key })
        return key
      }
    },
    rootPin: digest(root + '\0' + original),
  }
}
