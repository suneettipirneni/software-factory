import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { sharedPatch } from '../../shared/production/candidates.ts'
import type { Ticket } from '../../shared/production/contracts.ts'
import {
  saveToolkit,
  forgetToolkit,
  toolkitDraft,
  type Toolkit,
  type ToolkitChange,
} from '../../shared/production/toolkits.ts'

// Only these public identifiers can cross projects automatically. Never
// capture a private module name, version, path, snippet or project title.
const families = {
  'Web interfaces': [
    'react',
    'react-dom',
    'vue',
    'svelte',
    'next',
    'vite',
    'tailwindcss',
    'lucide-react',
    '@radix-ui/react-dialog',
    '@tanstack/react-query',
    'react-hook-form',
  ],
  'Mobile apps': ['expo', 'react-native', 'expo-router', 'react-native-reanimated'],
  'Backend APIs': [
    'node:http',
    'express',
    'hono',
    'fastify',
    '@nestjs/core',
    'zod',
    'valibot',
    'ajv',
  ],
  'Database access': [
    'node:sqlite',
    'better-sqlite3',
    'pg',
    'postgres',
    'drizzle-orm',
    '@prisma/client',
    'kysely',
    '@supabase/supabase-js',
  ],
  Testing: [
    'node:test',
    'vitest',
    '@playwright/test',
    'playwright',
    '@testing-library/react',
    '@axe-core/playwright',
    'jest',
    'supertest',
  ],
}
const catalog = new Map(
  Object.entries(families).flatMap(([name, packages]) => packages.map((p) => [p, name] as const)),
)

export function prepareToolkits(db: DatabaseSync) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS toolkits(id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT COLLATE NOCASE NOT NULL, revision INTEGER NOT NULL, items TEXT NOT NULL, UNIQUE(owner,title)); CREATE TABLE IF NOT EXISTS toolkit_usage(receipt TEXT NOT NULL, project TEXT NOT NULL, package TEXT NOT NULL, PRIMARY KEY(receipt,package)); CREATE INDEX IF NOT EXISTS toolkit_counts ON toolkit_usage(package,receipt,project);',
  )
}

function observedPackages(ticket: Ticket) {
  const result = ticket.result
  if (!result) return []
  const selected = ticket.acceptance?.candidate
  const patch =
    result.verdict === 'winner'
      ? result.patch
      : sharedPatch(result) ||
        (selected !== undefined ? result.alternatives?.[selected] : undefined)
  if (!patch) return []
  const found = new Set<string>()
  let source = false
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) source = false
    if (line.startsWith('+++ b/'))
      source = /\.[cm]?[jt]sx?$/.test(line) && !/\/(?:node_modules|dist|vendor)\//.test(line)
    if (!source || !line.startsWith('+') || line.length > 2048) continue
    for (const match of line.matchAll(
      /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"]([^'"]+)['"]/g,
    )) {
      const name = match[1]
      if (catalog.has(name)) found.add(name)
    }
  }
  return found
}

export function recordToolkitUsage(
  db: DatabaseSync,
  project: string,
  receipt: string,
  ticket: Ticket,
) {
  const insert = db.prepare('INSERT OR IGNORE INTO toolkit_usage VALUES(?,?,?)')
  for (const name of observedPackages(ticket)) insert.run(receipt, project, name)
}

export function readToolkits(db: DatabaseSync, project: string): Toolkit[] {
  const result: Toolkit[] = []
  for (const row of db
    .prepare(
      "SELECT * FROM toolkits WHERE owner IN ('personal',?) ORDER BY owner='personal', rowid DESC",
    )
    .all(project)) {
    try {
      const kit = toolkitDraft.parse({
        id: row.id,
        name: row.title,
        scope: row.owner === 'personal' ? 'personal' : 'project',
        revision: row.revision,
        items: JSON.parse(String(row.items)),
      })
      result.push({ ...kit, id: kit.id!, revision: kit.revision! })
    } catch {
      /* Ignore malformed local entries without losing other kits. */
    }
  }
  // Aggregate in SQLite so reading memory does not materialize every prior merge.
  for (const [name, packages] of Object.entries(families)) {
    const predicate =
      ' FROM toolkit_usage WHERE package IN (' + packages.map(() => '?').join(',') + ')'
    const counts = db
      .prepare(
        'SELECT package,count(*) AS uses' +
          predicate +
          ' GROUP BY package ORDER BY uses DESC,package',
      )
      .all(...packages)
    if (!counts.length) continue
    const totals = db
      .prepare(
        'SELECT count(DISTINCT receipt) AS landings,count(DISTINCT project) AS projects' +
          predicate,
      )
      .get(...packages)!
    result.push({
      id: 'learned-' + name,
      revision: 1,
      scope: 'personal',
      name,
      learned: { landings: Number(totals.landings), projects: Number(totals.projects) },
      items: counts.map(({ package: identifier, uses }) => ({
        kind: 'package',
        name: String(identifier),
        value: 'Imported in ' + String(uses) + (uses === 1 ? ' merged change' : ' merged changes'),
      })),
    })
  }
  return result
}

export function writeToolkit(db: DatabaseSync, project: string, change: ToolkitChange) {
  const stale = 'This toolkit changed. Refresh Team memory before trying again.'
  if (change.type === 'forgetToolkit') {
    const { id, revision } = forgetToolkit.parse(change)
    const deleted = db
      .prepare("DELETE FROM toolkits WHERE id=? AND revision=? AND owner IN ('personal',?)")
      .run(id, revision, project)
    if (!deleted.changes) throw Error(stale)
    return
  }
  const { kit } = saveToolkit.parse(change)
  const owner = kit.scope === 'personal' ? 'personal' : project
  const content = JSON.stringify(kit.items)
  try {
    if (kit.id) {
      const updated = db
        .prepare(
          'UPDATE toolkits SET title=?,items=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?',
        )
        .run(kit.name, content, owner, kit.id, kit.revision!)
      if (!updated.changes) throw Error(stale)
    } else
      db.prepare('INSERT INTO toolkits VALUES(?,?,?,1,?)').run(
        randomUUID(),
        owner,
        kit.name,
        content,
      )
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed'))
      throw Error('Choose a different name or edit the existing toolkit.')
    throw error
  }
}
