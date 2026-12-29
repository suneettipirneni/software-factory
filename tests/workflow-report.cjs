// Local-only index for a single live run. Files stay next to the report, so
// opening it requires no server, external fonts or access to Factory's database.
const { readFileSync, writeFileSync, readdirSync, lstatSync } = require('node:fs')
const { join, basename, dirname, resolve } = require('node:path')
const escape = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function compareHistory(dir, log) {
  const { comparison, summarizeRun } = require('./workflow-metrics.ts')
  const current = summarizeRun(log)
  const id = basename(dir)
  const generated = /^run-[a-zA-Z0-9]{6}$/
  if (!current || !generated.test(id)) return ''
  const history = []
  for (const entry of readdirSync(dirname(dir), { withFileTypes: true })) {
    if (!entry.isDirectory() || !generated.test(entry.name) || entry.name === id) continue
    const path = join(dirname(dir), entry.name, 'JOURNAL.md')
    try {
      const stat = lstatSync(path)
      if (!stat.isFile() || stat.size > 256000) continue
      const past = summarizeRun(readFileSync(path, 'utf8'))
      if (past) history.push({ id: entry.name, ...past })
    } catch (error) {
      console.warn('Skipping unavailable journal', entry.name, error.code)
    }
  }
  writeFileSync(join(dir, 'comparison.md'), comparison({ id, ...current }, history))
  return ' · <a href="comparison.md">Compare runs</a>'
}

function report(dir) {
  dir = resolve(dir)
  const log = readFileSync(join(dir, 'JOURNAL.md'), 'utf8')
  const comparisonLink = compareHistory(dir, log)
  const [heading, mode] = log
    .split('\n', 1)[0]
    .replace(/^# /, '')
    .split(/ [·•] /)
  const title = escape(heading === 'Factory developer workflow' ? 'Developer workflow' : heading)
  const label =
    mode === 'Fixture' || mode === 'Local fixture'
      ? 'LOCAL FIXTURE'
      : mode === 'Signed-in Codex'
        ? 'SIGNED-IN CODEX'
        : 'WORKFLOW RUN'
  const lines = log.split(/\r?\n/)
  // Errors can include multi-line browser output. Once a terminal failure is
  // recorded, keep the remainder as plain diagnostics, never as new events.
  const failure = lines.findIndex((line) => /^\d+(?:\.\d+)?s · failed ·/i.test(line))
  const timeline = failure < 0 ? lines : lines.slice(0, failure + 1)
  const steps = timeline.filter((line) => /^\d+(?:\.\d+)?s · /.test(line))
  const outcome =
    failure >= 0
      ? 'failed'
      : /^\d+(?:\.\d+)?s · Workflow complete\.$/.test(steps.at(-1) ?? '')
        ? 'completed'
        : 'interrupted'
  const complete = outcome === 'completed'
  const hasFile = (name) => lstatSync(join(dir, name), { throwIfNoEntry: false })?.isFile()
  if (!complete && steps.length && hasFile('failure.png') && !log.includes('](failure.png)')) {
    steps[steps.length - 1] += ' [Failure capture](failure.png)'
  }
  const frames = []
  const milestones = []
  const landmarks = {
    '06-review.png': 'Discussion',
    '12-held.png': 'Builder approval',
    '14-review.png': 'Review',
    '17-staged.png': 'Staging',
    '19-verified.png': 'Team verification',
    '20-open.png': 'Staged diff',
    '21-desktop-team.png': 'Desktop',
  }
  const rows = steps.map((step) => {
    const split = step.indexOf(' · ')
    const time = step.slice(0, split)
    const body = escape(step.slice(split + 3)).replace(
      /\[([^\]]+)\]\(([\w.-]+)\)/g,
      (match, title, path) => {
        if (!/^[\w-]+\.(png|jsonl|txt|patch)$/.test(path) || !hasFile(path)) return match
        if (!path.endsWith('.png')) return '<a href="' + path + '">' + title + '</a>'
        if (heading === 'Branch review' && Object.hasOwn(landmarks, path)) {
          milestones.push('<a href="#frame-' + frames.length + '">' + landmarks[path] + '</a>')
        }
        frames.push(
          '<figure id="frame-' +
            frames.length +
            '"><figcaption>' +
            time +
            ' &nbsp; ' +
            title +
            '</figcaption><a href="' +
            path +
            '"><img src="' +
            path +
            '" alt="' +
            title +
            '" loading="lazy"></a></figure>',
        )
        return '<a href="#frame-' + (frames.length - 1) + '">' + title + '</a>'
      },
    )
    return '<li><time>' + time + '</time><div>' + body + '</div></li>'
  })
  const diagnostic =
    failure < 0
      ? ''
      : escape(
          lines
            .slice(failure)
            .join('\n')
            .replace(/^\S+ · failed ·\s*/i, '')
            .trim()
            .slice(0, 1200),
        )
  const warning =
    outcome === 'failed'
      ? '<aside><strong>Failed at ' +
        steps.at(-1).split(' ')[0] +
        '</strong><pre>' +
        diagnostic +
        '</pre>' +
        (hasFile('failure.png') ? '<a href="failure.png">Failure capture</a>' : '') +
        (hasFile('failure.txt') ? ' <a href="failure.txt">Full error</a>' : '') +
        '</aside>'
      : outcome === 'interrupted'
        ? '<aside>No completion event recorded.</aside>'
        : ''
  const shortcuts =
    milestones.length > 1 ? '<div class="jumps">' + milestones.join('') + '</div>' : ''
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
  <title>Factory · ${title}</title><style>
  *{box-sizing:border-box}body{background:#101014;color:#dddde6;font:14px/1.45 system-ui;margin:0}main{display:grid;grid-template-columns:clamp(18rem,29vw,27rem) 1fr}
  nav{position:sticky;top:0;height:100dvh;overflow:auto;border-right:1px solid #32313c;background:#17161d;padding:18px}
  strong,time{font:12px ui-monospace,monospace;color:#a5a4b2}h1{font-size:21px;letter-spacing:-.6px;line-height:1.2;margin:7px 0}b{color:${complete ? '#89dcba' : '#ffbda0'}}
  a{color:#c5b9ff;text-underline-offset:3px;text-decoration-color:#645c83}ol{padding:0}li{display:grid;grid-template-columns:54px 1fr;padding:8px 0;border-top:1px solid #2b2b35;overflow-wrap:anywhere}
  figure{margin:0 0 25px;padding:14px}figure:target{background:#252333}figcaption{font-weight:550;margin-bottom:12px}img{width:100%;height:auto;display:block;border:1px solid #373640;border-radius:6px}
  aside{margin-top:16px;padding:12px;background:#302223;border-left:2px solid #ffbda0}aside strong{color:#ffcfaf}pre{font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}
  .jumps{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:14px;font-size:13px}a:focus-visible{outline:2px solid #cfbbff;outline-offset:2px}
  @media(max-width:760px){main{display:block}nav{position:static;height:auto}}
  </style></head><body><main><nav><strong>FACTORY / ${label}</strong><h1>${title}</h1>
  <b>${complete ? 'Completed' : 'Needs attention'}</b> · ${frames.length} ${frames.length === 1 ? 'capture' : 'captures'} · <a href="JOURNAL.md">Journal</a>${comparisonLink}
  ${warning}${shortcuts}<ol>${rows.join('')}</ol></nav><section aria-label="Screen captures">${frames.join('')}</section></main></body></html>`
  writeFileSync(join(dir, 'index.html'), html)
}
module.exports = report
if (require.main === module) report(process.argv[2])
