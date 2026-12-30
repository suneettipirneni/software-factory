import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { and, eq, asc } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { artifacts, jobs } from './schema.ts'
import { snapshotFile } from '../untracked.ts'
import { artifactInput, artifactRequest } from '../../shared/artifacts.ts'

const limit = 16 * 1024 * 1024
const fields = {
  id: artifacts.id,
  job: artifacts.job,
  name: artifacts.name,
  caption: artifacts.caption,
  bytes: artifacts.bytes,
  created: artifacts.created,
}
export function artifactStore(db: NodeSQLiteDatabase, cwd: string) {
  function owner(job: string) {
    return db
      .select({ owner: jobs.owner, outcome: jobs.outcome })
      .from(jobs)
      .where(eq(jobs.id, job))
      .get()
  }
  const list = (job: string) =>
    db
      .select(fields)
      .from(artifacts)
      .where(eq(artifacts.job, job))
      .orderBy(asc(artifacts.created))
      .all()
  return {
    async attachArtifact(job: string, call: string, input: unknown, guard: () => void) {
      const { path, caption } = artifactInput.parse(input)
      if (!call || call.length > 256 || /[\x00-\x1f\x7f]/.test(path))
        throw Error('Invalid artifact.')
      function check() {
        guard()
        const row = owner(job)
        if (!row?.owner || row.owner.kind === 'side' || row.outcome !== 'running')
          throw Error('Turn ended.')
      }
      check()
      const { data } = await snapshotFile(cwd, path, limit)
      return db.transaction(
        (tx) => {
          check()
          const items = list(job)
          if (items.length >= 8 || items.reduce((n, r) => n + r.bytes, data.length) > 2 * limit)
            throw Error('Artifact limit reached.')
          return tx
            .insert(artifacts)
            .values({
              job,
              id: randomUUID(),
              call,
              name: basename(path),
              caption,
              data,
              bytes: data.length,
              created: Date.now(),
            })
            .returning(fields)
            .get()
        },
        { behavior: 'immediate' },
      )
    },
    readArtifacts(input: unknown) {
      const { job, repo, source, artifact } = artifactRequest.parse(input)
      const binding = owner(job)?.owner
      if (!binding || binding.kind === 'side' || binding.repo !== repo || binding.id !== source)
        throw Error('Artifact unavailable.')
      if (!artifact) return list(job)
      const row = db
        .select({ data: artifacts.data, ...fields })
        .from(artifacts)
        .where(and(eq(artifacts.job, job), eq(artifacts.id, artifact)))
        .get()
      if (!row) throw Error('Artifact unavailable.')
      const { data, ...meta } = row
      return { meta, base64: Buffer.from(data).toString('base64') }
    },
  }
}
