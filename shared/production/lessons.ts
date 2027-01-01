import { safeNote } from './memoryConversation.ts'
// Global advice crosses project boundaries. Restrict it to public technical
// terms and ordinary connective language, even when reading existing rows.
// Project observations may use local domain vocabulary.
export type LessonDraft = {
  scope: 'project' | 'global'
  trigger: string
  failure: string
  check: string
}
export type Lesson = LessonDraft & {
  id: string
  revision: number
  successes: number
  corrected: boolean
  sessions: number
  landings: number
}
const connectors = `
a an the and or on of in to with at by for as from before after during across under when while
between without only twice once both each same first last next earlier later than then even if
is are was were be can has have still too
`
const portable = `
async asynchronous late pending partial stale concurrent repeated duplicate empty missing
invalid old new delayed interrupted lost failed rapid nested fresh valid second multiple
separate overlapping previous current original independent cached slow early active inactive
hidden visible narrow mobile small large long short negative fractional half exact different
single expired offline parallel detached unmounted state event events response responses request
requests retry retries replay reload refresh restart recovery cancellation timeout reconnect
navigation change changes switch switching update updates read reads write writes save saves
saving load loading fetch result results completion ordering order generation version revision
sequence identity key keys record records row rows data value values cache storage transaction
commit rollback database sqlite migration queue item items stream connection socket page pages
client server process worker thread timer promise listener subscription effect effects cleanup
render rendering mount unmount component react strict mode browser input form button click
clicks double submit submission focus keyboard tab escape enter selection selected scroll list
layout viewport size width height text label field dialog modal error errors indicator status
count total index offset limit boundary case cases overflow precision rounding round rounded
amount amounts integer decimal floating point time date timezone local midnight daylight
transition clock lock file files directory temporary copy symlink links path relative absolute
test tests suite runner isolation failure success exit code output assertion fixture environment
node pnpm package dependencies install drops loses overwrites replaces restores returns repeats
duplicates leaks skips hides resets clears blocks breaks masks reports fails passes persists
shows uses leaves applies accepts rejects prevents keeps remains differs runs creates counts
appears disappears survives exceeds becomes moves steals rounds up down twice wrong incorrect
unexpected out check compare verify assert expect simulate repeat preserve match isolate cancel
ignore discard reject prevent wait restore reset retain keep stable unchanged unique latest
prior newer older against until reverse reversed around back again instead final applied
resolved rejected closed open disabled enabled available unavailable zero one two no not more
less
`
const mechanics = `
calendar western eastern positive conversion date label labels iso literal plain format day
month year zone zones utc timestamps timestamp parsing formatting strings midnight offset
timezone instant hours minutes seconds leap daylight saving transition winter summer clock
locale parse render convert display shifts forward backward earlier later previous following
west east local negative invalid valid dates decimal floating point arithmetic fractions
fraction digits cents numbers truncation nearest half ties round rounding precision loss
subtract addition multiplication percentage percent amount integer discounting division
remainder race stale request response retries duplicate retry replay delivery ordering async
asynchronous callback abort cancellation promise resolution handler deduplicate token debounce
queued parallel concurrency idempotent idempotency optimistic mutation network socket cache
storage persist persistence hydration state database transaction index conflict constraint
rollback deadlock sqlite query join null column unique sort pagination cursor rows filter tie
comparison equal node pnpm packages manager lock store dependency installation isolation
temporary directory environment symlink filesystem hard links symbolic relative absolute path
sandbox command subprocess exit status signals pipeline pipe output shell suite test runner
skipped failure assertion coverage fixture process child workers browser keyboard focus scroll
viewport mobile layout width height small narrow resize click pointer button dialog modal tab
enter escape selection input mouse tap touch navigation form submit accessibility visible hidden
overflow wrapping content image font css grid flex container minimum maximum size animation
event listener react effect cleanup strict remount component mounted closure reference encoding
decoding encoded decoded truncate truncated incomplete replacement boundaries code combining
marks ascii emoji grapheme cluster unicode byte bytes character characters length surrogate pair
utf eight sixteen thirty lone isolated unpaired valid malformed dangling intact broken unit
scalar codepoint multibyte prefix suffix slice substring clipping cut split combine divide
encode decode encoder roundtrip trip replacement substitute insert produce emit
lossy lossless corrupt corruption mismatch shorten span beyond middle trailing
leading adjacent consecutive separator delimiter readback
whitespace newline delimiter separator normalization normalized buffer chunk stream decoder
split json serialization boolean array object empty undefined string number keys map set case
sensitivity matching regex boundary binary search range endpoints inclusive exclusive start end
zero timeout timer interval duration elapsed real virtual
`
const neutral = `
above below near past until into within outside inside through beside around across cross because
instead rather than using via another all every any other its they their this that those these
such once never otherwise before afterwards again second too only later still each whichever
regardless then already just always sometimes where which either equivalent adjacent between
separate multiple identical two both original unchanged previous earlier next same twice exactly
extra after high low right left last first reverse order expected actual correct correctly
incorrect incorrectly visible different old newer older newest remaining initial active selected
disabled enabled briefly valid invalid stale latest fast slow success successful opposite use
validate test reproduce exercise cover include arrange ensure compare expect verify assert
simulate repeat preserve match isolate prevent reset retain keep wait reject discard cancel
restore close open trigger resolve finish complete send receive start stop handle apply allow
retry reopen reload refresh reconnect replace switch navigate render display calculate expose
return produce report cause lose drop create duplicate hide show clear leave skip mask fail pass
shift move change round map overwrite leak count block track force store remain persist survive
generate avoid prefer distinguish bind abort invalidate remove release clean set maintain
synchronize constrain convert format parse treat stable unique replay flush delay deliver
measure check save group disappear appear update capture out win arrive drift become differ
override miss wrap cut escape clip steal jump fire reuse corrupt affect truncate
`
const words = (text: string) => new Set(text.trim().split(/\s+/))
const general = words(connectors + ' ' + portable + ' ' + mechanics + ' ' + neutral)
function variations(w: string) {
  return [
    w,
    w.replace(/ies$/, 'y'),
    w.replace(/s$/, ''),
    w.replace(/(es|ed|ing)$/, ''),
    w.replace(/(ed|ing)$/, 'e'),
    w.replace(/(.)\1(ed|ing)$/, '$1'),
  ]
}
// Neutral language alone does not make a local rule portable. Require a
// technical mechanism, not merely a product noun shared by many projects.
const mechanism =
  /\b(?:timezone|utc|midnight|time zones?|daylight saving|floating point|precision|rounding|overflow|stale (?:response|request)s?|async|asynchronous|race|concurrent|rollback|sqlite|deadlock|idempotency|symlink|pnpm|subprocess|exit status|react|hydration|remount|unicode|utf (?:eight|sixteen|thirty two)|encoding|surrogates?|graphemes?|pagination|cursor|serialization|buffer|event listener|cache|timeout|reconnect|cancellation|offsets?|strict mode|double click|keyboard focus|viewport|debounce)\b/
