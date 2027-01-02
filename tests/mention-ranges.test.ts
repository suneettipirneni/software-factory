import test from 'node:test'
import assert from 'node:assert/strict'
import { mentionRanges, teammateMentions } from '../shared/teammateMentions.ts'

test('chat chips preserve spelling and repetitions but route once per teammate', () => {
  const roster = [
    { id: '1', name: 'Ben' },
    { id: '2', name: 'Ben Lee' },
  ]
  const text = '👀 @BEN, ask @Ben Lee: @ben? dev@Ben.test @Ben/pkg @Benny'
  assert.deepEqual(
    mentionRanges(text, roster).map((r) => text.slice(r.start, r.end)),
    ['@BEN', '@Ben Lee', '@ben'],
  )
  assert.deepEqual(teammateMentions(text, roster), roster)
  assert.deepEqual(mentionRanges('@Ben', [...roster, { id: '3', name: 'BEN' }]), [])
})
