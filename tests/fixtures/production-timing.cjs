// Copied into a temporary project beside answer.cjs. Include Node startup
// and a fresh module load on every sample, even if the answer is incorrect.
const { execFileSync } = require('node:child_process')
require('node:test')('cold start', () => {
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    execFileSync(process.execPath, ['-e', 'require("./answer.cjs")'], { cwd: __dirname })
    console.log('FACTORY_MS cold-start ' + (performance.now() - start).toFixed(3))
  }
})
