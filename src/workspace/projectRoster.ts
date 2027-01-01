import { specialistProfiles } from './specialistProfiles.ts'

type Profile = (typeof specialistProfiles)[number]
function standard(id: string) {
  return specialistProfiles.find((row) => row.id === id)!
}

// Retain the stable pipeline IDs required by older playbooks while choosing
// actual responsibilities for this checkout. Never embed project prose.
export function projectRoster(overview: string[]): Profile[] {
  const has = (tag: string) => overview.includes(tag)
  const mobile = has('mobile'),
    web = has('web'),
    backend = has('backend')
  const platform = has('platform'),
    data = has('data'),
    tools = has('tools'),
    games = has('games')
  const language = [
    'Python',
    'Rust',
    'Go',
    'Swift',
    'Kotlin',
    'Java',
    'Ruby',
    'C++',
    'Elixir',
    'TypeScript',
    'Node.js',
  ].find(has)
  const desktop = has('desktop')
  const client = mobile || web || games || desktop
  const lead = standard(client ? 'lead' : platform ? 'lead-platform' : 'lead-api')
  const review = standard(mobile ? 'review-mobile' : web ? 'review' : 'review-api')
  const test = standard(
    web && !mobile ? 'test' : backend && !mobile ? 'test-api' : 'test-automation',
  )
  function skills(profile: Profile, candidates: string[]) {
    const expertise = [...new Set([...candidates.filter(has), ...profile.expertise])].slice(0, 5)
    return { ...profile, expertise }
  }

  function implementation(): Profile {
    const base = standard('build')
    if (games)
      return skills(
        {
          ...base,
          jobTitle: 'Gameplay engineer',
          expertise: ['Game mechanics', 'Input handling', 'Rendering'],
          body: 'Implement the core interaction and verify controls, timing, scoring and restart behavior.',
        },
        ['Godot', 'C++'],
      )
    if (mobile)
      return skills(standard('build-mobile'), [
        'Swift',
        'Kotlin',
        'Flutter',
        'React Native',
        'Expo',
      ])
    if (web) return skills(base, ['Vue', 'Svelte', 'Next.js', 'React', 'TypeScript', 'Vite'])
    if (data) return skills(standard('build-data'), ['Python', 'SQL'])
    if (tools)
      return skills(
        {
          ...base,
          jobTitle: 'Developer tools engineer',
          expertise: ['Command-line tools', 'Developer experience', 'Compatibility'],
          body: 'Implement the public interface. Verify representative input, useful errors, stable output and compatibility.',
        },
        language ? [language] : [],
      )
    if (platform && !backend) return skills(standard('build-infra'), ['Terraform', 'Docker'])
    return skills(
      {
        ...base,
        jobTitle: (language ?? 'Product') + ' engineer',
        expertise: ['Feature delivery', 'Integration', 'Error recovery'],
        body: 'Deliver complete features in the current stack. Verify the main path, failure handling and recovery locally.',
      },
      language ? [language] : [],
    )
  }
  const engineer = implementation()
  const api = skills(standard('build-api'), [
    'FastAPI',
    'Django',
    'Flask',
    'NestJS',
    'Fastify',
    'Express',
    'Hono',
    'Go',
    'Rust',
    'Java',
    'Ruby',
    'Elixir',
  ])
  const native = skills(standard('build-desktop'), ['Electron', 'Tauri', 'SQLite', 'TypeScript'])
  const team: Profile[] = [
    standard('lead-delivery'),
    { ...lead, id: 'lead' },
    { ...engineer, id: 'build' },
    desktop && !backend ? native : mobile && web && !backend ? standard('build-full') : api,
    { ...test, id: 'test' },
    { ...review, id: 'review' },
    standard('lead-quality'),
  ]
  if (desktop && backend) team.push(native)
  if (client) team.push(standard('build-design'))
  if (desktop && !backend) team.push(standard('review-api'))
  if (data && engineer.id !== 'build-data') team.push(standard('build-data'))
  if (platform && engineer.id !== 'build-infra') team.push(standard('build-infra'))
  if (client && backend) team.push(standard('review-api'))
  if (mobile && web && backend) team.push(standard('build-full'))
  return team
}
