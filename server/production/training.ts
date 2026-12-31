import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  catalogSkill,
  trainingChange,
  type TrainingChange,
  type Skill,
} from '../../shared/production/training.ts'

export function prepareSkills(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS agent_skills(id TEXT PRIMARY KEY, owner TEXT NOT NULL, agent TEXT NOT NULL, name TEXT COLLATE NOCASE NOT NULL, guide TEXT NOT NULL, source TEXT NOT NULL, UNIQUE(owner,agent,name))',
  )
}
export function readSkills(db: DatabaseSync, project: string) {
  return db
    .prepare(
      "SELECT id,agent,name,guide,source,CASE WHEN owner='global' THEN 'global' ELSE 'project' END AS scope FROM agent_skills WHERE owner IN ('global',?) ORDER BY name",
    )
    .all(project) as Skill[]
}
export function writeSkills(
  db: DatabaseSync,
  project: string,
  input: TrainingChange,
  source: 'agent' | 'user',
) {
  const change = trainingChange.parse(input)
  const { agent, lessons, remove } = change
  const owner = change.scope === 'global' ? 'global' : project
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const lesson of lessons) {
      const { name, guide, previous } = lesson
      if (source === 'agent' && (remove || previous || catalogSkill(name)?.[1] !== guide))
        throw Error('Agents can only install catalog entries for themselves.')
      const current = db
        .prepare('SELECT id FROM agent_skills WHERE owner=? AND agent=? AND name=?')
        .get(owner, agent, name)
      if (current?.id !== previous || (remove && !current))
        throw Error('Skills changed. Refresh this project before trying again.')
      if (current) db.prepare('DELETE FROM agent_skills WHERE id=?').run(current.id)
      if (!remove)
        db.prepare('INSERT INTO agent_skills VALUES(?,?,?,?,?,?)').run(
          randomUUID(),
          owner,
          agent,
          name,
          guide,
          source,
        )
    }
    if (
      Number(
        db
          .prepare('SELECT count(*) AS n FROM agent_skills WHERE owner=? AND agent=?')
          .get(owner, agent)?.n,
      ) > 12
    )
      throw Error('Remove an unused skill before adding another in this scope.')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
