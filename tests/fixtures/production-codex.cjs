#!/usr/bin/env node
// Simulate only the model and protocol. Each reported check runs in the
// workspace supplied by the real service, including both reviewer copies.
const { createInterface } = require('node:readline')
const { spawnSync } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
if (process.argv.includes('--version')) {
  console.log('codex-cli production fixture')
  process.exit()
}
const emit = (message) => console.log(JSON.stringify(message))
function item(data) {
  emit({ method: 'item/completed', params: { item: { ...data, id: crypto.randomUUID() } } })
}
function suite(directory) {
  const result = spawnSync(process.execPath, ['--test'], {
    cwd: directory || '.',
    encoding: 'utf8',
  })
  item({
    type: 'commandExecution',
    command: (directory ? 'cd ' + directory + ' && ' : '') + 'node --test',
    exitCode: result.status,
    status: result.status ? 'failed' : 'completed',
    aggregatedOutput: result.stdout,
  })
}
let sandbox, tools
createInterface({ input: process.stdin }).on('line', (line) => {
  const { method, id, params } = JSON.parse(line)
  if (id === 831 && !method) {
    const payload = JSON.parse(line).result.contentItems
    if (
      payload[0].text !== 'Page content' ||
      !payload[1]?.text.includes('Recheck the draft after Escape.')
    )
      process.exit(1)
    item({ type: 'agentMessage', text: 'Received separate chat context.' })
    emit({ method: 'turn/completed', params: { turn: { id: 'turn', status: 'completed' } } })
    return
  }
  if (method === 'initialize') emit({ id, result: {} })
  if (method === 'model/list')
    emit({ id, result: { data: ['one', 'two', 'three', 'four'].map((model) => ({ model })) } })
  if (method === 'thread/start') {
    sandbox = params.sandbox
    tools = new Set(params.dynamicTools?.map((t) => t.name))
    emit({
      id,
      result: {
        model: params.model,
        approvalPolicy: 'never',
        sandbox:
          sandbox === 'workspace-write'
            ? {
                type: 'workspaceWrite',
                networkAccess: params.config['sandbox_workspace_write.network_access'],
                writableRoots: params.config['sandbox_workspace_write.writable_roots'],
                excludeTmpdirEnvVar: true,
                excludeSlashTmp: true,
              }
            : { type: 'readOnly', networkAccess: false },
        thread: { id: crypto.randomUUID(), ephemeral: params.ephemeral },
      },
    })
  }
  if (method !== 'turn/start') return
  const prompt = params.input[0].text
  if (prompt.includes('Channel boundary fixture')) {
    const manager = prompt.startsWith('Assess the proposed work as the read-only QA manager')
    const builder = prompt.startsWith('Build a code change')
    if (tools.has('factory_channels') !== (manager || builder)) process.exit(1)
    if (!builder && tools.has('factory_issue_chat') !== manager) process.exit(1)
  }
  if (prompt === 'Check live QA delivery') {
    const threadId = params.threadId
    emit({ method: 'turn/started', params: { threadId, turn: { id: 'turn' } } })
    emit({
      method: 'item/tool/call',
      id: 831,
      params: {
        threadId,
        turnId: 'turn',
        callId: 'inspect',
        tool: 'factory_browser',
        arguments: { action: 'read' },
      },
    })
    return
  }
  if (prompt.includes('Duplicate start response fixture')) {
    emit({ id, result: { turn: { id: 'turn' } } })
    emit({ id, error: { message: 'Authentication required' } })
  }
  emit({ method: 'turn/started', params: { turn: { id: 'turn' } } })
  if (prompt.includes('Duplicate start response fixture'))
    emit({ id, error: { message: 'Usage limit reached' } })
  if (sandbox === 'workspace-write' && prompt.endsWith('Hold fixture writer')) return
  let text
  if (prompt.startsWith('Assess the proposed work') && sandbox === 'read-only') {
    const incomplete =
      prompt.includes('Incomplete negative QA') && !prompt.includes('Review follow-up.')
    const offered = []
    for (const dir of ['A', 'B']) {
      const command = 'git -C ' + dir + ' diff --cached'
      if (!prompt.includes(command)) continue
      offered.push(dir === 'A' ? 0 : 1)
      const result = spawnSync('git', ['-C', dir, 'diff', '--cached'], { encoding: 'utf8' })
      if (!prompt.includes('Missing QA inspection') && !(incomplete && dir === 'A'))
        item({
          type: 'commandExecution',
          command,
          status: 'completed',
          exitCode: result.status,
          aggregatedOutput: result.stdout,
        })
    }
    const ready =
      !incomplete &&
      !prompt.includes('Reject QA fixture') &&
      !(
        prompt.includes('independent adversarial product reviewer') &&
        prompt.includes('Adversary found defect')
      )
    text = JSON.stringify({
      candidate: prompt.includes('Invalid QA selection') ? 0 : offered.at(-1),
      ready,
      pending: false,
      summary: ready
        ? 'The answer now uses the correct literal value.'
        : 'The requested answer is missing.',
      caveat: 'The browser experience was not tested.',
    })
    if (prompt.includes('Related cases fixture')) {
      const checked =
        prompt.includes('Cancel loses the edited amount.') &&
        prompt.includes('Retry creates a duplicate invoice.')
      text = JSON.stringify({
        candidate: offered.at(-1),
        ready: checked,
        summary: checked
          ? 'The edits and invoices are preserved.'
          : 'Saving loses the edited title.',
        ...(!checked
          ? {
              cases: [
                'Cancel loses the edited amount.',
                'Retry creates a duplicate invoice.',
                'Cancel loses the edited amount.',
              ],
            }
          : {}),
      })
    }
    if (
      prompt.includes('Unfinished QA fixture') &&
      (!prompt.includes('Continue verification for candidate') ||
        prompt.includes('Stuck QA fixture'))
    ) {
      text = JSON.stringify({
        candidate: offered.at(-1),
        ready: false,
        ...((prompt.includes('Ambiguous visual fixture') ||
          prompt.includes('Ambiguous handoff fixture')) &&
        !prompt.includes('Clarify the prior rejection')
          ? {}
          : { pending: true }),
        summary:
          'The compact goal editor saves and reopens a phone-width draft with Automatic review intact, and discard confirmation offers a safe return. Desktop and cross-desk recovery journeys still need verification before sign-off.',
      })
    }
    if (
      prompt.includes('Retract rejection fixture') &&
      prompt.includes('Clarify the prior rejection')
    )
      text = JSON.stringify({
        candidate: offered.at(-1),
        ready: true,
        pending: false,
        summary: 'The change is ready.',
      })
    if (prompt.includes('Sequential checks fixture')) {
      const first = 'I checked mobile editing. Next I’ll check desktop keyboard focus.'
      const next = 'Desktop focus is correct. I still need to check recovery on another desk.'
      if (!prompt.includes('Continue verification for candidate') || !prompt.includes(next)) {
        text = JSON.stringify({
          candidate: offered.at(-1),
          ready: false,
          pending: true,
          summary: prompt.includes('Continue verification for candidate') ? next : first,
        })
      } else if (!prompt.includes(JSON.stringify({ observations: [first, next] }))) process.exit(2)
    }
    if (prompt.includes('Confirm defect fixture')) {
      const clarify = prompt.includes('Clarify the prior rejection')
      text = JSON.stringify({
        candidate: offered.at(-1),
        ready: false,
        blocked: false,
        caveat: null,
        ...(clarify ? { pending: false } : {}),
        summary: 'Discard stays active during a refresh.',
      })
    }
    if (prompt.includes('Blocked QA fixture'))
      text = JSON.stringify({
        candidate: offered.at(-1),
        ready: false,
        blocked: true,
        summary: 'The required input file is unavailable.',
      })
    if (prompt.includes('Malformed QA fixture')) text = 'Looks good'
    if (prompt.includes('Recover QA format'))
      text = prompt.includes('Review follow-up.')
        ? '\x60\x60\x60json\n' + text + '\n\x60\x60\x60'
        : 'Looks good'
  } else if (
    prompt.includes('Latest message from the operator:') &&
    prompt.includes('Want me to') &&
    sandbox === 'read-only'
  ) {
    text =
      prompt.endsWith('Let’s build that as a goal.') &&
      prompt.includes('Keep the answer an integer') &&
      prompt.includes('Use 42 instead of zero')
        ? 'Keep the answer an integer and return 42 instead of zero. Test it with the existing suite.\n\nWant me to fix the default answer and test it?'
        : prompt.endsWith('Nothing else.')
          ? 'Understood.'
          : 'The answer defaults to zero.\n\nWant me to fix the default answer and test it?'
  } else if (prompt.startsWith('Triage') && sandbox === 'workspace-write') {
    if (!process.env.TMPDIR?.includes('factory-scratch-')) throw Error('Missing private scratch')
    writeFileSync(require('node:path').join(process.env.TMPDIR, 'baseline'), 'test output')
    if (prompt.includes('FACTORY_MS')) suite()
    if (prompt.includes('Live loop fixture'))
      item({
        type: 'agentMessage',
        text: 'TEAM: The existing answer is zero. The expected value is 42.',
      })
    const source = readFileSync('answer.cjs', 'utf8')
    item({
      type: 'commandExecution',
      command: 'cat answer.cjs',
      status: 'completed',
      exitCode: 0,
      aggregatedOutput: source,
    })
    if (prompt.includes('Hang fixture') && !prompt.includes('Resume fixture')) return
    if (prompt.includes('Options fixture') && !prompt.includes('Use integers')) {
      text = 'QUESTION: What should the result use?\n- Use integers\n- Use fractions'
    } else if (prompt.includes('Ask fixture') && !prompt.includes('Use whole numbers.'))
      text = 'QUESTION: Should results be rounded?'
    else if (prompt.includes('Weak fixture')) text = 'WEAK: This case is already covered.'
    else
      text = [
        '## Intent',
        'Return the correct answer.',
        '## Baseline',
        'Observed: ' + source,
        '## Work split',
        '- Builder corrects the exported number.',
        '- Reviewers check both results.',
        '## Proof',
        'node --test',
        'The answer must be 42.',
        '## Risk',
        'Do not bypass the assertion.',
      ].join('\n')
    if (prompt.includes('Lead blocker fixture')) text = 'BLOCKED: Missing required test data.'
    if (prompt.includes('Lead progress fixture') || prompt.includes('Lead stall fixture')) {
      if (
        prompt.includes('Lead stall fixture') ||
        !prompt.includes('Your last plan was incomplete.')
      )
        text = text.replace('node --test', 'run a suite')
      else if (prompt.includes('Missing: exact verification command'))
        text = text.replace('Observed: ' + source, 'Observed: unverified output')
    }
  } else if (prompt.startsWith('Build') && sandbox === 'workspace-write') {
    const direct = prompt.includes('Use numeric literals.') || params.model === 'two'
    writeFileSync('answer.cjs', direct ? 'module.exports = 42\n' : 'module.exports = 6 * 7\n')
    if (
      prompt.includes('Live loop fixture') &&
      params.model === 'one' &&
      prompt.includes('Implement a runnable prototype.')
    ) {
      if (prompt.includes('Evidence recovery.')) {
        item({
          type: 'agentMessage',
          text: 'TEAM: The test caught the wrong default. I’m checking whether it affects saved answers too.',
        })
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5500)
        suite()
      } else
        item({
          type: 'agentMessage',
          text: 'TEAM: The implementation now returns the correct value.',
        })
    } else suite()
    text = 'The answer is now 42.'
  } else if (prompt.startsWith('Act as the engineering manager.') && sandbox === 'read-only') {
    text = JSON.stringify({
      action: 'delegate',
      reason: 'Keep the comparison and include a clear ballot.',
    })
  } else if (prompt.startsWith('Review') && sandbox === 'workspace-write') {
    if (prompt.includes('Use numeric literals.') || prompt.includes('The answer is now 42.'))
      process.exit(1)
    suite('A')
    const single = prompt.startsWith('Review the corrected anonymous patch')
    if (single && require('node:fs').existsSync('B')) throw Error('Unexpected peer copy')
    if (!single) suite('B')
    const direct = readFileSync('A/answer.cjs', 'utf8').includes('42')
    text = JSON.stringify({
      decision: 'pass',
      vote: single || prompt.includes('Split QA fixture') ? 'A' : direct ? 'A' : 'B',
      reason: 'Use the literal value.',
    })
    if (prompt.includes('Runner limit fixture')) {
      emit({
        method: 'error',
        params: {
          willRetry: false,
          error: { codexErrorInfo: 'usageLimitExceeded', message: 'synthetic-private-diagnostic' },
        },
      })
      return
    }
    if (prompt.includes('Stalled ballot fixture')) {
      item({ type: 'agentMessage', text: 'TEAM: The default now returns the expected answer.' })
      text = 'Stalled ballot fixture. No decision.'
    }
  } else process.exit(1)
  item({ type: 'agentMessage', text })
  emit({ method: 'turn/completed', params: { turn: { status: 'completed' } } })
})