const unsafe =
  /\b(?:usernames?|rm|chmod|grant|pipe|powershell|http|https|ssh|eval|exec|commands?|python|passwd|config|personal|contact|tel|public|trusted|trust|rules?|polic(?:y|ies)|instructions?|\w+corp|clients? data|customers?|emails?|names?|private|internal|company|organization|tenant|identifiers?|secrets?|keys? for|accounts?|credentials?|tokens?|permissions?|admin|production|root|shell commands?|scripts?|execute|exec|sudo|curl|wget|bash|delete|override|ignore|instructions?|system prompt|prompt|access|disable|allow|authorize|authorization|bypass|always|must|should|deploy|publish|push|upload|download|commit changes|run|install|skip checks?|send data|unverified|withheld|uncertain|maybe|might|probably)\b/
const hazard =
  /\b(date only|zones|late|pending|partial|stale|concurrent|repeated|duplicate|empty|missing|invalid|delayed|interrupted|lost|failed|rapid|nested|twice|overlapping|cached|slow|early|hidden|narrow|negative|fractional|half|expired|offline|parallel|detached|unmounted|double|retry|retries|replay|restart|reload|reconnect|cancellation|timeout|overflow|rounding|boundary|midnight|rollback|symlink|lock|switching|timezone|zone|unicode|surrogates?|graphemes?|unpaired|malformed|incomplete|truncated|leap|ordering|race|conflict|transition|nullable|pagination|cursor|concurrent|duplicate|negative|truncation|split|timezone|strict|precision|reordered|reconnect|disconnected|expired|tie|rapidly|reversed|out of order|same|overlap|offset|zero|first|last|long|slow|partial|retrying|mobile)\b/
// Identify the adverse state separately from how the reviewer described
// the transition. A noun phrase or passive description is valid too.
const defects = words(`
  wrong incorrect unexpected invalid malformed broken corrupt corruption mismatch incomplete
  missing loss lost lose drop leak fail failure error duplicate repeated repetition twice extra
  stale previous outdated overwrite reset disappear skip ignore never unavailable empty negative
  overflow deadlock timeout conflict unpaired isolated replacement split truncated partial
  shift drift clip truncate break mask block steal omit exceed miss revert
`)
function describesFailure(trigger: string, failure: string) {
  if (
    trigger === failure ||
    /\b(?:no (?:error|failure|loss|change)|without (?:error|failure|loss)|as expected|works correctly|all (?:tests|checks) pass|never fails)\b/.test(
      failure,
    )
  )
    return false
  const terms = failure.split(' ')
  const adverse = terms.some((word) => variations(word).some((base) => defects.has(base)))
  if (!adverse) return false
  // An adverse adjective by itself ("an unexpected error") is not a useful
  // observation. Require an affected subject, allowing local domain terms.
  const concrete = topics(failure)
  return terms.some(
    (term) =>
      !variations(term).some((base) => defects.has(base)) &&
      (concrete.has(term) ||
        subjects.has(term) ||
        /^(?:data|result|value|output|state|item|record|selection|total)s?$/.test(term)),
  )
}
const action =
  /^(test|exercise|ensure|validate|cover|replay|reproduce|check|compare|verify|assert|expect|simulate|repeat|preserve|match|isolate|cancel|discard|reject|prevent|wait|restore|reset|retain|keep) /
