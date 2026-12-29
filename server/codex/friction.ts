import { sessionCode } from '../../shared/sessionCode.ts'
import { frictionInput, type NoticeOrigin, type Notice } from '../../shared/friction.ts'

type Result = { success: boolean; text: string }
export function noticeReporter(
  origin: NoticeOrigin,
  job: string,
  save: (notice: Notice) => number,
) {
  const filed = new Map<string, number>()
  return (args: unknown): Result => {
    const parsed = frictionInput.safeParse(args)
    if (!parsed.success)
      return {
        success: false,
        text: 'Include only summary, evidence, suggestion and priority. Shorten long fields.',
      }
    const key = parsed.data.summary.replace(/\s+/g, ' ').toLowerCase()
    const prior = filed.get(key)
    if (prior !== undefined)
      return { success: true, text: 'Already filed as friction #' + prior + '.' }
    if (filed.size >= 3)
      return {
        success: false,
        text: 'The limit of three distinct notices for this turn was reached.',
      }
    try {
      const id = save({ ...parsed.data, ...origin, job, created: Date.now() })
      filed.set(key, id)
      return {
        success: true,
        text: 'Filed friction #' + id + ' for ' + sessionCode(origin.source) + '. No work was launched.',
      }
    } catch {
      return { success: false, text: 'Could not save this notice to the local journal.' }
    }
  }
}
