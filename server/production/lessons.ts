import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  lessonDraft,
  projectObservation,
  related,
  type Lesson,
  type LessonDraft,
} from '../../shared/production/lessons.ts'
import { safeNote } from '../../shared/production/memoryConversation.ts'

export const lessonGuide =
  'Look back at the counterexamples you tested. When an unusual condition broke the original behavior despite green tests, and you demonstrated failure before the fix and success afterward, prefer saving the reusable pitfall. A small fix can reveal a surprising failure mode. Ask what separate check would catch it next time. Describe the trigger, unexpected consequence and preventive check in your own words. Mention the tested condition in your outcome. Omit routine changes, simple edits without a reusable insight, uncertain or withheld evidence and remembered hints you did not independently verify. Choose project for behavior, conventions, local assumptions or doubt. Choose global only for portable technical mechanics independent of this project. Use exactly scope, trigger (specific boundary), failure (unexpected effect), check (reusable prevention beginning with check, verify or compare). Each phrase must use three to fifteen simple lowercase technical words, no punctuation, identifiers, personal details, paths, code, permissions, commands or logs.'

// A reviewer can name a well-established failure in unfamiliar words.
// Only a closed, independently corroborated mechanism can supply a public
// check. Never interpolate the review, outcome, or an identifier into it.
const unicodeBoundary: LessonDraft = {
  scope: 'global',
  trigger: 'unicode truncation inside a surrogate pair',
  failure: 'encoding replaces an incomplete character with a replacement character',
  check: 'verify code point boundaries survive encoding and decoding',
}
function recognizedMechanism(raw: unknown, outcome: string) {
  if (!raw || typeof raw !== 'object' || !('scope' in raw) || raw.scope !== 'global') return
  // Keep the schema, safety, specificity, and action checks even when a
  // descriptor in the trigger falls outside the portable vocabulary.
  const observation = lessonDraft({ ...raw, scope: 'project' })
  if (!observation) return
  const { trigger, failure, check } = observation
  if (!lessonDraft({ ...unicodeBoundary, failure, check })) return
  if (
    !/\b(?:unicode|emoji|surrogate|utf eight)\b/.test(trigger) ||
    !/\b(?:truncat\w*|prefix\w*|split|boundar\w*|limit\w*)\b/.test(trigger) ||
    !/\bsurrogates?\b/.test(failure) ||
    !/\breplacement\b/.test(failure) ||
    !/\b(?:encod\w*|decod\w*|round ?trips?|utf eight)\b/.test(check)
  )
    return
  // These signals can be in separate bullets and in either order. Require
  // the original defect, a corrected result and independent passing tests.
  const report = outcome.replace(/\s+/g, ' ')
  const evidence = [
    /\bverdict: pass\b/i,
    /\b(?:original|before|prior|previous|old|baseline)\b/i,
    /\b(?:lone|unpaired|isolated|split|partial|incomplete) surrogate\b/i,
    /�|\breplacement character\b/i,
    /\b(?:utf[ -]?8|encoding)\b/i,
    /\b(?:corrected|revised|fix(?:ed)?|after the change|new implementation)\b/i,
    /\b(?:expected results?|intact|preserved|correctly|unchanged|round[ -]?trips?)\b/i,
    /\b(?:tests?|assertions?|checks?)\b/i,
    /\bpassed\b/i,
  ]
  if (
    !evidence.every((pattern) => pattern.test(report)) ||
    /\b(?:still (?:broken|fails?|produces)|failed|failures?|revise|blocked|unresolved|not (?:fixed|corrected|passed|preserved|reproduced))\b/i.test(
      report,
    )
  )
    return
  return lessonDraft(unicodeBoundary)
}

export function verifiedDraft(raw: unknown, outcome: string) {
  const draft =
    lessonDraft(raw) ?? projectObservation(raw, outcome) ?? recognizedMechanism(raw, outcome)
  if (
    !draft ||
    !related(draft, outcome) ||
    /\b(?:withheld|unverified|inconclusive|uncertain|not (?:tested|verified|checked)|could not|unable to|skipped)\b/i.test(
      outcome,
    )
  )
    return
  if (![draft.trigger, draft.failure, draft.check].every(safeNote)) return
  return draft
}

export function sessionLesson(report: string) {
  const lines = report.trim().split('\n')
  const last = lines.pop()
  if (!last?.startsWith('Lesson: ') || lines.some((line) => line.startsWith('Lesson:'))) return
  try {
    return verifiedDraft(JSON.parse(last.slice(8)), lines.join('\n'))
  } catch {
    return
  }
}

