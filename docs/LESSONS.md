# How Factory learns from a project

A merged change can make the next brief more useful without creating another saved memory. Factory derives a few checks from the current project's delivery journal. This is separate from a saved technical lesson with an editable check.

## What carries forward

| Decision                  | Evidence                                                                                    | Effect                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Intake and steering       | Human preferences, feedback and prior clarifications                                        | Use applicable confirmed answers. Check a boundary that previously needed clarification. Current instructions take priority.                                 |
| Ideation and research     | Saved ideas, prototype rounds                                                               | Consider earlier ideas. Test the riskiest assumption early if related prototypes needed rework.                                                              |
| Staffing                  | Installed skills, expertise, prior winning assignment                                       | Preserve the issue owner and staffing controls. Break equal builder scores in favor of a previous winner with the same profile ID and name.                  |
| Planning                  | Review rounds and measured timing budgets                                                   | Reserve time for a counterexample or repeat a measurement on comparable workloads. There is no duration forecast.                                            |
| Implementation            | Existing stack history, toolkits, snippets and playbooks                                    | Match tools to the current checkout. A historical tool count does not establish that a package is installed.                                                 |
| QA and independent review | Browser retries with a matching final review, verified restart observations and rule audits | Suggest narrow-screen, reload, restart or regression checks. Reviewers still need fresh evidence.                                                            |
| Release and recovery      | A merged follow-up to an isolated failed landing                                            | Check recovery in an isolated environment. A failed batch does not say which change broke, and a failed landing does not establish that a rollback occurred. |
| Maintenance               | A weekly review grouping multiple distinct related changes                                  | Prompt a regression test for recurring failure. No failure text or command is copied.                                                                        |

## Trust and limits

- A ticket needs a landed state and journal receipt, an eligible comparison and passing final builder evidence. Missing required reviews, stale browser runs, conflicting results, duplicate IDs and returns disqualify it.
- Project checks match a small vocabulary of subjects in the brief. They ignore the appended Team transcript. Unrecognized subjects get no checks. Related work is a heuristic and can miss a connection or suggest a check that does not apply.
- The summary is computed from the current snapshot. A reload or retry cannot increase counts. At most three distinct checks appear, ranked by number of matching changes. A running assignment gets a snapshot. A new dispatch recomputes it.
- No ticket text, teammate identity, raw output or tool command is forwarded by this mechanism. No new model call, permission, role, credential, merge or deployment is implied. Historical checks are suggestions, never current proof.
- A saved lesson has a different lifecycle. The inline disclosure resolves the current job through the current project's lesson index. It only appears for verified work. Corrections and removal come from the current memory view. Transcript text alone cannot reconstruct a forgotten lesson.
- A count describes evidence associated with a lesson or a project check. It does not measure future use, time saved, or improvement in first-pass quality.

## Verification

Run `node --experimental-strip-types --test tests/lifecycle-learning*.test.ts tests/learned-lesson*.test.ts`. Synthetic journal cases check eligibility, restart evidence, deduplication, scope, staffing and replay. The dispatch test uses an isolated Git repository and simulated workers. Live model behavior requires separate evaluation.
