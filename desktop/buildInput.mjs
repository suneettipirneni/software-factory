import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

if (process.platform === 'darwin') {
  execFileSync(
    '/usr/bin/clang',
    [
      '-bundle',
      '-fobjc-arc',
      '-undefined',
      'dynamic_lookup',
      '-framework',
      'AppKit',
      '-framework',
      'ApplicationServices',
      '-I',
      resolve(process.execPath, '../../include/node'),
      'desktop/input.m',
      '-o',
      process.argv[2] ?? 'desktop/input.node',
    ],
    { stdio: 'inherit' },
  )
}