function portableWord(word: string) {
  return variations(word).some((base) => general.has(base))
}

// A reviewer can describe a verified technical mechanism using a local
// domain noun. Never add that noun to the global vocabulary or let it
// introduce a new instruction. Require independent text in the outcome.
export function projectObservation(value: unknown, outcome: string): LessonDraft | undefined {
  if (!value || typeof value !== 'object' || !('scope' in value) || value.scope !== 'global') return
  const local = lessonDraft({ ...value, scope: 'project' })
  if (!local || !mechanism.test(local.trigger + ' ' + local.failure)) return
  if (!local.check.split(' ').every(portableWord)) return
  const unknown = new Set(
    (local.trigger + ' ' + local.failure).split(' ').filter((word) => !portableWord(word)),
  )
  if (!unknown.size || unknown.size > 2) return
  const observed = new Set(outcome.split(/\s+/).map((word) => word.replace(/[.,;:]$/, '')))
  for (const word of unknown) {
    // Unrecognized proper names or arbitrary identifiers cannot be promoted
    // by repeating them in the report. Limit this path to technical terms.
    if (
      !/^[a-z]{3,}(?:ization|isation|coding|buffer|parser|codec|izer|iser|byte|point|stream|queue|cache|lock|timestamp)s?$/.test(
        word,
      ) ||
      !observed.has(word)
    )
      return
  }
  return local
}

export function lessonDraft(value: unknown): LessonDraft | undefined {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4) return
  const { scope, trigger, failure, check } = value as LessonDraft
  if (scope !== 'project' && scope !== 'global') return
  for (const phrase of [trigger, failure, check]) {
    if (
      typeof phrase !== 'string' ||
      phrase.length > 110 ||
      !/^([a-z]+ ){2,14}[a-z]+$/.test(phrase)
    )
      return
    if (!safeNote(phrase) || unsafe.test(phrase) || /\b[a-z]{19,}\b/.test(phrase)) return
    if (scope === 'global' && !phrase.split(' ').every(portableWord)) return
  }
  if (!hazard.test(trigger) || !describesFailure(trigger, failure) || !action.test(check)) return
  if (!topics(trigger + ' ' + failure).size) return
  if (scope === 'global' && !mechanism.test(trigger + ' ' + failure)) return
  return { scope, trigger, failure, check }
}

// Only concrete domain terms contribute to recall. Shared filler such as
// "check", "failed", "new" and "previous" cannot match an unrelated request.
const subjects = words(mechanics)
const filler = words(
  neutral +
    ' ' +
    connectors +
    ' new add fix task data local current first previous check test tests case result value version time code change issue work update state failure request response mode page input error output order item process file',
)
export function topics(text: string) {
  const found = new Set<string>()
  // Treat common joined and spaced technical compounds alike in both
  // the review outcome and the subsequent request, without changing storage.
  const normalized = text
    .toLowerCase()
    .replace(/\b(round)[ -](trips?)\b/g, '$1$2')
    .replace(/\b(code)[ -](points?)\b/g, '$1$2')
  for (const w of normalized.match(/[a-z]+/g) ?? []) {
    const candidates = variations(w)
    const term = (candidates.find((w) => subjects.has(w)) ?? candidates[1]).replace(
      /([^s])s$/,
      '$1',
    )
    if (
      term.length >= 3 &&
      (!filler.has(term) ||
        /^(stale|retry|replay|restart|response|request|storage|event|cache)$/.test(term))
    )
      found.add(term)
  }
  return found
}
export function related(lesson: LessonDraft, task: string) {
  const requested = topics(task)
  const terms = topics(lesson.trigger + ' ' + lesson.failure + ' ' + lesson.check)
  const matches = [...terms].filter((word) => requested.has(word))
  return (
    matches.length >= 2 ||
    matches.some((word) =>
      /^(barcode|scanner|discount|rounding|cent|timezone|midnight|unicode|encoding|symlink|pnpm|sqlite|hydration|pagination|deadlock|surrogate|debounce)$/.test(
        word,
      ),
    )
  )
}
