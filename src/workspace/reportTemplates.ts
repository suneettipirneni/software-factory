import { Bug, PackageCheck, PanelsTopLeft } from 'lucide-react'
import type { Report } from './packages'

export const templates = [
  {
    Icon: Bug,
    title: 'Bug investigation',
    body: `Describe the symptom, affected versions and expected behavior here.

## Reproduce the failure
Identify the smallest failing case and record the environment, steps and observed result.

## Trace the cause
Locate the failing code path. Explain which assumption broke and cite the affected files.

## Plan regression coverage
Design a focused test that fails before the fix and passes after it. Check adjacent behavior.`,
  },
  {
    Icon: PanelsTopLeft,
    title: 'Feature brief',
    body: `Describe the user, the outcome they need and what is out of scope.

## Map the user flow
Identify entry points, primary actions, empty states and recovery paths.

## Define the implementation
Identify the data contracts, UI components, dependencies and migration risks.

## Specify acceptance checks
List observable pass criteria for keyboard, mobile, and desktop flows. Include edge cases.`,
  },
  {
    Icon: PackageCheck,
    title: 'Release checklist',
    body: `Identify the release branch and the changes under review.

## Inspect changes
Review the diff for breaking changes and missing documentation. Cite file locations.

## Verify readiness
Check available test and build evidence. Separate confirmed results from remaining gaps.

## Assess rollout risk
Propose a monitoring and rollback plan with clear stop conditions. Do not publish or deploy.`,
  },
]
export function downloadReport(report: Report) {
  const url = URL.createObjectURL(
    new Blob(['# ' + report.title + '\n\n' + report.body], { type: 'text/markdown' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download =
    (report.title
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .slice(0, 80) || 'report') + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
