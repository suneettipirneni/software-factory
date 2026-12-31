import type { LandingBatch } from '../../shared/production/lander.ts'
import { snapshotPack } from './landerGit.ts'

// Keep the runner self-contained in both the desktop bundle and the dev server.
// Only the operator's argv is executable. No command comes from the patch.
export function landingRunner(root: string, batch: LandingBatch) {
  const data = {
    required: batch.verify.split(' '),
    batchId: batch.id,
    commit: batch.commit,
    pack: snapshotPack(root, batch.commit),
  }
  return (
    `// Private source snapshot. Run on a trusted, isolated host with Node and Git.
// node check.mjs -- ${batch.verify}
// Optional dependency setup: node check.mjs --setup npm ci -- ${batch.verify}
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { required, batchId, commit, pack } = ${JSON.stringify(data)}
` +
    String.raw`
const args = process.argv.slice(2)
const separator = args.indexOf('--')
if (separator < 0 || separator === args.length - 1 ||
    (separator !== 0 && (args[0] !== '--setup' || separator < 2))) {
  throw Error('Use node check.mjs [--setup npm ci] -- ' + required.join(' '))
}
const setup = args.slice(1, separator)
const check = args.slice(separator + 1)
if (JSON.stringify(check) !== JSON.stringify(required)) {
  throw Error('Run the approved test command: ' + required.join(' '))
}
const cwd = mkdtempSync(join(tmpdir(), 'factory-check-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
delete env.NODE_TEST_CONTEXT
const options = {cwd, env, stdio:'pipe', encoding:'utf8', maxBuffer:32*1024*1024}
const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], options).trim()
try {
  git('init','-q','--template=','--object-format='+(commit.length === 40 ? 'sha1' : 'sha256'))
  execFileSync('git',['unpack-objects','-r'],{...options, input:Buffer.from(pack,'base64')})
  writeFileSync(join(cwd,'.git','shallow'),commit+'\n')
  git('checkout','-q','--detach',commit)
  // Package managers on Windows usually ship command scripts. Only use
  // cmd for those launchers, with literal arguments free of shell syntax.
  function launch(argv) {
    if (process.platform !== 'win32' || !['pnpm','npm','npx','yarn'].includes(argv[0])) return argv
    if (!argv.every(arg => /^[a-zA-Z0-9_.:/-]+$/.test(arg))) throw Error('Unsupported Windows argument.')
    return [process.env.ComSpec || 'cmd.exe', '/d','/s','/c',argv.join(' ')]
  }
  if (setup.length) {
    const [tool, ...flags] = launch(setup)
    execFileSync(tool,flags,options)
  }
  function verify() {
    if (git('rev-parse','HEAD') !== commit || git('status','--porcelain','--untracked-files=no'))
      throw Error('Check requires the exact unmodified landing commit.')
  }
  verify()
  const start = performance.now()
  const [tool, ...flags] = launch(check)
  const result = spawnSync(tool,flags,options)
  const durationMs = Math.ceil(performance.now() - start)
  if (result.error) throw result.error
  if (result.status === null) throw Error('Check interrupted.')
  verify()
  const output = (result.stdout + '\n' + result.stderr).trim().slice(-6000)
  console.log(JSON.stringify({batchId,commit,platform:process.platform,command:JSON.stringify(args),
    exitCode:result.status,durationMs,output}))
  process.exitCode = result.status
} finally {
  rmSync(cwd,{recursive:true,force:true})
}
`
  )
}
