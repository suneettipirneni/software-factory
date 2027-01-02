import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presets, teamPolicy, usageModels } from '../shared/teamUsage.ts'
import { openLibrary } from '../src/workspace/agentProfiles.ts'
import { stateChange } from '../shared/contracts.ts'
import { staffProject } from '../shared/production/staffing.ts'
import { preferredModels, workerRuntime } from '../shared/production/agentRuntime.ts'
import { conversationalModels, separateSessions } from '../shared/production/modelAssignment.ts'
import type { ModelChoice } from '../shared/models.ts'
const catalog: ModelChoice[] = [
  'gpt-6.3-astra',
  'gpt-6-sol',
  'gpt-6.1-terra',
  'gpt-6.2-sol',
  'gpt-6-luna',
  'gpt-5.6-luna',
].map((id) => ({ id, default: id.endsWith('astra'), efforts: ['low', 'medium', 'high'] }))
for (const usage of presets)
  test(usage + ' applies to a full roster and independent session models', () => {
    const policy = teamPolicy(catalog, usage)
    const rows = openLibrary()
    const agents = rows.filter((a) => a.kind === 'Agents').map(policy.assign)
    const expected = { Light: 'gpt-6.1-terra', Everyday: 'gpt-6.2-sol', Frontier: 'gpt-6.3-astra' }[
      usage
    ]
    assert.equal(policy.design?.id, expected)
    assert.equal(agents.find((a) => a.jobTitle === 'Product designer')?.model, expected)
    assert.equal(agents.find((a) => a.jobTitle === 'Frontend engineer')?.effort, 'high')
    assert.equal(agents.find((a) => a.jobTitle === 'API tester')?.effort, 'medium')
    assert.equal(agents.find((a) => a.jobTitle === 'Delivery manager')?.effort, 'low')
    if (usage === 'Light')
      assert.equal(agents.find((a) => a.jobTitle === 'Delivery manager')?.model, 'gpt-6-luna')
    assert.ok(agents.every((a) => policy.allowed.includes(a.model!)))
    assert.ok(rows.every((a) => !a.model))
    const crew = staffProject(agents, 'Redesign the UI', [])
    const models = conversationalModels(preferredModels(policy.allowed, crew, true))
    assert.equal(models.length, 4)
    assert.ok(new Set(models).size === 4 || separateSessions(models))
    assert.ok(models.every((m) => policy.allowed.includes(m)))
    assert.equal(
      workerRuntime(catalog[0].id, { person: crew.lead, catalog }).model,
      crew.lead!.model,
    )
    assert.equal(stateChange.parse({ key: 'teamUsage', value: usage }).value, usage)
  })
test('presets honor supported pins and efforts without mutating them or upgrading automatically', () => {
  const policy = teamPolicy(catalog, 'Everyday')
  const agent = { ...openLibrary()[0], model: catalog[0].id, effort: 'high' as const }
  assert.notEqual(policy.assign(agent).model, agent.model)
  assert.equal(teamPolicy(catalog, 'Frontier').assign(agent), agent)
  assert.equal(teamPolicy([catalog[0]], 'Everyday').blocked, true)
  assert.deepEqual(usageModels(['a', 'b'], 'Light'), ['a', 'b'])
  assert.equal(
    teamPolicy([{ ...catalog[1], efforts: ['low'] }], 'Everyday').assign({
      ...agent,
      jobTitle: 'Product designer',
    }).effort,
    'low',
  )
  assert.equal(stateChange.safeParse({ key: 'teamUsage', value: 'Ultra' }).success, false)
})
