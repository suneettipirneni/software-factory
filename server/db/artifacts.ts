import { z } from 'zod'
import { randomUUID, createHash } from 'node:crypto'
import { basename } from 'node:path'
import { and, eq, asc, like } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { artifacts, jobs, goals, workspace } from './schema.ts'
import { snapshotFile } from '../untracked.ts'
import { artifactInput, artifactRequest } from '../../shared/artifacts.ts'

const clipRequest = artifactRequest
  .omit({ artifact: true })
  .extend({ goal: z.string().min(1), base64: z.string().min(1).max(22369624).optional() })
const operatorPrefix = 'operator-webm:'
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
  const operatorClips = (job: string) =>
    db
      .select(fields)
      .from(artifacts)
      .where(and(eq(artifacts.job, job), like(artifacts.call, operatorPrefix + '%')))
      .orderBy(asc(artifacts.created), asc(artifacts.id))
      .all()
  return {
    operatorClips,
    reviewClips(project: string, input: unknown) {
      const { goal, job, source, repo, base64 } = clipRequest.parse(input)
      return db.transaction(
        (tx) => {
          const row = owner(job)
          const binding = row?.owner
          const saved = tx.select().from(goals).where(eq(goals.id, goal)).get()?.body
          const last = saved?.steps.at(-1)
          if (
            project !== repo ||
            row?.outcome !== 'completed' ||
            binding?.kind !== 'goal' ||
            binding.supersededBy ||
            binding.goal !== goal ||
            binding.repo !== repo ||
            binding.id !== source ||
            !saved?.visualReview ||
            saved.status !== 'review' ||
            saved.repo !== repo ||
            last?.job !== job ||
            last.id !== source ||
            last.cycle !== saved.cycle ||
            last.outcome !== 'completed' ||
            last.role !== 'Reviewer'
          )
            throw Error('Visual review changed. Refresh the delivery.')
          const clips = operatorClips(job)
          if (!base64) return clips
          const data = Buffer.from(base64, 'base64')
          if (
            data.length > limit ||
            data.toString('base64') !== base64 ||
            data.length < 16 ||
            data.readUInt32BE() !== 0x1a45dfa3 ||
            !data.subarray(0, 256).includes('webm')
          )
            throw Error('Choose a WebM recording up to 16 MiB.')
          const call = operatorPrefix + createHash('sha256').update(data).digest('hex')
          if (
            tx
              .select({ id: artifacts.id })
              .from(artifacts)
              .where(and(eq(artifacts.job, job), eq(artifacts.call, call)))
              .get()
          )
            return clips
          const tasks = tx.select().from(workspace).where(eq(workspace.name, 'tasks')).get()
            ?.body as import('../../shared/contracts.ts').LocalState['tasks'] | undefined
          if (tasks?.some((t) => t.job === job && t.decision))
            throw Error('Reopen this review before attaching a clip.')
          if (clips.length >= 8 || clips.reduce((sum, f) => sum + f.bytes, data.length) > 2 * limit)
            throw Error('Review recording limit reached.')
          tx.insert(artifacts)
            .values({
              job,
              id: randomUUID(),
              call,
              name: 'Operator clip ' + (clips.length + 1) + '.webm',
              caption: 'Supplied by the operator for visual review',
              data,
              bytes: data.length,
              created: Date.now(),
            })
            .run()
          return operatorClips(job)
        },
        { behavior: base64 ? 'immediate' : 'deferred' },
      )
    },
    async attachArtifact(job: string, call: string, input: unknown, guard: () => void) {
      const { path, caption } = artifactInput.parse(input)
      if (
        !call ||
        call.toLowerCase().startsWith(operatorPrefix) ||
        call.length > 256 ||
        /[\x00-\x1f\x7f]/.test(path)
      )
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
