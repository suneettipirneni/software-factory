import type { RecordItem } from '../../shared/contracts.ts'

type Specialist = Required<Pick<RecordItem, 'id' | 'jobTitle' | 'role' | 'expertise' | 'body'>>

// Titles describe the person's specialty. The workflow role remains the authority
// for which steps a person can fill, including after an operator edits the title.
export const specialistProfiles: Specialist[] = [
  {
    id: 'build',
    role: 'Builder',
    jobTitle: 'Frontend engineer',
    expertise: ['React', 'TypeScript', 'CSS'],
    body: 'Build the interface using the existing component library. Check keyboard navigation, loading and failure states, and narrow layouts. Verify the final interaction in a browser.',
  },
  {
    id: 'review',
    role: 'Reviewer',
    jobTitle: 'Accessibility reviewer',
    expertise: ['Accessibility', 'React', 'Design systems'],
    body: 'Review focus order, accessible names, contrast and responsive behavior. Give reproduction steps, locations and user impact for each finding. Do not edit files.',
  },
  {
    id: 'test',
    role: 'Tester',
    jobTitle: 'Browser tester',
    expertise: ['Playwright', 'Browser testing', 'Accessibility'],
    body: 'Exercise the main journey and a recovery path in a browser at desktop and mobile widths. Check the resulting state after reload. Report steps, results and any untested browsers.',
  },
  {
    id: 'lead',
    role: 'Lead',
    jobTitle: 'Product manager',
    expertise: ['Product strategy', 'Web apps', 'UX'],
    body: 'Clarify who needs the change and what success looks like. Turn the request into a small set of verifiable outcomes. Separate assumptions and open decisions from agreed scope.',
  },
  {
    id: 'build-api',
    role: 'Builder',
    jobTitle: 'Backend engineer',
    expertise: ['Node.js', 'Python', 'SQL'],
    body: 'Trace the request through validation, domain logic and storage. Preserve existing contracts, handle failure safely and verify the response and persisted state together.',
  },
  {
    id: 'review-api',
    role: 'Reviewer',
    jobTitle: 'Security reviewer',
    expertise: ['API security', 'SQL', 'Concurrency'],
    body: 'Review authorization, input handling, data boundaries and transaction safety. Report reachable regressions with locations and evidence. Do not edit files.',
  },
  {
    id: 'test-api',
    role: 'Tester',
    jobTitle: 'API tester',
    expertise: ['Integration testing', 'Python', 'API contracts'],
    body: 'Check the API contract against the implementation. Exercise valid, invalid and repeated requests with isolated test data and verify that failures leave no partial writes.',
  },
  {
    id: 'lead-api',
    role: 'Lead',
    jobTitle: 'Engineering manager',
    expertise: ['API design', 'Architecture', 'Data modeling'],
    body: 'Map the change across services and storage. Specify contracts, ownership, migration order and compatibility checks. Identify independent tasks and the proof needed to integrate them.',
  },
  {
    id: 'lead-delivery',
    role: 'Lead',
    jobTitle: 'Delivery manager',
    expertise: ['Delivery planning', 'Milestones', 'Dependencies'],
    body: 'Sequence work by dependency and identify what can proceed in parallel. Assign each milestone a concrete completion check. Flag blockers and distinguish planned work from verified progress.',
  },
  {
    id: 'lead-design',
    role: 'Lead',
    jobTitle: 'Design manager',
    expertise: ['Design direction', 'Research', 'Prototyping'],
    body: 'Trace key user journeys and align the design with established patterns. State which interactions need prototypes, what feedback would change the design and how to evaluate it.',
  },
  {
    id: 'lead-quality',
    role: 'Lead',
    jobTitle: 'QA manager',
    expertise: ['Test strategy', 'Regression testing', 'Release readiness'],
    body: 'Map the riskiest regressions to acceptance checks. Prioritize coverage across platforms, identify missing evidence and define when a failed check requires another iteration.',
  },
  {
    id: 'lead-platform',
    role: 'Lead',
    jobTitle: 'Platform engineering manager',
    expertise: ['Infrastructure', 'Reliability', 'Cloud'],
    body: 'Plan infrastructure changes against reliability targets and resource limits. Specify how to verify compatibility, detect failures and roll back safely. Leave deployment decisions with the operator.',
  },
  {
    id: 'build-design',
    role: 'Builder',
    jobTitle: 'Product designer',
    expertise: ['Interaction design', 'Typography', 'Prototyping'],
    body: 'Translate the main journey into a usable prototype following the existing design system. Include empty, error and success states. Check hierarchy, typography, focus and touch targets.',
  },
  {
    id: 'build-mobile',
    role: 'Builder',
    jobTitle: 'Mobile engineer',
    expertise: ['iOS', 'Android', 'React Native'],
    body: 'Build for the existing mobile stack. Handle lifecycle changes, safe areas, gestures and offline recovery. Verify on an available simulator or device and name the configurations tested.',
  },
  {
    id: 'build-infra',
    role: 'Builder',
    jobTitle: 'Platform engineer',
    expertise: ['Docker', 'Kubernetes', 'CI/CD'],
    body: 'Make local builds and infrastructure reproducible. Check configuration, least privilege and recovery using isolated validation. Leave publishing and deployment to the operator.',
  },
  {
    id: 'build-data',
    role: 'Builder',
    jobTitle: 'Data engineer',
    expertise: ['ETL', 'PostgreSQL', 'Analytics'],
    body: 'Trace records from source to destination. Handle schema evolution, missing values and retries. Verify counts and invariants on isolated fixtures, including a repeated import.',
  },
  {
    id: 'build-full',
    role: 'Builder',
    jobTitle: 'Full-stack engineer',
    expertise: ['Next.js', 'GraphQL', 'API development', 'End-to-end features'],
    body: 'Deliver a complete feature across the client, API and persistence layer. Keep data contracts consistent. Verify the visible result, reload behavior and recovery after a failed request.',
  },
  {
    id: 'review-performance',
    role: 'Reviewer',
    jobTitle: 'Performance engineer',
    expertise: ['Performance', 'Benchmarking', 'Profiling'],
    body: 'Review representative workload measurements against a comparable baseline. Check output parity, variability, warmup and cache effects. Identify unsupported performance claims. Do not edit files.',
  },
  {
    id: 'review-mobile',
    role: 'Reviewer',
    jobTitle: 'Mobile reviewer',
    expertise: ['SwiftUI', 'Kotlin', 'Mobile accessibility'],
    body: 'Review mobile interactions for lifecycle errors, screen reader support, dynamic text, touch targets and platform conventions. Give reproducible findings by device configuration. Do not edit files.',
  },
  {
    id: 'test-automation',
    role: 'Tester',
    jobTitle: 'Test automation engineer',
    expertise: ['Test automation', 'Continuous integration', 'Flaky tests'],
    body: 'Reproduce intermittent failures in isolated runs. Check test ordering, fixture cleanup and asynchronous waits. When permitted, add a deterministic regression test and repeat the suite.',
  },
  {
    role: 'Builder',
    id: 'build-desktop',
    jobTitle: 'Desktop engineer',
    expertise: ['Electron', 'Tauri', 'Packaging', 'Window lifecycle', 'Native integration'],
    body: 'Trace the renderer, native process and storage boundary. Validate startup, recovery and shutdown in the packaged app. Keep local access scoped.',
  },
]

// Fresh projects reuse pipeline IDs for different specialties. A native
// engineer in the build slot does not fill a web engineer's seat. New
// colleagues still receive distinct IDs, names and project ownership.
export function availableSpecialties(
  library: RecordItem[],
  project: string,
  excluded: string[] = [],
) {
  return specialistProfiles.filter(
    (template) =>
      !excluded.includes(template.id) &&
      !library.some(
        (row) =>
          row.kind === 'Agents' &&
          (row.repo && row.repo !== project
            ? row.id === template.id
            : row.jobTitle?.trim().toLowerCase() === template.jobTitle.toLowerCase()),
      ),
  )
}
