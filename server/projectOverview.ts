import { detectStack, manifest } from './production/learning.ts'

// Only fixed, public labels cross the workspace boundary. Never pass through a
// package description, dependency, path or instruction from the checkout.
export function projectOverview(cwd: string) {
  const stack = detectStack(cwd)
  const description = [manifest(cwd, 'README.md')?.slice(0, 3000) ?? '']
  const pkg = manifest(cwd, 'package.json')
  if (pkg) {
    try {
      const info = JSON.parse(pkg)
      if (typeof info.description === 'string') description.push(info.description.slice(0, 500))
      if (info.bin) description.push('CLI')
      // Electron is usually a dev dependency. A generic web dependency
      // does not describe the native process or packaging boundary.
      const deps = [info.dependencies, info.devDependencies]
      for (const [key, tag] of [
        ['electron', 'Electron'],
        ['@tauri-apps/api', 'Tauri'],
        ['@tauri-apps/cli', 'Tauri'],
        ['better-sqlite3', 'SQLite'],
        ['sqlite3', 'SQLite'],
      ]) {
        if (!stack.includes(tag) && deps.some((group) => typeof group?.[key] === 'string'))
          stack.push(tag)
      }
    } catch {
      // An unfinished manifest should not block the first open.
    }
  }
  const markers = {
    'index.html': 'website',
    Dockerfile: 'Docker',
    'main.tf': 'Terraform',
    'build.gradle.kts': 'Kotlin',
    'pubspec.yaml': 'Flutter',
    'main.py': 'Python',
    'app.py': 'Python',
    'pom.xml': 'Java',
    Gemfile: 'Ruby',
    'CMakeLists.txt': 'C++',
    'schema.sql': 'SQL',
    'project.godot': 'Godot',
  }
  for (const [name, label] of Object.entries(markers))
    if (manifest(cwd, name) !== undefined && !stack.includes(label)) stack.push(label)
  const summary = [...stack, ...description].join(' ')
  const domains = {
    desktop: /\b(electron|tauri|desktop app(?:lication)?)\b/i,
    mobile: /\b(ios|android|iphone|mobile|SwiftUI|react native|expo|flutter|kotlin)\b/i,
    web: /\b(frontend|front.end|browser|website|web app|dashboard|next\.js|vue|svelte|vite|react(?! native))\b/i,
    backend:
      /\b(backend|back.end|API|database|SQL|SQLite|Django|FastAPI|Flask|Express|Fastify|Hono|NestJS|server)\b/i,
    data: /\b(data pipelines?|analytics|data science|warehouse|ETL|postgres(?:ql)?|pandas)\b/i,
    platform: /\b(Docker|Terraform|Kubernetes|infrastructure|deployments?|DevOps)\b/i,
    tools: /\b(CLI|command.line|library|SDK|compiler|package manager|toolchain)\b/i,
    games: /\b(games?|gameplay|Godot|Unity)\b/i,
  }
  return [
    ...Object.entries(domains)
      .filter(([, pattern]) => pattern.test(summary))
      .map(([key]) => key),
    ...stack,
  ]
}