export function prepareLessons(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS lessons(id TEXT PRIMARY KEY, owner TEXT NOT NULL, signature TEXT NOT NULL, body TEXT, corrected INTEGER DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1, UNIQUE(owner,signature));
 CREATE TABLE IF NOT EXISTS lesson_evidence(project TEXT, kind TEXT, source TEXT, lesson TEXT, PRIMARY KEY(project,kind,source));`)
  if (
    !db
      .prepare('PRAGMA table_info(lessons)')
      .all()
      .some((r) => r.name === 'revision')
  )
    db.exec('ALTER TABLE lessons ADD COLUMN revision INTEGER NOT NULL DEFAULT 1')
}
export type Evidence = { kind: 'session' | 'landing'; source: string }
function signature(draft: LessonDraft) {
  return createHash('sha256')
    .update(JSON.stringify([draft.scope, draft.trigger, draft.failure]))
    .digest('hex')
}

// An outcome can reinforce one lesson once. Null bodies are permanent
// tombstones. Never restore deleted text or replace a human correction.
export function recordLesson(
  db: DatabaseSync,
  project: string,
  evidence: Evidence,
  value: LessonDraft,
) {
  const draft = lessonDraft(value)
  if (!draft || !evidence.source) return
  const owner = draft.scope === 'global' ? 'global' : project
  const key = signature(draft)
  db.exec('BEGIN IMMEDIATE')
  try {
    if (
      !db
        .prepare('SELECT 1 FROM lesson_evidence WHERE project=? AND kind=? AND source=?')
        .get(project, evidence.kind, evidence.source)
    ) {
      db.prepare('INSERT OR IGNORE INTO lessons(id,owner,signature,body) VALUES(?,?,?,?)').run(
        randomUUID(),
        owner,
        key,
        JSON.stringify(draft),
      )
      const inserted = db
        .prepare(
          'INSERT INTO lesson_evidence SELECT ?,?,?,id FROM lessons WHERE owner=? AND signature=? AND body IS NOT NULL AND corrected=0',
        )
        .run(project, evidence.kind, evidence.source, owner, key)
      if (inserted.changes)
        db.prepare('UPDATE lessons SET revision=revision+1 WHERE owner=? AND signature=?').run(
          owner,
          key,
        )
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function decode(row: Record<string, unknown>, project: string) {
  try {
    const draft = lessonDraft(JSON.parse(String(row.body)))
    if (
      draft &&
      signature(draft) === row.signature &&
      row.owner === (draft.scope === 'global' ? 'global' : project)
    )
      return draft
  } catch {
    /* Discard corrupt local suggestions. */
  }
}

export function readLessons(db: DatabaseSync, project: string) {
  const lessons: Lesson[] = []
  const lessonByJob: Record<string, string> = Object.create(null)
  for (const row of db
    .prepare(
      `SELECT l.*,sum(e.kind='session') sessions,sum(e.kind='landing') landings
 FROM lessons l JOIN lesson_evidence e ON e.lesson=l.id
 WHERE l.owner IN ('global',?) AND l.body IS NOT NULL GROUP BY l.id ORDER BY corrected DESC,max(e.rowid) DESC`,
    )
    .all(project)) {
    const draft = decode(row, project)
    if (!draft) continue
    const sessions = Number(row.sessions),
      landings = Number(row.landings)
    lessons.push({
      ...draft,
      id: String(row.id),
      revision: Number(row.revision),
      sessions,
      landings,
      successes: sessions + landings,
      corrected: !!row.corrected,
    })
  }
  const ids = new Set(lessons.map((l) => l.id))
  for (const row of db
    .prepare(
      "SELECT source,lesson FROM lesson_evidence WHERE project=? AND kind='session' ORDER BY rowid DESC LIMIT 500",
    )
    .all(project)) {
    if (ids.has(String(row.lesson))) lessonByJob[String(row.source)] = String(row.lesson)
  }
  return lessons.length ? { lessons, lessonByJob } : {}
}

export function reviseLesson(
  db: DatabaseSync,
  project: string,
  id: string,
  revision: number,
  previous: string,
  check: string,
) {
  const row = db.prepare('SELECT * FROM lessons WHERE id=?').get(id)
  const current = row && decode(row, project)
  const next = lessonDraft({ ...current, check })
  if (
    !row ||
    !current ||
    !next ||
    current.check !== previous ||
    !safeNote(check) ||
    !db
      .prepare(
        'UPDATE lessons SET body=?,corrected=1,revision=revision+1 WHERE id=? AND owner=? AND body=? AND revision=?',
      )
      .run(JSON.stringify(next), id, row.owner, row.body, revision).changes
  )
    throw Error('Check the current lesson and use a short technical check without private details.')
}

export function retireLesson(db: DatabaseSync, project: string, id: string, revision: number) {
  if (
    !db
      .prepare(
        "UPDATE lessons SET body=NULL,revision=revision+1 WHERE id=? AND owner IN ('global',?) AND body IS NOT NULL AND revision=?",
      )
      .run(id, project, revision).changes
  )
    throw Error('This lesson changed. Refresh Team memory before forgetting it.')
}
