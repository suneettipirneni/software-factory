import type { Entry, Task, Agent, Stage } from './types'

const prompt = (text: string): Entry => ({ kind: 'user', text })
export const reply = (text: string): Entry => ({
  kind: 'assistant',
  text,
  time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
})
const tool = (text: string, detail: string): Entry => ({ kind: 'tool', text, detail })
const diff = (text: string, detail: string): Entry => ({ kind: 'diff', text, detail })
const oauth = [
  prompt('Add Google and GitHub OAuth login to the existing auth flow.'),
  reply(
    'I’ll add Google and GitHub OAuth login to the existing auth flow. First, let me inspect the current authentication implementation and the project dependencies.',
  ),
  tool(
    'Read  src/lib/auth.ts',
    `import { Credentials } from './credentials'

export const authOptions = {
  providers: [Credentials],
  pages: { signIn: '/login' }
}`,
  ),
  tool(
    'Read  package.json',
    `"dependencies": {
  "next": "^15.4.0",
  "next-auth": "^4.24.11",
  "react": "^19.1.0"
}`,
  ),
  reply(
    'The current auth flow uses NextAuth.js with a credentials provider. I’ll extend it by adding Google and GitHub providers, update the config, and ensure the UI supports both options.',
  ),
  diff(
    'src/lib/auth.ts',
    `+import GoogleProvider from "next-auth/providers/google";
+import GitHubProvider from "next-auth/providers/github";
+
 export const authOptions = {
-  providers: [Credentials],
+  providers: [
+    Credentials,
+    GoogleProvider({
+      clientId: process.env.GOOGLE_ID!,
+      clientSecret: process.env.GOOGLE_SECRET!,
+    }),
+    GitHubProvider({
+      clientId: process.env.GITHUB_ID!,
+      clientSecret: process.env.GITHUB_SECRET!,
+    }),
+  ],
   pages: { signIn: '/login' }
 }`,
  ),
  diff(
    'src/app/login/page.tsx',
    `+import { signIn } from 'next-auth/react'
+
+const providers = ['Google', 'GitHub']
+export function SocialLogin() {
+  return providers.map(name => (
+    <button key={name} onClick={() => signIn(name.toLowerCase())}>
+      Continue with {name}
+    </button>
+  ))
+}`,
  ),
  diff(
    '.env.example',
    `+GITHUB_ID=
+GITHUB_SECRET=
+GOOGLE_ID=
+GOOGLE_SECRET=`,
  ),
  reply(
    '**Both providers are wired up.** I kept the existing credentials flow and added the required keys to `.env.example`. I’ll check the sign-in and callback paths next.',
  ),
]
function sample(
  id: number,
  title: string,
  stage: Stage,
  agent: Agent,
  seconds: number,
  branch: string,
  entries: Entry[],
  repo = 'acme/web',
): Task {
  return { id, title, stage, agent, seconds, branch, entries, repo, source: 'Demo' }
}
export const initialTasks: Task[] = [
  sample(142, 'Implement OAuth login', 'Building', 'Codex', 252, 'feat/oauth-login', oauth),
  sample(143, 'Add rate limiting', 'Testing', 'Codex', 456, 'feat/rate-limit', [
    prompt('Rate limit requests to the public API. Return a 429 and tell clients when to retry.'),
    reply(
      'I found a shared guard for all public routes. I’ll add a sliding window there and leave the health check alone.',
    ),
    tool('Read  src/api/guard.ts', 'export const guard = (req: Request) => authenticate(req)'),
    diff(
      'src/api/guard.ts',
      `+const limit = await limiter.check(clientId)
+if (!limit.allowed) {
+  return new Response('Too many requests', {
+    status: 429,
+    headers: { 'Retry-After': String(limit.retryAfter) }
+  })
+}`,
    ),
    tool(
      'Run  pnpm test -- guard',
      '✓ allows first request\n✓ rejects request 101\n✓ resets after window expires',
    ),
    reply(
      'The boundary tests pass. I’m checking whether the same client can retry after the window expires.',
    ),
  ]),
  sample(144, 'Fix navbar overflow', 'Review', 'Codex', 184, 'fix/navbar-overflow', [
    prompt('Keep the header actions visible on small screens.'),
    reply(
      'The project name had an implicit minimum width. I’ve made the name truncate while keeping both actions visible.',
    ),
    diff(
      'src/ui/Navbar.css',
      ` .project-name {
+  min-width: 0;
+  white-space: nowrap;
+  overflow: hidden;
+  text-overflow: ellipsis;
 }`,
    ),
    tool('Run  pnpm run test:mobile', '✓ 320px\n✓ 375px\n✓ 430px'),
    reply('All three viewport checks passed. The change is ready for review.'),
  ]),
  sample(145, 'Update pricing page', 'Planning', 'Codex', 561, 'feat/pricing', [
    prompt('Add an annual billing option and show the savings on each plan.'),
    reply(
      'I’ll check how the billing interval flows from the page into checkout before editing the cards.',
    ),
    tool('Read  src/billing/plans.ts', "export const intervals = ['month', 'year'] as const"),
    reply(
      '### Plan\n1. Add an accessible billing switch.\n2. Derive the savings from the existing prices.\n3. Verify each checkout link uses the selected interval.',
    ),
  ]),
  sample(146, 'Refactor API client', 'Queued', 'Codex', 0, 'refactor/api-client', [
    prompt(
      'Move the shared fetch logic into a typed API client and preserve the existing retry behavior.',
    ),
  ]),
  sample(141, 'Improve loading states', 'Done', 'Codex', 386, 'feat/loading', [
    prompt('Make loading states consistent across project pages.'),
    reply(
      'Reused the project skeleton in all routes and verified keyboard focus stays on the current page.',
    ),
    diff(
      'src/pages/Project.tsx',
      '-if (!data) return null\n+if (!data) return <ProjectSkeleton />',
    ),
  ]),
  sample(
    140,
    'Validate webhook payloads',
    'Review',
    'Codex',
    502,
    'fix/webhook-validation',
    [
      prompt('Check incoming webhook data before processing it.'),
      reply('I added validation for missing event IDs and empty payloads.'),
      diff('src/webhooks.ts', '+if (!event.id || !event.data) return badRequest()'),
    ],
    'acme/api',
  ),
]
