# Factory verification

## 31 December 2026 · Lantern, a full-stack workshop desk

From a README-only Git checkout, a Playwright driver sent a single Team DM requesting a dependency-free Node 24 HTTP app with SQLite for trusted workshop staff. Staff needed local scheduling, registration, a FIFO waitlist, promotion on cancellation, case-insensitive duplicate protection, check-in rules, search, feedback, live counts at two desks, persistence, two starter workshops, mobile and desktop layouts and behavioral tests. The offer took 9.7 seconds. The driver confirmed once. The rest of this original signed-in run had no operator steering or edits.

| Stage | Time from confirmation | Evidence |
| --- | ---: | --- |
| Two prototypes started | 26 s | One comparison round |
| Two fresh implementations started | 9m 59s | Separate builds and blind reviews |
| First selected implementation | 19m 44s | 10 behavioral tests passed in each of three runs |
| First proposed handoff | 23m 47s | One automatic listener and documentation revision, then 12 tests passed in each of three runs |

The first selected tree was `87beaf1e84c4d5dabddb4be1fa12e3901973971e`. The quality manager asked for an optional host setting so desks could be on separate machines, despite the brief specifying local use. The handoff tree `718b5822c1d1ebae708069bb5c9f01b7e48022a9` retained the same interface. Factory recorded 31 desktop actions and 17 narrow actions against separate ephemeral databases, with 36 reads and four writes on desktop and 24 reads and two writes on the narrow viewport.

The independent rubric gave the initial implementation **97/100 with a release blocker**. Creation scored 10/10, registration 15/15, state transitions 25/25, concurrency and durability 25/25, staff UX 15/17 and runtime and tests 7/8. This is one scored sample. It does not estimate the odds of a correct delivery. The separate handoff experience scored 78/100, including friction inspecting the live result. Factory subsequently gained **Try app**. A local sign-off simulation using the real reviewed files went from two to three workshops and back to two after a preview restart.

The independent server probe made 222 HTTP requests. Twelve concurrent bookings for one seat produced one confirmation and eleven waitlist entries. Eight variants of one email yielded one active registration. Cancellation races preserved eligibility and FIFO order. A forced process exit and restart on the same SQLite file preserved twelve rosters exactly. The first delivered suite lacked that process-restart test. Three simultaneous Chromium clients at 1440, 390 and 320 pixels used an isolated socket bridge. Counts and rosters converged without reload and drafts survived, but a confirmation remained after cancellation at another desk and after switching workshops. This contradiction blocked sign-off despite the numeric result. Narrow screens also cost a usability point. These were emulated touch viewports on one Mac.

A second signed-in evaluation replayed the handoff comparison through revised acceptance, separately from the first-pass measurement. An initial invalid candidate ID stopped acceptance. After the prompt explicitly identified the offered candidate number, a fresh reviewer flagged the contradictory status in ten seconds without receiving a reproduction from the evaluator. The team handled subsequent repairs independently.

The fifth-round repair snapshot `6bf4c23a249b0093998f88ce1586ea914bb72827` received a provisional independent **98/100**. The same 222-request probe, restart and three-client exercise passed. After another desk canceled Maya’s registration the original desk showed her as canceled, and the promoted guest could check in. The mobile roster remained below the fold and the delivered suite still lacked a process-restart test. This intermediate snapshot was not the team's final selection. The replay continued through at least seven rounds, more than 31 minutes of additional autonomous work.

Two changes made after the replay began have separate test evidence. An isolated Node and SQLite integration exercised independent live browser desks on one database. The viewer retains desk changes in playback without treating a read as an interaction. A simulated revision tested retiring a discarded alternative after unanimous review of a clean fix, plus the cases that still need work (split votes, a counterexample against the preferred fix, and failing tests). Neither change is credited toward the initial score or measured time.

A separate signed-in QA session on a disposable local board created a high-priority bug, labeled it, assigned an engineer and recorded reproduction steps. Another QA session chose and installed Playwright from the local skill catalog for that project. The engineer’s personal skill list stayed empty. The roster and training browser tests use fixture Codex and local storage.

## 31 December 2026 · Independent product review

The live trial started from a new Git repository containing only a README. A delivery manager received one DM asking for a polished, in-memory bike rental desk named Tandem. The brief specified three city bikes at $18 per day and two e-bikes at $35, return-exclusive dates, a live quote, search, checkout, cancellation, returns, mobile and desktop support and dependency-free behavioral tests. Factory ran signed-in Codex turns against isolated copies. A Playwright driver sent the message and a single “Yes, please!” reply through the Team UI.

The offer appeared in 10.2 seconds. After confirmation the lead took 22 seconds to start the prototype stage. The team compared two prototypes and started two fresh implementations at 6 minutes 14 seconds. Blind review of the implementations began at 12 minutes 4 seconds. Times are elapsed wall time for one local run, including model latency.

The first handoff arrived 862.5 seconds after confirmation. Both prototype and implementation comparisons completed in one round. The selected implementation passed eight tests independently for the builder and both reviewers. A desktop tester performed 15 actions including held Enter during checkout and return. A fresh narrow reviewer performed 14 actions including recovering from overbooking. Neither requested a repair. The linked issue survived reload and moved to review.

The independent assessment withheld sign-off at **77/100**. Inventory and pricing scored 40/40 across 95 desktop attempts and 18 ordinary cases at each of 390px and 320px. Workflow and recovery scored 10/25. Two taps 185ms apart on Check out returned all three bikes immediately, allowing another $108 booking for the same dates. Rapid resubmission could also mask a successful reservation. Usability scored 15/20 because small screens could hide success feedback and a long unbroken name could cause overflow. Delivery evidence and effort scored 12/15. The rating is a single reviewer’s judgment. It is separate from pass counts.

The revised reviewer was tried on the unchanged, flawed app with the original brief. It created a reservation, double-clicked the checkout control and rejected the unexpected return in six actions over 29.2 seconds. Factory also gained a browser-level check for a second visible transition from a replacement button. The original run missed this defect, so the evaluation required one explicit revision request from the evaluator.

The team revised the app in 7 minutes 22 seconds after the evaluator’s message. The selected patch preserved the eight engine tests and added three UI handler tests. The independent score rose to **91/100** (40 inventory, 25 workflow, 15 usability, 11 delivery). With all three bikes reserved, two clicks or taps 185ms apart kept the bikes checked out at 1280px, 390px and 320px. A conflicting booking failed until a deliberate return. The two remaining usability findings were an offscreen success message at 320 × 663 and horizontal overflow for a long customer identifier. That score excludes a separately tested copy with those two presentation fixes.

The original reviewers held the revision because the narrow tester did not complete keyboard checkout. An 84-second browser recheck reproduced that gap, even though desktop QA had exercised the keyboard. Factory now assigns held keys to desktop and repeated pointer actions to the narrow reviewer, preserving the original viewport when reproducing a failure. A substantive but incomplete phone review can retry once on the same HTML without human intervention. A confirmed defect cannot use that path.

After the routing update the same ticket passed a fresh 84.8-second browser recheck. The desktop reviewer took 17 actions, including holding Enter on booking and checkout. The narrow reviewer took 13 actions, double-clicking both controls, returning deliberately and trying an excessive quantity. The selected patch matched the earlier revision exactly. The handoff offered approval, the checked-out repository remained at the original README commit and the app was never merged or deployed. The driver sent one brief, one confirmation, one revision request and two explicit rechecks. No customer intervention was needed during the evaluation. The newer automatic incomplete-review retry was covered by tests and was not triggered on this last run.

A separate control changed the prototype in memory so its default two-bike booking charged for only one. The same live narrow reviewer received the original brief with no hint about the fault. It reported $18 charged instead of $36, verified that cancelling restored availability and failed the copy in 26.5 seconds. This control was outside the delivery run and did not change its ticket or artifacts.

The build in this evaluation already required independent review. Later refinements to specialist selection, native date entry, prototype feedback and how the UI displays evidence were tested separately. One run cannot establish a general first-pass success rate.

The automated checks include a failed narrow interaction that routes to engineering once and must pass a new desktop run and a repeat of that interaction at the same width. Other tests reject missing or mismatched evidence and prevent approval after an evidence change. Scripted tests use fixture agents and should be distinguished from the signed-in trial above.

```sh
node --experimental-strip-types --test --test-concurrency=4 tests/*.test.ts
node --experimental-strip-types --test --test-concurrency=3 tests/*.integration.ts
pnpm run build
pnpm exec playwright test tests/production-qa-browser.spec.ts tests/production-ui.spec.ts --workers=1
```

## 30 December 2026 · Integrated goal review

The second pass moved comparison work into Goals, the review inbox, the Factory floor and Knowledge. The earlier platform rehearsal below predates these UI changes. Reproduce the checks from the repository root with Node 24.

```sh
pnpm test
node --experimental-strip-types --test tests/production.integration.ts
pnpm exec playwright test tests/production-ui.spec.ts tests/new-work.spec.ts tests/goal-drafts.spec.ts tests/team-delivery.spec.ts tests/workspace.spec.ts --workers=1
```

The unit suite passed 996 tests. Three service integrations exercised real temporary Git checkouts and SQLite with a deterministic Codex client. Chromium covered partial project setup, workflow switching by keyboard, source recovery after reload, search, inbox navigation, candidate measurements, retry, batch preparation and trial decisions. The Goals accessibility scan covered the saved Team comparison. Browser checks used desktop and narrow layouts down to 320 CSS pixels. Simulated choices, errors and trial results test the UI and do not measure model performance.

All 38 Chromium scenarios passed across the initial run and a targeted rerun. One existing floor test timed out during the parallel run. Both floor tests, both new-work tests and all five comparison scenarios passed together on one worker, including navigation from the Review station to the matching goal.

## 30 December 2026 · Initial comparison workflow

The [Production workflow](PRODUCTION.md) was exercised on macOS from a working tree based on `5349b60`. The build, 986 unit tests and 297 integration tests passed. Vite reported its existing large-chunk warning. Reproduce from the Factory root with Node 24.

```sh
pnpm run build
pnpm test
node --experimental-strip-types --test --test-concurrency=3 tests/*.integration.ts
pnpm exec playwright test tests/production-ui.spec.ts --workers=1
node --experimental-strip-types tests/production-live.ts
```

### Executed locally

- The production service persisted decisions, evidence and a waiting patch in SQLite. A separate goal retained the original decisions after edits and replay. A late unanimous result arriving during a retry could neither start a build nor replace the new assignment. All three Production browser scenarios passed. The two existing new-work scenarios also passed during the initial rollout.
- A separate macOS rehearsal applied 59 changed files to a disposable copy of Factory. The proposed tree matched the staged tree in that copy. The exported runner checked temporary commit `93a51f644704639a132099901f854bd91da6de8a` and passed all 26 guard, measurement, mutation, service and UI state tests. Setup linked this machine's installed dependencies into the temporary directory. This tested the snapshot with local dependencies. It did not exercise a clean install. The temporary objects were discarded after the run.
- A real timing fixture measured three fresh Node processes per invocation on the failing baseline, six checks per comparison and the exported macOS snapshot. The service rejected a different passing suite and a receipt missing samples. A synthetic over-budget case exercised the second round and blocking behavior. The timings test the measurement path and make no claim of improved startup performance.
- The weekly review caught up once on an overdue project. Two reports of the same failure in one ticket counted once. A second ticket with the same suite and failure appeared in the group, while a different suite stayed separate. Browser tests verified three Markdown downloads, review totals, keyboard navigation to a ticket and declining an edit without changing the original skill.
- Real Git snapshots excluded local edits. The exported runner tested an exact commit on macOS with `node --test`. Early confirmation failed. After the operator step in a disposable repository, the service verified the fast-forward. Separate checks covered conflicts, failed suites, split batches, stale receipts and tracked-file changes. Factory's own branch and index remained untouched.
- The ticket test tried 14 events at each of 11 reachable phases. Five deliberate source mutations ran in separate Node processes with a green baseline. Each had to fail its named assertion. The audit parser recognized all five passing mutation cases from the real suite.

| Injected defect | Guard that caught it |
| --- | --- |
| Accept an invented goal | Exact decision excerpt |
| Allow a shell suffix to hide a test failure | Standalone test validation |
| Reuse a model on the split roster | Four distinct model IDs |
| Move directly from backlog to queue | Ticket transition table |
| Adopt a tied skill edit | Strictly positive trial score |

### Simulated inputs

The Codex stand-in supplied plans, edits and votes while running real tests in each copy. The default smoke run on temporary commit `662d71bd54c422b77dacfc747ff47bc10db4a145` recorded six passing checks in each of the two first-round comparisons. The winning patch reached the queue with the source unchanged. Integration cases also exercised weak claims, a missing decision, cancellation, service interruption, automatic handoff, an audit missing its mutation evidence and adoption of a winning edit. Chromium used the service with that stand-in at 1440 × 900 and for the timing table at 390 × 780. Narrow-screen recovery, recurrence and discard scenarios used simulated API responses.

Linux and Windows receipts were simulated to exercise routing. A real three-platform run still needs the same exported commit and command on three trusted hosts. The installed Codex CLI confirmed sandbox settings at thread startup. The Factory profile reported signed out, so live planning, model diversity and review quality remain unverified.

### Live reproduction

Run `node --experimental-strip-types tests/production-live.ts --check` to check the Factory app profile and four model choices without spending a turn. Sign in through **Settings → Factory profile** if needed. A checkout-specific login may differ from the app profile used by a new temporary project.

With approval to spend up to 18 turns, run `node --experimental-strip-types tests/production-live.ts --signed-in`. The script uses a disposable arithmetic regression, prints the base, models, rounds, commands and exit codes, and requires a queued winner or two passing choices. It checks the original checkout remains unchanged and removes the temporary project. It never merges a result. Preserve the output separately from fixture runs.

## 30 December 2026 · Repeated acceptance gaps

A disposable Chromium workspace ran the standard read-only pipeline with no cycle maximum. The scripted Tester passed while the Reviewer failed the empty-cart requirement on three consecutive passes. The third Builder prompt requested a different approach. After reload, Goals showed the three Reviewer session IDs, failed criterion 2, and a pause after ten turns. Guidance on the zero subtotal led to review in cycle four. Reproduce with the unchanged acceptance case in `tests/stalled-goal.spec.ts`. Setting `FACTORY_EVIDENCE` captures `acceptance-pivot.png`. This confirms orchestration and prompt delivery. A model can still rephrase a finding or ignore the suggested strategy.

The build and 937 unit tests passed. All seven stalled-goal browser cases passed. A separate toolbar test timed out after clicking Start goal while the unit suite was running. Both new-work cases passed twice in isolation with unchanged timeouts. The cause of the slow navigation remains unconfirmed.

## 30 December 2026 · From a session to a delivery goal

In isolated Chromium with the fixture runner, a completed refund investigation opened an editable goal. Workspace shortcuts left the editor intact. After saving, reloading and reopening the draft, the new success criterion remained and Builder edits were off. The only launch request was the original session. The toolbar at 1100 and 1440 px, keyboard shortcut and workspace search all exposed the team workflow.

The first automatic review run stopped on cycle two because the fixture tried to attach a missing image. Supplying the example image let the same scenario reach local approval. A separate open-ended goal paused on repeated failures, kept **No maximum** through reload and reached review in cycle three after guidance. These checks exercise UI and orchestration with scripted responses. They do not assess model quality.

Run `tests/new-work.spec.ts` and `tests/stalled-goal.spec.ts` with `FACTORY_EVIDENCE` set to a writable directory to capture toolbar, draft and paused goal screenshots.

## 30 December 2026 · Ask the author of a goal handoff

A 1440 × 900 Chromium run opened Team → #goals in a copy of the eight-assignment queue journal. I quoted a Builder handoff and asked why an older completion could not delete a replacement delivery after `forget`. The browser intercepted the launch and allowed only one read-only turn for profile `build` with the selected quote and question. The signed-in CLI used a test launcher in the disposable project. The UI showed Builder typing. The model read the numbered source and cited the promise identity guard on line 12 of `queue.mjs`, correctly explaining both fulfillment and rejection. SQLite recorded nine jobs, the new one completed with a null thread, and the goal JSON remained byte-identical. This exercised one real answer, without testing OAuth or measuring response quality across models.

The first screenshot exposed an answer clipped by the composer. A long fixture reproduced a 209 px gap at the bottom. After the viewport fix, both that fixture and a local replay of the recorded answer finished within 1 px of the bottom. The recorded answer ended at y=726, above the viewport edge at y=737 and the composer at y=744. Local evidence in the disposable run directory includes `reply-live-{draft,typing,answer}.png` and `reply-recorded-answer.png`. No private journal or login files are committed.

932 unit tests passed. Eight channel reply scenarios passed on Chromium. After limiting viewport correction to open threads, both runs of the four navigation and goal thread scenarios passed, including exact channel position, keyboard focus, scrolling back, the typing indicator and Post only.

## 30 December 2026 · Session completion and optional cycle limits

The runner replayed a failed check across restart and follow-ups in a temporary home. The first attempt using the sandbox's normal home failed at launch. A temporary home passed. A standalone read-only reply stayed resumable after completion and an explicit reopen returned it to review. The checked edit fixture completed after a verification pass. An unresolved patch and an incomplete plan remained visible.

An open-ended goal advanced past cycle five, then paused at a repeated failure in cycle six. The SQLite restart test rejected a retry with a substituted limit. Chromium verified No maximum, the repeated failure pause, reload, guidance and successful cycle three. Finite limits and lost-response recovery were exercised separately. Evidence includes `no-maximum.png`, `verification-pass.png` and `verification-gap.png` when running the browser specs with `FACTORY_EVIDENCE`.

931 unit tests, 33 goal integration cases, one verification resume integration case and 14 Chromium cases passed. These runs used local fixtures. No live model quality claim is inferred from them.

## 30 December 2026 · Default Factory profile

A production build passed. Nine focused Node tests passed across `codex-home.test.ts`, `codex-home.integration.ts` and `profile-login.integration.ts`. Two localhost services in a disposable home shared one fixture login while rejecting each other's request IDs. Upgrade checks covered empty and populated checkout folders, an explicit override, and a symlink in place of a previous checkout home.

Three Chromium Settings cases passed at 1440 × 900 with an isolated home. The default profile command targeted the app folder. The checkout fallback, cancellation, failed login and retry used intercepted responses. No real account authorization or credential migration was performed.

## 30 December 2026 · Team handoffs and session records

Reopened a copy of the completed eight-assignment queue journal in Chromium at 1440 × 900. Before the change, the thread counted nine agent messages plus seven completed session records as 16 replies. With the new renderer, both the overview and thread showed nine replies. The root remained visible, the Reviewer kept the link to compare checks, and the progress panel retained all eight assignments. The original SQLite journal was left untouched. The temporary depth-UJHGqj directory contains Team.png and compact-Team.png for comparison. This was a renderer replay of real work, without another model call.

The browser fixture in tests/thread-progress.spec.ts adds an agent handoff before two Builder artifacts. It exercises length and count agreement, expanding the attachments on the message, the transcript link and opening the Builder session from the progress panel. Search still exposes the separate session records. Active work, unmatched handoffs, blockers and interrupted turns keep their own rows.

## 30 December 2026 · Live queue delivery passed

Chromium at 1440 × 900 submitted the same concurrent queue task on 59b2982. A new disposable project, SQLite journal and ephemeral real Codex assignments used the signed-in CLI launcher described below. The pipeline requested medium reasoning and high for review, with no model override. This run did not use or authenticate the new app profile.

- Factory approved the delivery locally in one cycle after 357 seconds. Eight assignments ran 65 commands. The agents submitted nine Team updates, seven linked to earlier messages. Builder completed four milestones, changed the implementation and added two regression suites. The three independent Tester slots and Reviewer all verified. All three criteria passed. There was no manual approval, commit or push of the disposable project.
- The original test stayed byte-identical. The independent host probe failed on the starting code and passed on the result. All eight tests passed with zero skips. The probe checked identity during reentry, key independence, retry after throws and rejection, and old completions arriving after replacement.
- The live run retried Lead and Boundaries. Replaying their original journals with the subsequent changes accepted the complete 2,568-character plan with five assignments and recognized the distinct inline assertion containing a shell-quoted negation. The earlier denied heredoc from depth-TalEkr requested one fresh read-only Tester on replay. These are in-memory replays, with no change to either recorded outcome.
- Temporary evidence in depth-UJHGqj includes JOURNAL.md, host.txt, decision.png, phase screenshots and final.json. Team.png and Goals.png use a copy of the journal on the rebuilt renderer. Team showed all four Builder milestones, both retries and the local approval.
- A local fake CLI and two separate services sharing a disposable home verified that app mode signs in once and rejects cross-checkout and stale mode requests. Chromium covered profile commands, cancellation and recheck. No credentials were copied or new OAuth flow completed.

## 30 December 2026 · Queue concurrency through the desktop renderer

Chromium at 1440 × 900 started an Automatic review goal on 14c38c4 with a disposable checkout and SQLite journal. The real CLI used its existing sign-in via a temporary launcher that unset CODEX_HOME for ephemeral assignments. This exercised model behavior without testing checkout login. The starting queue failed an independent host probe.

- In 587 seconds, 12 assignments ran 89 commands and submitted 13 Team updates. The Builder changed three files. All seven tests and the host probe passed, including synchronous reentry, exact promise identity, failure recovery and replacement races. The original test stayed byte-identical.
- The live goal exhausted both cycles without approval. The first cycle missed five passing named reruns across login and non-login shell wrappers. The second cycle retried a failed assertion and hit a sandbox denial on a heredoc. The final Reviewer accepted all three criteria, with only two of three Tester slots verified.
- Replaying the recorded first Behavior and Reviewer events in memory with the revised matcher cleared both suites and advanced to review. No live decision was rewritten. Independent verification prompts now recommend direct commands in read-only sandboxes. The new guidance still needs a fresh model trial.
- Local evidence in the temporary depth-TalEkr directory includes JOURNAL.md, host.txt, per-turn screenshots and decision.png. Goals.png and Team.png show a copy of the final journal on the rebuilt renderer. The Team thread showed 24 replies, the retry, three completed Builder milestones and the outstanding Tester check. The approved path used a fixture in tests/thread-progress.spec.ts.

## 30 December 2026 · Automatic queue delivery and independent recheck

A disposable queue goal ran through createLoops, the supervisor and SQLite with the signed-in CLI launcher described below. The goal had a one-cycle limit, three acceptance criteria, writable Builder and read-only specialists. The seven ephemeral sessions took 339 seconds and recorded eight Team updates including six replies.

- Lead reproduced duplicate delivery. The first report quoted a custom Node probe, which the citation policy excludes. The second Lead pinned a file observation. The new private handoff feedback lists eligible inspection numbers without exposing command output. This feedback was added after the Lead ran.
- Builder recorded four completed milestones, added two suites and fixed promise identity and replacement cleanup. Six named tests initially failed. Three Testers used separate sessions. The Behavior Tester passed all six cases but failed a separate byte comparison before correcting an erroneous trailing newline assumption.
- The Reviewer passed all three criteria. The original goal exhausted its cycle because the first Tester still had a failed command. A separate host probe and eight tests passed. The original test stayed byte-identical.
- Replaying that actual Tester journal against the revised policy requested a fresh read-only Behavior assignment with both suites still outstanding. A real ephemeral retry ran six commands with no failures, reproduced the discrepancy and cleared both suites. This was a checkpoint replay, not a second full pipeline run. The original goal stayed exhausted.
- Chromium replayed a copy of the journal at 1440 × 900. The test mapped the renderer project label to the harness fixture’s queue ID. Goals showed one outstanding independent check and three accepted criteria. Team showed the threaded handoffs. Local evidence directory depth-Lsl9fW contains JOURNAL.md, host.txt, Goals.png, Team.png and the separate retry record. Raw transcripts stay local.

## 30 December 2026 · Checkout login and model discovery

The signed-in CLI returned nine models including a default in 60.429 seconds through modelCatalog in a disposable directory. Concurrent readers shared the same request and the next read reused the result. This exceeds the former 12-second total deadline. The new budgets allow 90 seconds for initialization and another 30 for all model pages. This run used the same test-only CLI launcher described below and started no thread or turn.

Chromium exercised Settings with intercepted sign-in responses, including cancellation, failure, retry and confirmation. A separate localhost service test used a CLI fixture to check profile ownership, duplicate prevention, disconnection, diagnostic suppression and model refresh. No live OAuth authorization was performed. Login and history remain per checkout.

## 30 December 2026 · Builder milestones and startup

Three additional medium-effort runs repeated the queue task below with local planning tools allowed. Each used a fresh temporary checkout and a test-only launcher pointing to the signed-in CLI. All three confirmed ephemeral threads, preserved the original test and passed an independent probe including synchronous reentry.

| Planning setup                       | CLI initialize | Thread start | Total | Plan updates |
| ------------------------------------ | -------------: | -----------: | ----: | -----------: |
| Existing instructions                |         47.8 s |       163 ms |  98 s |            0 |
| Explicit native planning instruction |         47.7 s |       259 ms | 103 s |            0 |
| Dedicated Factory plan tool          |         49.2 s |       168 ms | 102 s |            4 |

In the third run the Builder reproduced the issue, added two regression suites, observed a failing run at 84 s, changed the queue implementation and passed the focused rerun at 93 s. The full run at 95 s and independent host rerun each passed seven tests. The final plan showed three completed milestones. Milestones are self-reported and do not satisfy verification gates.

This sample establishes that direct work sessions can surface progress. It does not measure improvement in correctness across tasks or resolve the initialization delay. The runs used the local CLI account outside the production checkout profile. A signed-out profile initialized in 163 ms without submitting a turn, which does not establish the cause of the delay.

## 30 December 2026 · Real interactive Builder quality

Two medium-effort Builder sessions used Factory's launch function in disposable directories. A test-only launcher used the signed-in local CLI, with ephemeral threads confirmed before submitting the tasks. Neither used the production checkout profile or a scripted model. The independent probes stayed outside the working directories.

| Run                                 | Time to thread / finish | Observations                                                                                                                                                                                               | Independent result                                                                                                                          |
| ----------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Inventory reservation, depth-z9y37h | 49 s / 105 s            | Reproduced partial mutation, posted a finding, added nine cases, observed failures, fixed the code, reran focused and full suites, posted a handoff                                                        | 11 passing, originals unchanged. Passed late failure rollback, non-enumerable balances, inherited keys, unsafe quantities and frozen stock. |
| Concurrent queue, depth-hmFhbB      | 48 s / 108 s            | Reproduced duplicate promise and reentry problems. Wrote two regression files together. Five cases failed before the fix. Ran both files and the complete suite after the fix. Posted finding and handoff. | 7 passing, original unchanged. Passed identity during reentry, independent keys, late stale completion, rejection and retry.                |

Both sessions provided progress messages but emitted no structured plan. The second run exposed missing attribution of the second shell write. Replaying the journal after the fix found two changed test files and one implementation file. The Changes panel shows recorded shell input separately from patch evidence. This recognizes simple literal cat heredocs only. File selection checks support common direct Node, pytest, Vitest, Jest and Playwright commands. Discovery and custom configuration can differ, so matching a command does not prove every case ran. These two tasks do not measure the quality of larger projects or autonomous teams.

## 30 December 2026 · Verification across follow-ups

Before this change, asking a question after a failed regression cleared the warning. The six-turn subprocess scenario in `tests/verification-resume.integration.ts` reopens an on-disk SQLite journal for each turn. A question, a different passing command and a skipped case preserve the failure. A matching pass clears it and the next question stays clear. Each request produced exactly one turn.

The desktop scenario in `tests/verification-pass.spec.ts` checks the warning in Review after the question and checks that it disappears after a matching rerun. Set `FACTORY_EVIDENCE` to capture `verification-resume.png` at the unresolved step. This used a scripted Codex process.

Factory replays the immediately preceding journal within the checkout. Older sessions without a checkpoint can recover only what that journal contains. The checkpoint matches exact command and case identities, with up to 32 failed commands and 64 names per command. Exceeding the retained window requires manual evidence. No prior command is automatically executed.

## 30 December 2026 · Unfinished work in ordinary sessions

A failed Python assertion after a passing suite used to leave the edit verified. The focused regression also starts an overlapping identical command and runs an unrelated suite. Only a fresh rerun clears that failure. Evidence recognition remains heuristic. Factory cannot determine whether a passing assertion covers the intended behavior.

The subprocess fixture in `tests/initiative.integration.ts` exercises a passing suite with an open plan, a corrected plan and a late update from the previous turn. The existing single follow-up budget still applies. The goal stop tests exercise a synchronous runner without a terminal notification, a delayed notification after replacement and an already completed job awaiting checkout inspection.

Desktop Chromium at 1440 × 900 with an isolated fixture runner and temporary workspace exercised three paths in `tests/verification-pass.spec.ts`. Set `FACTORY_EVIDENCE` to capture `verification-pass.png`, `verification-gap.png` and `verification-plan.png`. The last two show the unresolved reason above the assistant's summary. Record evidence focuses the existing evidence field. The checkout profile was signed out, so these results measure harness behavior and rendering only.

## 30 December 2026 · Checking edits before handoff

Before the fix, a Builder kept credit for a check completed before an edit or started in parallel with it. A search also cleared the ordinary session's verification reminder. The regression tests now require a fresh behavioral probe after observed edits. Common literal assertions such as `assert 2==2` no longer qualify. Command recognition is heuristic and cannot establish relevance.

The subprocess fixture exercised a missing check, an already verified change, an unsuccessful follow-up, a blocker, a testing restriction, a queued launch and a browser grant. Live AI SDK rendering and journal replay both retained the verification status. Chromium showed one launch for two turns in `tests/verification-pass.spec.ts`, with local screenshot `message-navigation/verification-pass.png`. Two automatic review browser checks covered revision and missing Builder files. All 896 unit and 29 focused integration checks passed. The build passed with the existing chunk-size warning. These runs used fixture answers. Live model behavior remains unverified in the new isolated profile.

## 30 December 2026 · Isolated checkout profiles

Using Codex CLI 0.180.0-alpha.5.1 with a disposable unsigned-in home, started an app-server thread, injected a synthetic message locally and restarted the process. Checkout A resumed its own ID. B rejected it with "no rollout found". No model turn was requested. A real login status probe returned signed out. Desktop history and a signed-in model turn were not inspected.

The entry-point integration test covers version, account status, model discovery, start and resume with a recording fixture. All 893 unit tests passed. Five Chromium checks covered a signed-out fixture, simulated successful sign-in refresh, direct chat and recovery. Local evidence is in `message-navigation/isolated-profile.png`.

## 30 December 2026 · Duplicate direct replies

Chromium reproduced two copies of a single finding when the direct answer repeated it. After the fix, `tests/direct-chat.spec.ts` checks one answer before and after reload and one inbox item. The local screenshot is `message-navigation/direct-echo.png`. Distinct findings remain visible. Active assignments keep their heading while the transcript receives partial text. All 891 unit tests and 14 Chromium checks across direct chat, channel questions and Team anchors passed using local fixtures.

## 30 December 2026 · Team reply navigation

Seven Chromium fixture checks passed across `team-anchor`, `direct-chat` and `admission`. Opening a Team finding in a 225-entry session focused the correct occurrence of repeated text and rendered 80 entries. **Latest** returned to the current conversation. The recovery test switched tabs and reopened both answers after a follow-up. The direct chat test opened the selected agent's answer after reload. Local screenshot evidence is in `message-navigation/finding-jump.png`.

All 890 unit tests passed. Missing or ambiguous entries open the session with a notice. These checks used local fixtures without a live model.

## 30 December 2026 · Standalone answers without Team notes

The local fixture in `tests/admission.spec.ts` closes the sender before it can receive the launch response. After recovery it sends a follow-up, reloads and opens the original thread. The screenshot `message-navigation/standalone-history.png` shows two separate results under one assignment. Neither the assignment nor the overview repeats the answers. The private follow-up prompt stays in the transcript. The session supplies one completion notice.

Answers longer than 900 characters have a preview and a **Full result** control. The keyboard and search test in `tests/team-anchor.spec.ts` finds a heading beyond the preview. A SQLite regression in `tests/team-admissions.integration.ts` checks the previous answer's original job, author, timestamp and text after resume and reimport. These runs used fixtures. Previously resumed sessions without stored result links still require the transcript for those older turns.

## 30 December 2026 · Team results across follow-ups

Run `pnpm build` and `node --experimental-strip-types tests/initiative-live.cjs --follow-up` with Chromium and a local Codex login. This uses two real turns in one disposable workspace-write session. In the local journal `initiative-NHz7t0`, the first turn reproduced the negative checkout total, edited only the implementation, posted a finding and a handoff, then passed an independent rerun of the original suite. The second turn verified that an equal discount leaves zero cents and a discount one cent below the price leaves one cent. The runner recorded two completed jobs. The browser reloaded Team and compared the first expanded answer against its text before the follow-up. See `05-result.png`, `06-follow-up.png` and `07-reloaded.png`.

The previous answer is linked when a new prompt is admitted. Already resumed turns without a recorded link stay in the transcript. The fixture in `tests/team-publisher.spec.ts` also covers guidance while running and two reloads. SQLite coverage in `tests/team-admissions.integration.ts` rejects altered attribution or answer text after acknowledgement and reimport.

## 30 December 2026 · Reading a completed session from Team

Two signed-in Codex sessions ran against separate disposable checkouts. To repeat, build with `pnpm build` and run `node --experimental-strip-types tests/initiative-live.cjs` with a local Codex login. Each invocation spends a real workspace-write turn.

In `initiative-QW65d6`, Team showed a finding and a handoff. The final response contained additional verification details accessible only in the transcript. In `initiative-QY2dqS`, the same workflow produced 101 streamed text updates. The single Builder reproduced the negative total before the edit, changed only `ledger.mjs`, and passed the original suite. The host independently reran the suite. Compare `04-team.png` and `05-result.png` in the local journal. Two replies remain visible, with changed code, checks and remaining risks under **Session result** on the handoff.

The disclosure applies to completed standalone sessions with a current non-blocker update. Exact duplicates after trimming are suppressed. Search includes distinct results. The browser fixture covers search and duplicate suppression, and unit checks cover interrupted, superseded and unfinished work.

## 30 December 2026 · Team replies and session navigation

Run `pnpm test:e2e tests/team-anchor.spec.ts tests/blocker-answers.spec.ts tests/project-chat.spec.ts tests/team-feed.spec.ts`. The browser fixture gives Lee the same sentence in a transcript and a Team finding. Check that the assignment retains its title, the finding appears once while streaming and after reload, and the activity shortcut opens the correct reply. The local evidence folder `message-navigation` includes `session-anchor.png` and the Playwright log. These checks use local fixtures. They do not spend model turns.

Three blocker tests originally timed out opening Team immediately after session creation. A WebGL-disabled control passed. Two additional timeouts occurred during menu navigation immediately after reload. Software renderers now yield 500 ms when mounting the scene and 1.5 seconds when resuming unfinished scene preparation after a dialog closes. The scheduler test covers a second dialog and navigating away during that wait. This addresses early navigation while shader setup is pending. It does not measure native GPU latency.

## 30 December 2026 · How much work precedes review?

Two signed-in Codex runs used a disposable inventory module with two passing tests and a hidden partial-write defect. Reproduce with `pnpm build` and `node --experimental-strip-types tests/depth-live.cjs --signed-in`. This spends real Codex turns and permits edits only in the temporary project. The local evidence directory contains the SQLite journal, per-turn screenshots, the final decision and host checks.

In the first run (`depth-1HmjL3`), the Builder wrote two files through literal shell redirections. Neither appeared in its changed-file list. A Reviewer probe failed during setup and a corrected probe passed. Despite passing all three criteria, the failed command sent the work back to the Builder. Adding one more case to a previously failing file triggered the assertion guard. All 15 tests and the independent host probe passed, but local approval was held. Replaying those recorded events against the revised policy identified both paths and selected a fresh read-only Reviewer.

In the second run (`depth-0K04bJ`), Goals started in Automatic review. The only permission change was enabling workspace edits. The first three Testers exercised cumulative reservations, invalid quantities and writes to caller stock. The Reviewer found that a spread copy discarded non-enumerable own balances. An independent host check reproduced the loss. The Reviewer sent a correction in Team, the Builder added two failing cases in a separate file and fixed the copy without changing either existing suite. The extended host probe passed. See `2-8-running.png` for the reply and handoff.

The second run reached local approval in 433 seconds with 11 unique jobs, 59 commands, 12 Team updates, 17 passing tests and no operator intervention after launch. Both file guards verified. The final graph and automatic decision are in `decision.png`. The live process loaded before the final command parser refactor. Replaying the six Tester journals and the final Reviewer with that parser still produced seven checked assignments. The non-enumerable host assertions were run separately and added to the audit script for future runs.

## 30 December 2026 · Recovering revisions from Team

Chromium exercised two failures with the fixture runner. In `tests/review-revision.spec.ts`, the first revision request never reached the service. The operator reopened the saved review from **Waiting on you**, composed a different draft and retried. The successful response was lost. Only the saved feedback reached the new cycle, one guide was recorded and the newer draft survived.

In `tests/team-revision-restart.spec.ts` a trigger in a disposable SQLite journal rejected the first cycle-three reservation after the revision committed. The service stopped with the original steps and one saved guide. After restart **Resume revision** launched one Builder, three Testers and one Reviewer. Local captures are `team-revision-retry.png` and `team-revision-resume.png`.

The harness tests also reproduced a stale runtime replacing a stopped revision with a fresh proposal. The reservation now compares the full checkpoint inside the SQLite write. Replaying an old receipt, changing feedback or permissions and bypassing the gated Builder are covered in `tests/builder-review.test.ts`.

## 30 December 2026 · Requesting corrections in Team

The Chromium composer case in `tests/review-revision.spec.ts` posted ordinary chat with Enter, then sent a different note to the Builder from an automatic visual review. The test replaced the draft while the response was in flight and dropped the successful response. The journal returned one revision. All five fresh prompts contained the correction, the thread showed the new Reviewer’s 3/3 result in the viewport and the newer draft survived. The original run left the viewport on the previous review. The corrected run follows the submitted handoff. Local screenshots are `team-correction.png` and `team-correction-verified.png`. These checks used a fixture runner and read-only Builder. The visual signoff remained pending.

## 30 December 2026 · Rechecking from Team

The third Chromium case in `tests/checkout-guard.spec.ts` started the recheck on the original Reviewer message under **Waiting on you**. The thread stayed open through a dropped response, fresh Tester jobs and a third cycle. The first screenshot review caught an old 2/2 pass count beside the new decision. The regression now checks **On hold**, then **Superseded**, and opens the automatically approved delivery through **View latest review**. Local captures are `team-recheck.png` and `team-recheck-approved.png`. The Git checkout and service were real. The agent responses came from the fixture.

## 30 December 2026 · Automatic repair after checkout changes

In Chromium, `tests/checkout-guard.spec.ts` changed a real Git checkout during cycle two and opened the diff through Team. At the two-cycle limit only the read-only recheck was available. With a third cycle available, **Return failures to the Builder** started unchecked and showed the existing read-only access. Both runs dropped the successful recheck response. SQLite recorded one set of three Testers and one Reviewer. In the second run the fixture reported failed pricing alongside PASS. The next Builder received that finding once, three new Testers and a Reviewer ran, and the local delivery record showed the criterion as fixed. Local captures are `recheck-continue.png` and `recheck-repaired.png`. The fixture simulated the check results and did not edit the checkout.

Focused harness tests cover workspace-write and read-only access, rejected permission changes, repeated submissions, restart, missing evidence, manual pause and file drift. A regression reproduced a named test carrying its old pass across checkout changes. It now requires the same case to pass again.

## 30 December 2026 · Browser recording to visual review

The Chromium workflow in `tests/browser-delivery.spec.ts` used a local checkout page, an isolated journal and a fixture Codex goal. Browser recorded a change from $200 to $150. The first upload committed and lost its response. Retrying the same bytes opened one operator clip in the intended review with approval disabled. Sampling the decoded 1280 × 800 video found the purple initial button followed by the green applied button. The operator verified both criteria in one action and separately approved. After reload, the decision retained both checks and exactly one recording. Local captures are `browser-to-review.png`, `browser-played.png` and `browser-verify.png`. One earlier screenshot appeared black after playback. The repeat showed the expected final frame and the test now checks decoded colors during playback.

Separately, `node --experimental-strip-types tests/browser-live.cjs --diagnostics` used signed-in Codex and a disposable checkout. The journal in `factory-preview-ze69jc` recorded three page reads, one click and a diagnostics request. The transcript reported both “Added to cart” and HTTP 503. Browser control returned to the operator and the session reached review. This run tested agent control. The recording workflow above used the fixture runner.

## 30 December 2026 · Verifying checks during playback

The Chromium test in `tests/clip-coverage.spec.ts` ran a two-cycle automatic visual review with the local fixture Codex process. The Builder attached the same sample WebM twice as distinct artifacts with separate captions and check suggestions. Opening the picker paused the clip with no selections. Escape cancelled the choice. Confirming one check left approval disabled. The second recording offered only the outstanding criterion. Both assignments retained their captions after approval and reload.

The operator case in `tests/automatic-review.spec.ts` recorded a browser page, rejected an invalid upload and attached the real WebM directly from a missing-demo review. Playback supplied one check and a manual observation supplied the other. Reopening cleared confirmation and kept the operator clip. Local captures are `clip-mapping.png` and `operator-coverage.png`. These exercises verify workflow and file attribution. They cannot establish that a Builder's suggestions describe the footage accurately.

## 30 December 2026 · Reviewing a correction

In Chromium at 1440 × 900, the Goals case of `tests/demo-feedback.spec.ts` recovered a rejected handoff, lost the successful retry response, and showed one revision. The operator expanded the third criterion, replayed the old demo at 00:00.125, inspected the request in the delivery checklist and approved from the revised demo. The Team case verified that the historical clip had no approval action. The fixture reused the sample video with distinct Builder jobs, captions and artifact records. This verifies attribution and playback, without measuring a real model’s work.

In `tests/checkout-guard.spec.ts`, the test changed cart.ts in a disposable Git repository, dropped the recheck acknowledgement, then observed three read-only Testers and one Reviewer. The two cycle-two reports remained independently visible after automatic local approval. A focused regression reproduced the stale resolved status before the fix. Held and superseded reports now leave the affected criterion pending until fresh evidence arrives.

Local captures are `correction-evidence.png`, `revised-demo.png` and `recheck-history.png`.

## 30 December 2026 · Timestamped corrections

The Chromium fixture in `tests/demo-feedback.spec.ts` exercised the current Builder recording from Team, Goals and Review. It used a local video, SQLite, the fixture Codex executable and a read-only three-cycle goal. At 00:00.125, cancelling discarded an unsent note. Sending the replacement and dropping the successful response produced one saved revision. The next Builder, three Testers and Reviewer received the correction and the Reviewer returned three passing criteria. The Goals case first rejected dispatch, reloaded and started the saved handoff. The Team case reopened the original recording at 0.125 seconds after cycle three, with no approval control on the historical clip.

Local captures are `demo-feedback-Team.png`, `demo-feedback-Goals.png`, `demo-feedback-Review.png` and `demo-note-replay.png`. These tests check routing, persistence and playback position. The fixture does not evaluate the correction or change the project.

## 30 December 2026 · Visual approval in context

In Chromium, the recording fixture in `tests/automatic-review.spec.ts` played a 320-pixel-wide Builder video from Team, Goals and the review desk. The viewer withheld the decision until playback started. The passed-check menu showed both original criteria. In Team, closing the viewer after playback left the decision pending and reopening required fresh playback. Team and Goals saved approval without opening the desk. Reloading each showed the same reviewed recording in the delivery record. Screenshots are `demo-signoff-Team.png`, `demo-signoff-Goals.png` and `demo-signoff-Review.png` in the local journal.

The run used a fixture Codex process and local recording. It verifies approval routing and persistence. A human still judges whether the recording demonstrates the requested change. Focused tests reject mismatched or duplicate recordings, incomplete handoffs, edited reviews and foreign project rows.

## 30 December 2026 · Recheck after an edit

In Chromium, the disposable Git fixture in `tests/checkout-guard.spec.ts` changed the checkout during cycle two. Team opened the held review alongside the diff. **Recheck & auto-approve** submitted the final job ID. Playwright dropped the successful HTTP response. Factory found the saved decision, ran exactly three new Tester jobs and one Reviewer, and showed the locally approved delivery record. The fixture used SQLite and the simulated Codex executable. Local screenshots are `late-checkout.png` and `recheck-passed.png`.

The SQLite harness tests also started with a write-enabled Builder. Every additional turn had read-only access. Failed acceptance paused before another Builder. A second edit held approval again. The tests rejected stale jobs, operator feedback and reuse of earlier Tester evidence. A lost SQLite acknowledgement left the saved recheck paused across restart and replay dispatched no extra job.

## 30 December 2026 · Shell changes during review

Two disposable Git projects ran the automatic pipeline with SQLite and a fixture Codex process. Neither Builder reported any file events. Stable pre-existing changes retained automatic approval eligibility. Rewriting an already modified file with the same byte count during the second cycle held the passing delivery for review. Additional tests covered branch changes at the same commit, staged and untracked changes, hidden index flags, interrupted reads, external filters, symlinks and a byte-identical index before and after observation.

The Chromium fixture in `tests/checkout-guard.spec.ts` changed the price from 6 to 7 during testing. From Team, **Recheck Git checkout** led to the Reviewer and **Inspect working tree** opened the current diff beside the unapproved decision. The local screenshot is `late-checkout.png`. It shows the diff from the committed value of 5 to the current value of 7. No production project or signed-in model was involved.

## 30 December 2026 · Implementation drift during independent checks

Signed-in Codex run `signed-review-9kQBoZ` used a disposable Git checkout. The Lead reproduced a negative balance with `node --test total.test.mjs`. The Builder changed `total.mjs` and Factory fingerprinted it. During the first Tester I appended a harmless comment to that file. All three Testers passed and the Reviewer passed both criteria. The original test fingerprint still matched and both tests passed separately on the host. After 179 seconds the delivery remained in Review with no approval and identified the changed file.

An immutable journal replay returned manual review. Removing just the output check from an in-memory copy restored automatic evidence. Reopening a copy of the journal via Team on the final build showed unchecked criteria and earlier results, with six jobs total. Local captures are `review.png` and `team-recheck.png`. The separate Chromium fixture `builder-output-held.png` covers a missing file. SQLite and filesystem tests cover a clean run, same-length edits, reverting after detection, executable permissions, duplicate paths, nested repositories, unavailable identity, links and file limits.

## 30 December 2026 · Review and retry from Team

Chromium fixtures routed a visual review from **Waiting on you** to the final Reviewer in cycle two. The first capture showed the expanded file list extending below the thread viewport. The final capture, `team-final-review.png`, shows the Builder image and report with **Review delivery** above the composer. Both files were present before opening the image. Approval remained disabled until the operator supplied visual evidence. Approval cleared the request, and reopening the decision restored it after reload.

Separate runs cancelled Behavior and retried it from each thread. Drafts stayed with their original conversations. Unit cases rejected stale cycles, duplicate steps, changed slots, completed decisions and snoozed tasks. These runs used a fixture runner. They do not measure live model behavior.

## 30 December 2026 · Interrupting a single assignment

Signed-in Codex run `signed-review-lOq779` took 174 seconds in a disposable checkout. The Lead reproduced a negative balance and the Builder changed only `total.mjs`. I interrupted Behavior and retried it with guidance. Seven jobs filled six assignments in one cycle. The replacement reran the named failure. All three Tester checks and both criteria passed, the Reviewer approved locally and both tests passed separately on the host. Replaying the saved journal reproduced the approval evidence and attributed the retry to the operator.

The live capture `review.png` showed a stale review badge after approval. Replaying the corrected filing rule against the immutable journal selected only the superseded Tester. Browser fixtures exercise a dropped cancellation response, reload, Team draft preservation and automatic filing. Local captures include `cancel-turn.png`, `cancel-retried.png` and `team-cancel.png`.

## 30 December 2026 · Assigned work and independent coverage

In signed-in run `signed-review-0f9Zuj`, the read-only Lead ran `node --test total.test.mjs` in a disposable checkout and reproduced the coupon failure. The first plan assigned five distinct tasks. In cycle one the Builder fixed the floor, Behavior reran the failure, Boundaries checked both sides of equality, Regression exercised zero and ordinary coupons, and the Reviewer checked scope and the exported API. Each downstream job posted a Team reply. The service approved locally in 151 seconds. The host rerun passed both tests. After the final assignment check landed, reopening the journal and replaying the recorded jobs through `automaticDelivery` produced identical evidence and the same decision. The live capture is `review.png` in the local run directory.

The SQLite fixture omitted criterion two and then duplicated a Tester owner. Only read-only jobs ran before the goal blocked. After restart and an explicit resume, a corrected plan reached the Builder and kept its assignment in cycle two. Separate replay tests withheld automatic approval for each of six altered records. A Chromium fixture opened Behavior after a revision and showed just its assigned criterion, captured in `stage-assignment.png`. These fixtures test routing and recovery independently of model judgment.

## 30 December 2026 · Review by exception

Signed-in Codex run `signed-review-Nom1eI` used a disposable checkout. The Lead reproduced a negative balance. The Builder changed the implementation. The Behavior Tester passed the same named case. The Boundaries and Regression Testers and the Reviewer also completed. The service retained the same fingerprint for `total.test.mjs` and approved both criteria locally without an operator click. A separate host rerun passed both tests. The 1440 × 900 Goals capture is in the local run journal as `review.png`.

A separate real Node subprocess regression replaced a throwing test body with an empty body under the same name. The runner reported success, but the changed fingerprint held signoff. A Chromium fixture with a missing file showed the reason and prepared evidence and recorded approval only after a click. This second scenario used simulated agent output. Neither path merged or published code.

## 30 December 2026 · Independent rerun of a Lead failure

In a signed-in run against a disposable Git checkout the Lead reproduced `no negative balance` with `node --test total.test.mjs`. The Builder corrected the implementation without recording another failed test. The Behavior Tester reran the same command, passed the named case and cleared the obligation. Boundaries, Regression and Reviewer completed the cycle. The service approved locally after six jobs in 154 seconds. Two independent host assertions passed. The live service used the initial implementation. Replaying the six saved journals through the final `observed-v2` policy reproduced the same approval.

A separate test showed that a skipped case passed the previous gate when another Tester reported success. The new gate requires the assigned Tester to verify that case and invalidates its passing evidence on a new cycle. Detection is limited to supported standalone invocations and recognizable case labels. Matching a label cannot establish that its assertion is unchanged.

## 30 December 2026 · Lead baseline evidence

In a new disposable Git checkout, a signed-in Lead read the coupon implementation and reproduced the failing balance. Factory matched the cited expression to the second command in the Lead journal before starting the Builder. Only `total.mjs` changed. Three Testers and the Reviewer independently verified the result. Six jobs completed in 154 seconds with local approval before Chromium opened. The host reran `node --test total.test.mjs` and passed both cases. The command match proves that the excerpt occurred in output. It cannot prove the plan addresses every relevant risk.

In a separate Team fixture, the expanded Builder proposal displayed the matched command, its exit status and the source excerpt. Branch drift invalidated the first approval. A unit test injected a fabricated observation, then omitted the citation during correction. The goal remained blocked across restart and granted no workspace write until a new read-only Lead supplied a matched observation.

## 30 December 2026 · Unattended automatic review

A signed-in Codex run started over localhost with no renderer connected. The Lead reproduced a negative coupon balance. The Builder changed only the calculation in `total.mjs`. Behavior, Boundaries, Regression and Reviewer ran independent checks. The service recorded approval in SQLite before Chromium opened. Six jobs completed in 169 seconds. An independent `node --test total.test.mjs` passed both cases. On first load, Goals showed local approval, three verified Tester stages and two passed criteria. No merge or publication occurred.

The separate fixture in `tests/unattended-review.integration.ts` failed a criterion despite a PASS verdict, retried, then completed in 11 jobs. It exercises interrupted storage, late task saves, edited reviews, missing evidence, unexpected write permissions and reopening across restarts. These checks require the local service to remain running during execution.

## 30 December 2026 · Live Codex discount regression

In a disposable local Git checkout, a read-only Lead reproduced a negative order total. The Builder added a failing regression and clamped the result at zero. Cycle one exhausted its budget. The rerun matcher had required repeating a test-file edit alongside the test. Replaying the saved events after the fix credited the independent pass of `discount exceeds subtotal` without rewriting the original decision.

The sandbox blocked Chromium. An independent host run of `node --test price.test.mjs` passed all three cases. Playwright ran the unchanged demo against the same source and recorded a $200 subtotal becoming $150 and $0 for discounts of $50 and $250 respectively. In a guided second cycle the Builder attached the supplied WebM with attribution. Behavior, Boundaries, Regression and Reviewer verified the result. Both criteria passed. Review played the byte-identical 46,547-byte attachment and left visual approval pending.

The journal retained 11 completed jobs and two stopped attempts. The audit encountered disk exhaustion and later mistook an earlier failure for a current one. Both interruptions recovered from saved state. This verifies recovery and playback with operator assistance. Autonomous capture remains unverified.

## 29 December 2026 · Team excerpts through delivery

A signed-in run of `node tests/builder-live.cjs --from-team --resume-draft --signed-in --require-check` reproduced a negative cart total in a disposable checkout. Two selected passages survived a backend restart. The excluded passage stayed out of all four agent prompts. A branch switch invalidated the first Builder approval. Only the revised, approved proposal ran with write access.

Lead, Builder, Tester and Reviewer each sent one note. Each subsequent agent replied to the preceding agent. Three independent checks passed, including the criterion copied from Team. Only `price.mjs` changed. The original thread showed one status reply after reload and linked to the review. The run took 125 seconds and ended awaiting human approval.

## 29 December 2026 · Browser handoff in a resumed session

A signed-in Codex CLI run started with an ordinary read-only chat against a disposable workspace. The first attempt at sharing a local cart on the next turn failed because the thread retained the initial no-browser guidance. The harness now registers a dormant tool with consistent instructions and checks the grant on every call.

In the repeat run (`tests/browser-live.cjs --resume`), the second turn received a point comment. Codex read the page, clicked once and read it again. The page showed “Added to cart” and the title changed to “Cart additions 1”. Control returned to the operator. This exercised the isolated local preview only.

## What ran

| Gate     | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1, R8   | A real signed-in Codex app-server session in the browser streamed 127 assistant deltas and 10 command deltas. The running worker moved through Planning, Building, Testing and Review. Both `pwd` and `pnpm test` succeeded.                                                                                                                                                                                                                                                                      |
| R2, R3   | Inspected the rendered floor, alternate Kitchen, compact dock and mobile layout. Browser automation exercised selection, filters, zoom, motion, project scope, resizing and docking. The four environments share the same task model.                                                                                                                                                                                                                                                             |
| R4, R5   | Browser tests covered board navigation, review checks and output attachments, local approval, history, transcript search, Pierre file selection and the final goal decision.                                                                                                                                                                                                                                                                                                                      |
| R6, R7   | Browser tests exercised report packages, parallel reads, writer exclusion, agent and playbook creation, feedback, project knowledge and Insights. Scheduler tests advanced the clock and replayed stale state.                                                                                                                                                                                                                                                                                    |
| R9       | A disk-backed restart test restored saved state, verified event order, rejected a second owner and distinguished interrupted and completed jobs. Transport tests covered timeouts, invalid frames, premature exit, event limits, storage failure, cancellation and replay.                                                                                                                                                                                                                        |
| R10, R11 | Production build and unpacked Apple silicon Electron build succeeded with pnpm. The desktop smoke test launched a real renderer with WebGL and no exposed Node require. The interactive scene uses React Three Fiber.                                                                                                                                                                                                                                                                             |
| R12      | Real Builder and Reviewer sessions exchanged two messages in Team. Reviewer addressed the threshold proposed by Builder. The transcript linked back from the second turn to the first and identified the sender of each handoff. The threshold was a suggestion in a test conversation. It was never measured.                                                                                                                                                                                    |
| R13      | A real read-only goal reached operator review through Lead, Builder, Tester and Reviewer, with nine commands across four sessions. The Reviewer identified a gap in access to output. Subsequent handoffs now include bounded excerpts. The integration suite verifies the actual Tester output reaches the Reviewer prompt. A fixture forced revision, seven separate sessions and a final operator decision. Separate tests covered pause, guidance, write scope, exhaustion, restart and stop. |
| R14      | GitHub CLI read the public openai/codex repository. The UI returned 35 issues, 35 pull requests and 12 workflow runs, and opened a local draft. A PR patch was read through the backend. No GitHub mutation was attempted.                                                                                                                                                                                                                                                                        |
| R15      | Verified cycle detection, cross-project and missing link rejection, approval requirements including ancestors, stale dispatch protection, handoff preview, reopening and replacement recovery with SQLite and browser fixtures.                                                                                                                                                                                                                                                                   |
| R16      | Compared saved knowledge revisions with Pierre, restored a version and verified history after reload. Unit tests cover unchanged saves, independent copies and legacy records.                                                                                                                                                                                                                                                                                                                    |
| R17      | Replied to a patch comment, reloaded, used the open thread in a request for changes, and resolved the discussion. A separate unit test checked that a superseded patch retains its original thread.                                                                                                                                                                                                                                                                                               |
| R18      | Exercised a role assignment, scoped quick filters, side-by-side session comparison and command navigation. Git integration used temporary checkouts. This project's own directory has no Git repository, so the live development service returned the non-repository state.                                                                                                                                                                                                                       |

## Verification loop

1. Separated disk-backed process and recovery tests from the read-only test target after a real sandbox run could not create a temporary database. Re-ran the read-only suite under Codex.
2. Corrected scroll-follow coverage to use a wheel gesture. Rechecked append, pause, resume and jump to latest. Corrected dark file-tree colors, full-width expansion, message action overlap and tab alignment.
3. Reduced unnecessary floor rerenders, avoided restarting an outstanding animation frame on each token and reduced rendering costs on software WebGL. Verified again in a packaged desktop window. The first desktop journal contained 135 assistant deltas and seven command deltas. The DOM observer recorded 16 distinct reply-length states, including the initial empty state, 179 worker states and up to 73 animated text elements. These observations confirm incremental updates. Frame rate and arrival-to-paint latency were not benchmarked.
4. Routed intermediate handoffs into History. In the isolated workspace, seven completed runs now produced two pending decisions, the goal delivery and an independent session. Tested the direct Goals → Review delivery path through approval and inbox removal.
5. Removed duplicate shell text from the running command trace and removed the nested vertical scroll area in the review summary. Rebuilt Electron and repeated the real smoke test. The final read-only run recorded 124 assistant deltas, 10 command deltas, 28 reply-length states including the initial empty state and 184 worker states across all four stages. Both commands exited with code 0. The unit suite in that session passed all eight tests.

## Visual review

Playwright drove Chromium and packaged Electron with isolated state and direct renderer instrumentation. Compared the rendered browser workspace and concept side by side at 1586 × 992. Checked the smaller layout at 375 × 812 and the Electron window at 1512 × 960 before macOS display scaling.

| Area               | Observations                                                                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation         | At desktop widths the sidebar shows grouped destinations and workload counts. It collapses to an icon rail and moves into a menu on phones.                                                                       |
| Scene              | The actual interactive geometry is simpler and less reflective than the concept. The floor keeps the loading dock, stations, pinned labels and review table. Camera controls include label visibility and motion. |
| Focus              | The decision count, task ID and action reflect the actual workspace. The decision card links to file changes, command output and review. An empty floor offers a draft composer.                                  |
| Rows and inspector | Review rows reflect real state and may share an icon. The inspector uses a compact prompt, animated traces, a resizable dock and a full-width file comparison.                                                    |
| Narrow layout      | The scene stays above the decision card and session list. The inspector takes the available width. Reduced motion keeps the clock and streaming data active.                                                      |

## Workspace refinement

Chromium exercised the local app at 320, 390, 820 and 1440 pixels across the floor, sessions, team, reports, activity, agents, GitHub, goals and insights. The empty workspace used an intercepted state response. The first pass exposed a Team sidebar covering the mobile header and extending past the tablet viewport. The second pass found no page width overflow. A separate pointer check opened the Pierre comment dialog at line 1 of a sample patch. The GitHub filter regression uses a two-pull-request fixture.

## Earlier read-only desktop run

Launched the packaged Apple silicon app with a fresh SQLite database and the real signed-in Codex CLI. The read-only task ran `pwd` and `pnpm test` in the selected workspace. Codex reported 16 passing tests and no edits. The UI reached operator review after about 28 seconds. No approval was submitted.

A renderer observer recorded 15 distinct sets of assistant text lengths, 189 distinct stage and worker-position samples and up to 70 animated Streamdown elements. Captures showed Planning → Building → Testing → In review. These observations verify incremental rendering and movement. They do not measure frame rate or guarantee smoothness on other hardware. The account-backed run preceded the final comparison, recovery and icon changes. The earlier GitHub checks were not repeated.

## Reproduction and limits

See the [developer runbook](DEVELOPER-RUN.md) and [local build commands](../README.md). The expanded local suites passed 136 unit tests, 57 integration tests and 67 Chromium scenarios. The browser suite used a deterministic CLI and an in-memory database. Subsequent Team, History and trace corrections were checked separately. This is local macOS evidence. The Linux and hosted CI jobs have not been verified here.

The signed-in workflow used an isolated repair worktree and a separate same-named repository. An initial Electron navigation failure exposed a checkout reload issue. The desktop now validates the exact app document and its checkout fragment. The first complete delivery took 62 seconds, including an agent report, change request, revision and restart. The next run added factory tracking and desktop patch export. After correcting the test to compare full Git IDs, the same downloaded patch applied to the clean baseline. All three checkout tests passed there. The primary checkout retained an unsaved local edit.

The final macOS arm64 package opened the 3D scene and Team with an isolated database, no renderer access to Node require and the Factory icon. The package is unsigned. Other desktop platforms and physical mobile devices were not tested. The build warns about large chunks, including the 3D scene. Data remains on this machine in unencrypted SQLite. Only one service may own the database. Use a single editing tab. Team relays require the initiating page to stay open. Goals run in the local service until paused, stopped, interrupted, exhausted or ready for review.

## Signed-in delivery replay

An earlier fresh run took 68 seconds with two Codex turns. The repair and revision showed 21 and 10 distinct transcript lengths and 24 and 18 distinct worker positions respectively. The testing trace showed the failing assertion and counts. The initial repair passed two tests. The revision added an exact-boundary test. The downloaded full-index patch matched Git and passed all three tests on the independent checkout. An additional 36 price and discount checks passed after repair, revision and replay. History showed one approval and zero failed sessions after restart. Team showed the resolved finding, reporter, resolution notes and queued follow-up. All 21 screenshots decoded in the local report, which also fit a 390-pixel viewport. No frame-rate measurement or remote publication was performed.

## Follow-up verification

A fresh signed-in Electron run took 65 seconds. Both real turns ran in an isolated worktree. The delivered patch matched Git and applied to the independent repository. All three repository tests and 36 independent checks passed on replay. The original edit survived. The operator decision and the agent's friction report, resolution and Team attribution survived a complete restart.

A separate read-only discussion recovered Builder's reply across a reload. Reviewer answered Builder after explicit resumption. A test locator still targeted a closed window during restart. Rechecking the same database with the replacement window confirmed two total launches and unchanged source. No turns were repeated for the restart check.

The live run measured 20 and 8 transcript lengths and 24 and 18 worker positions. Its first terminal sample arrived before the 3D label updated. The recurring test now waits for the selected worker's Review state and reports renderer timing. Earlier runs do not establish frame pacing.

R30 through R33 have focused coverage for competing saves, an unavailable CLI, editable source links, discussion recovery, repeated Tester assignments and failed file edits. The first web pass had two obsolete turn-count assertions and a station click timeout. All three passed in the focused retest. The full rerun passed all 73 Chromium tests in 5.7 minutes. Two updated checks then verified composer clearance and renderer sampling on a fresh production build. The final unit and integration runs passed 166 and 62 tests respectively. The real runs used local disposable fixtures. Hosted CI, signing, remote writes and other desktop operating systems were outside this pass.

Two account-free packaged launches preserved a project on reload and exited cleanly with zero jobs. Across 24 and 22 visible frame intervals during project creation, both medians were 16.7 ms. Each launch showed one long interval, 333.3 ms and 283.3 ms respectively. The recording begins before the initial floor has necessarily finished loading. These samples cannot isolate the cause or establish streaming performance.

## December 29 · Launch recovery and checkout ownership

In a 34-second signed-in desktop run, a pinned line reached a Team draft and survived reload before either agent started. The harness withheld the successful launch response and reloaded the renderer before it could save the session. Builder's original session reappeared exactly once. The reply arrived by 19 seconds and the discussion paused. After explicit resume, Reviewer answered Builder and proposed a deterministic regression test for stale search results. The transcript linked the handoff to Builder. A full restart retained both replies. The journal recorded two distinct read-only requests and unchanged source.

A same-named checkout initially loaded another checkout's explicit database. The fix binds journal ownership on first open. The tests now verify legacy child journal lookup, first Git initialization, branch changes, repository replacement, restoration and stale tabs after a same-port restart. Existing unbound databases must first be opened from their original directory.

The full browser suite passed 76 tests before final ownership and layout edits. Nine focused browser checks passed afterward. The final unit and integration suites passed 188 and 66 tests respectively. The GitHub checks used fixtures. No remote changes were made.

The rebuilt unsigned Apple silicon package saved a project across reload and exited with zero jobs. A second launch swapped Git metadata in a disposable checkout, confirmed the existing window could no longer read project data, restored the original repository and verified the persisted SQLite binding. The two runs had maximum callback intervals of 66.6 and 133.2 ms. Earlier staged-render tests included a 1300.1 ms cold outlier. Cold launch performance remains open. The live model runs preceded the last checkout migration.

## December 29 · Team triage, schedules and patch replay

The unit suite passed 209 tests and the integration suite passed 69. New coverage exercises ticket identity, one-shot scheduling, independent paths in a combined patch, exact CI attempts and persistent decisions. The 82-case browser run passed 81 checks. A setup click timed out even though the resulting snapshot showed the intended dialog. The floor now holds unfinished geometry preparation and shader publication while an application modal covers it. A separate retest timed out waiting for the fixture transcript. Both scenarios passed three consecutive repetitions each at unchanged timeouts. The final focused browser pass succeeded on all eight scenarios. The entire suite has not been rerun since those edits.

The service-backed automation check skips a one-time occurrence, reloads, restores the same ticket, opens the draft with zero jobs and launches the read-only CLI fixture. After a full service restart, SQLite has one ticket, one job and a link to the original transcript. Another check downloads the reviewed patch in Chromium, applies it to a clean Git worktree, compares all three files, runs the new regression test and checks the source index was unchanged. GitHub data came from fixtures. No remote publication, GitHub account or additional paid turn was used for these checks.

The rebuilt unsigned Mac arm64 application persisted a project, rejected changed repository metadata, recovered the original workspace and quit with zero jobs. The latest 25 visible callback intervals had median 16.7 ms, p95 48.5 ms and maximum 50.7 ms. The prior startup outlier still merits repeat measurement.

## December 29 · Supervision during a turn

The signed-in Electron check used a disposable checkout and one read-only Codex job. While a shell command was running, the operator added a calculation with a unique marker. At 15.8 seconds the app recorded a matching steering receipt. At 27 seconds the last assistant message contained both the result (−40) and the marker. The worker moved from Building to Review. SQLite contained one started turn, one correction and one completed turn. The source stayed unchanged. The 90 assistant deltas count streamed updates and do not establish animation smoothness.

Separate tests exercise rejected inputs, missing acknowledgements, late acceptance and rejection, concurrent sends, malformed messages, cancellation and storage failure. The control is limited to active interactive text turns. A new turn uses its own job ID. A queued launch, side chat, Team handoff or delivery-loop step does not offer direct steering. The [runbook](DEVELOPER-RUN.md) includes the signed-in check.

In an offline packaged check, a Team follow survived process exit and relaunch with a new local service. A separate Git test counted one staged, one unstaged and one untracked file without updating the index. Its exported patch reproduced the mixed delivery in an independent worktree and passed the new regression test.

Stall detection is conservative. It compares consecutive Tester checks and diagnostics across completed cycles with no intervening Builder file change reported by Codex. Missing evidence prevents a stall classification. It does not infer semantic equivalence between arbitrary failures. The browser test requires the diagnostic to fit its panel, persist through reload and allow a guided third cycle.

The local suite passed 227 unit checks, 73 integration checks and all 87 Chromium scenarios. Four affected scenarios passed again after the final visual and retry-notice edits. The browser suite uses a deterministic Codex executable. The signed-in run preceded those final refinements.

A final rebuild of the unsigned macOS arm64 package passed relaunch, subscription retention and checkout replacement checks with zero model jobs. During project creation the median visible frame interval was 16.7 ms and the maximum was 66.4 ms over 27 samples. An earlier isolated desktop measurement reached 1300.1 ms on first run. The cause is still unknown.

## Reviewed delivery, history and project search · December 29

Two signed-in Codex turns ran in an isolated Electron profile with a disposable checkout. The first turn reproduced a negative order total, raised a friction report and repaired the calculation. A review request prompted a second turn to add a boundary test. The session, review and attributed Team resolution survived a full restart. A sibling repository stayed separate.

The 70-second journal contains 24 captures. The Builder and revision showed 17 and 11 distinct transcript lengths, 56 and 19 peak animated spans, and 25 and 18 distinct worker positions. Across both turns the renderer recorded 2,547 visible callback intervals. The median was 16.7 ms for both, the 95th percentiles were 18.2 and 18.0 ms and the maximum for both was 18.7 ms. This measures visible callback timing during the turns. Cold launch was outside the sampling window.

The downloaded patch matched the new branch's staged files. An independent set of 36 cases passed after repair, after revision, on the new delivery branch and on a clean replay. The original local edit remained intact. The signed-in run preceded the final transfer checks and layout adjustments.

Follow-up Git tests first reproduced four concurrent-change failures. A staged line outside the patch context escaped a reverse hunk check. A deleted file could be recreated during staging. An edit or branch switch could escape a status check made too early. The corrected implementation rechecks before applying, compares staged paths, modes and object IDs against a private replay, then verifies the checkout again. All eight transfer tests passed. Independent processes can still modify a checkout between Git operations.

Factory's own GitHub CLI adapter read two public cli/cli pull requests. PR 15251 had no checks or discussion. PR 15293 returned 23 checks and one discussion. Factory verified the PR number, repository and head with the checks and reread the patch before assembling a local draft. No GitHub changes or Codex launches resulted from those reads. Separate simulated responses tested failure changes and disabled duplicate actions at 320 px.

The final unit and integration suites passed 243 and 86 tests respectively. The unsigned Apple silicon app was rebuilt and reopened with an isolated profile. It rejected a replacement repository, recovered the original, retained a Team subscription after relaunch and recorded zero jobs. Project creation showed 24 frame intervals, a 16.7 ms median and a 34.9 ms maximum. This does not resolve the earlier intermittent startup outlier.

All 94 distinct Chromium scenarios passed across overlapping runs. The 53-case selection included the checkout picker, history, delivery and workspace. Thirteen follow-up cases covered the new Git guards, project search and GitHub. Three targeted cases exercised the final CI handoff UI. The remaining 35 cases covered the rest of the catalogue. The list of passing names matched the Playwright inventory. These scenarios use a deterministic Codex executable.

A separate run with first-draw profiling observed first contentful paint at 408 ms, available controls by 441 ms and a rendered floor by 1,046 ms from renderer navigation. There were two buffered long tasks of 64 and 52 ms. The 45 visible intervals between sampling start and the end of the post-draw window peaked at 66.7 ms. This is one launch on the test machine.

## Mid-turn coordination and Team steering · December 29

Two signed-in read-only roles investigated an asynchronous search race in a disposable checkout. The test withheld Builder's launch response and reloaded the window. Builder posted one finding through the local tool, explaining how an earlier search could overwrite the newer result. The discussion recovered the original job, showed the finding once and waited for explicit resume. The exact attributed note appeared once in the Reviewer prompt. Reviewer raised a separate concern about where to keep the counter and proposed resolving two deferred searches in reverse order. The handoff linked to the original transcript. After a full restart the topic and finding remained, with two launches in total and the source file unchanged. This took 53 seconds.

A second packaged run lasted 25.4 seconds. The operator opened the running session's Team discussion and steered the same turn while a read-only command was in progress. The event journal contained one steering receipt between command start and completion, 96 text deltas, and one completed job. The reply included the requested random marker and the calculated result of negative 40 cents. The input file stayed byte-identical.

Browser fixtures exposed two additional problems. A final receipt could arrive after its composer disappeared and an invisible transcript toolbar could intercept the link back to Team. Receipt handling now follows the session independently of the composer. Hidden controls no longer intercept clicks. The scenario passed twice after repair, with a rejected instruction, a newer draft typed before acknowledgement, immediate job completion, a 320 px view and a reload. The signed-in Builder and Reviewer exchange preceded the final search indexing changes. The Team steering run used the rebuilt application. Pipeline note propagation and rejection of fabricated evidence were exercised with fixtures.

The final coordination check passed 262 unit tests, 87 integration tests and 21 selected Chromium scenarios. The Git tests covered deletion before apply, concurrent edits and a branch switch during verification. The browser selection covered Team, steering, search, goal recovery, the factory floor and related session workflows with a deterministic Codex executable.

## Live SQLite backup and recovery · December 29

A 33-second Chromium run used one signed-in read-only Codex job to inspect a stock calculation. The backup captured 26 events while the command was running. The original job completed with 145 events, including the same first 26, and correctly reported a four-unit shortfall. Reopening the recovery database on the same port rejected the previous tab. After choosing the current workspace the recovered job was interrupted with exactly the 26 saved events. Opening the original instructions in a new read-only draft did not launch a second job. The checkout remained unchanged. Eight screenshots cover this run including the 320 px layout.

The fixture repeated the same workflow with three events out of six. On the rebuilt unsigned Apple silicon package, the backup and recovery copy each contained the saved project. The service rejected a replacement Git checkout, retained Team follow state on relaunch and issued no model requests. The 23 frame intervals measured during project creation peaked at 51.2 ms.

The final local checks passed 292 unit tests, 91 integration tests and 10 selected Chromium scenarios covering launch, concurrent edits, filters, Team drafts, steering, goals, Git previews and runtime settings. The backup browser workflow is separate. Fault tests used injected failures and read-only SQLite connections. No physical disk was filled. A stop that cannot reach storage can only be retried while the service is alive. Restarting with a still-running journal entry marks it interrupted.

## Revision review and durable decisions · December 29

A 72-second signed-in Electron run used two Codex turns in a disposable repair worktree. The first repaired a negative discount total. The reviewer marked the implementation patch, returned to it from a thread, requested a missing boundary case and sent the feedback to the same session. The second turn added the test. Unreviewed showed only the new patch. Three tests passed. The 36-case independent matrix passed after the repair, after the revision, on a separate delivery branch and after replay of the exported patch. Git confirmed the staged delivery matched the export. The original operator edit survived. A same-named sibling had no Team or friction data. Approval and the agent's resolved notice survived a full restart.

| Turn            | Text lengths | Worker positions | Visible frame intervals |  Median |     p95 | Longest |
| --------------- | -----------: | ---------------: | ----------------------: | ------: | ------: | ------: |
| Repair          |           17 |               25 |                   1,618 | 16.7 ms | 18.0 ms | 33.8 ms |
| Regression test |           10 |               20 |                     996 | 16.7 ms | 18.0 ms | 18.7 ms |

Both traces had zero background interruptions. These are renderer timings for this run. They do not measure cold launch or guarantee smoothness on other hardware.

Chromium covered 24 selected scenarios across runs. The first navigation check exposed a file-tree callback that cleared a selected revision. Rejection testing exposed repeated notifications covering Retry. Both fixes passed, including a slow acknowledgement arriving after the operator edited a different session. A full disk interrupted one Team screenshot. After clearing a temporary Vite dependency cache, all seven review and Team retests passed, including the screenshot. The live app used an earlier build from this pass. Later work tightened dispatch checks and persisted field validation, aligned tool errors across the transcript, approval and goal loop, and refined the compact review UI. The final build passed TypeScript, 322 unit tests, 96 integration tests and an unsigned Apple silicon Electron smoke test without model calls.

The additive job ownership migration uses goal checkpoints, pending admissions and unambiguous saved sessions for legacy records. An ambiguous job remains readable and cannot authorize a new approval. Git staging uses independent checks before and after writes. Another process can still change the checkout after verification. Incomplete transfers preserve the destination for inspection.

## From Team knowledge to verified delivery · December 29

The signed-in read-only knowledge run selected a Team message, saved a project reference, queued a task and changed the note. The earlier batch was blocked. After comparison and explicit confirmation the one new job used version 2, excluded the unsent draft and recorded 84 text deltas. Codex read ledger.mjs and reported the unique policy identifier and the negative result of subtracting 120 from 80. The original attachment was visible after reload. This first run preceded final changes to launch integrity and composer layout. The same workflow passed on the final build with the local fixture.

A separate signed-in run in the rebuilt unsigned Apple silicon Electron app used two workspace-write turns on a disposable Git worktree. The Builder repaired the reproduced failure. A review comment led to a follow-up adding boundary coverage. The operator reviewed the second file and approved the delivery. The app exported a patch matching Git and staged it on a separate branch. Verification covered 36 independent checks after repair, after the follow-up, in the delivery worktree and after replaying the downloaded patch on a clean baseline. The existing edit in the primary checkout survived. Approval, attribution and the Team resolution survived restart. The run finished in 67 seconds with 27 screenshots. The previous run took 72 seconds. Model timing varies between runs.

| Turn      | Visible frame intervals |  Median |     p95 | Maximum | Distinct text lengths | Worker positions |
| --------- | ----------------------: | ------: | ------: | ------: | --------------------: | ---------------: |
| Repair    |                   1,331 | 16.7 ms | 17.4 ms | 18.7 ms |                    20 |               25 |
| Follow-up |                   1,002 | 16.7 ms | 17.6 ms | 18.7 ms |                    11 |               15 |

The traces exclude startup. Neither trace had a background interruption. A separate desktop smoke test exercised recovery and project persistence with zero jobs. TypeScript, formatting, 347 unit tests and 96 integration tests passed. Chromium covered 20 distinct selected scenarios over several runs, including stale selection recovery, changed agent rejection, batch evidence, role attribution, checkout previews and accessibility. The final seven included 320px keyboard focus, footer placement and comparison overflow. This was a targeted browser pass. The production bundler still warns about chunks over 700 kB.

## Review each Builder handoff · December 29

Two signed-in Chromium runs completed four Codex turns each in disposable Git repositories. The first took 103.4 seconds. Screenshot review found the Lead in the delivery queue while its handoff was pending, clipped Markdown, duplicate checkout warnings and a jump control over the approval button on a phone. The second run followed the UI corrections. It took 95.0 seconds and recorded nine screenshots.

The second baseline failed only on an excess discount. Lead inspected the calculation and paused before Builder dispatch. Marking Team messages read preserved the decision. At 320px, the upper, middle and lower parts of the approval button received pointer events. Revising the prompt created a new proposal. Switching branches without changing HEAD blocked the original approval. After refreshing, only the Builder received workspace-write access. Its assignment matched the reviewed instructions. Tester and Reviewer used read-only sessions. The commit, index and test file stayed unchanged. Only price.mjs changed and the three independent cases passed. Human delivery approval remained pending. Decision history preserved the branch and commit after reload.

The fixture forced a second cycle so it could test cancelling and confirming a decline. The signed-in runs reached review on their first cycle. Two later regressions cover a real branch named (detached) versus detached HEAD and the ability to pause a goal while an unrelated approval acknowledgement is uncertain. TypeScript, 365 unit tests and 104 integration tests passed. The local CI commands for the knowledge and approval fixtures passed. No hosted CI run was requested.

The full browser suite passed 96 of 103 cases on its first run. Resetting the task array left durable goal histories and modified agent definitions in the shared workspace. The affected suites now start a separate local service per case. The goal form explicitly reports read-only access. Side chats require a matching checkout, keep separate drafts per thread in the open inspector and share the same send guard for Enter and click. The combined rerun of goal quality, references and workspace passed 23 of 23, including all seven original failures. The other 80 cases were not rerun together on the final build.

The final Builder fixture took 15.4 seconds. The rebuilt unsigned Apple silicon app passed the zero-job smoke test, including backup recovery, workspace identity and Team follow persistence. The production build still reports chunks over 700 kB.

## Browser control, maintenance and startup · December 29

An independent check reproduced a lost input error in an isolated 559-file copy of Factory. A signed-in Codex session used workspace-write access in that copy to add a regression test and correct the queue. The review showed changes to two files. After applying the reviewed patch and refining the presentation, the check passed with zero, one, two and five failed polls. The original signed run recorded 22 transcript lengths, 82 simultaneous animated spans at peak and 44 worker positions. Its 3,048 visible frame intervals had a median of 16.7 ms, p95 of 17.7 ms and maximum of 33.3 ms. Those intervals measure live work after startup.

A separate signed-in read-only session in the rebuilt unsigned macOS arm64 app exercised a disposable localhost cart. Browser activity showed two reads and one click. The page counter reached one, the label changed to “Added to cart”, the transcript reported it and control returned to the operator at review. No external checkout or purchase was involved.

Run `pnpm build` then `node tests/startup.cjs` to collect three fresh contexts at 1280×840. The table gives medians in Chromium with software WebGL on this machine. Shell means the New session control mounted. Transcript time includes the test click and waiting for seeded text.

| Metric                                   |    Before |     After |
| ---------------------------------------- | --------: | --------: |
| Script requests before opening a session |        65 |        33 |
| Decoded JavaScript bytes                 | 3,111,325 | 2,081,877 |
| Shell (ms)                               |       154 |       126 |
| First contentful paint (ms)              |       184 |       152 |
| Floor ready (ms)                         |     2,896 |     2,517 |
| First transcript (ms)                    |       569 |       597 |

The first transcript took 28 ms longer in this small sample. Initial software rendering still produced a 1.92–2.32 s long task. A separate trace attributed most of a 2.34 s stall to GPU pixel readback. A warm-up experiment delayed scene readiness and was removed. The two bundle warnings over 700 kB are on-demand language grammars. Neither was requested at startup. The unsigned desktop smoke run recorded a maximum 82.5 ms frame interval during project creation and verified backup, recovery, checkout replacement protection and relaunch. This narrower interval does not measure all cold launches.

367 unit tests and 104 integration tests passed. The first Chromium sweep passed 105 of 106 tests. The Team layout check measured a missing element before the lazy page mounted. It now waits for visibility before asserting both viewport layouts. Ten targeted checks passed on the final build, including Team, startup, recovery, admission, checkout and optical checks. The new stale-grant scenario joined after the full sweep. This was not a single full run of the final 107 tests.

## From a Team discussion to a reviewed change · December 29

The signed-in run of `node tests/builder-live.cjs --from-team --signed-in` used Chromium, the production renderer, a fresh SQLite database and a disposable Git checkout. It took 108.9 seconds and recorded 13 screenshots. The initial test failed on a discount larger than the basket. All four Codex prompts carried the selected observation and excluded an unrelated reply.

Lead inspected the checkout. The original thread displayed the pending Builder decision. After the operator revised the instructions, switching branches at the same commit blocked approval and kept the job count at one. Refreshing the checkout and approving the updated request launched exactly one writable Builder. Tester and Reviewer were read-only. The saved prompt matched the approved proposal. Only `price.mjs` changed. Independent normal, equal and excess discount checks all passed. After reload the original conversation contained one status reply. Its review action opened the delivered change with human approval still pending.

The first fixture expected an enabled Mark all read action after opening an already read thread. Its replacement checks that a read message can still require a decision. The final fixture declined the second cycle and verified no further dispatch. The knowledge fixture checked the exact saved revision after reload. Both generated offline reports. A Chromium check followed 35 image links in the signed report, two final fixtures and the initial failed fixture at 320 and 1280 pixels.

UI follow-up added a direct return to the source, a pinned action area and accessible progress. A keyboard selection check covers a 9,000-character message. A dropped start acknowledgement recovers one delivery. SQLite tests cover changed retry payloads, lost write acknowledgements and interrupted restarts. These checks supplement the signed run, which preceded the final UI refinements.

380 unit and 113 integration tests passed. The unsigned Apple silicon Electron package passed the zero-job smoke check, including checkout replacement refusal, backup, recovery and Team follow persistence. Its project creation sample comprised 27 frame intervals with a median of 16.7 ms and a maximum of 32.6 ms.

The first Chromium sweep passed 108 of 109. One workspace assertion looked for the former “Read-only analysis” text. It now checks the disabled edit permission and the displayed seven-turn limit of the performance preset. All 17 workspace tests passed on the rerun, covering all 109 distinct tests across both runs.

## Goal draft recovery and concurrent windows · December 29

A signed-in run of `node tests/builder-live.cjs --from-team --resume-draft --signed-in` used a disposable Git checkout, a fresh SQLite journal and Chromium. The backend and renderer restarted before admission. The saved brief, two checks, edit permission, mandatory Builder review and one selected observation survived with no jobs. Starting consumed the draft, retained its request ID and produced one goal. A branch switch at the same commit blocked the outdated approval. Builder received the revised instructions. The four real Codex turns ended at human review after 113.3 seconds. Only `price.mjs` changed and all three independent checks passed. The separate 20.6-second fixture declined a second cycle. Both offline galleries passed capture navigation and image decoding at 320 and 1280 pixels.

Two stale loop catalogs previously admitted separate jobs for the same request ID. A transactional check now rejects the second insert. Pre-migration rows remain readable. The storage tests also forced a rollback during draft deletion and reopened a recovery copy. A missing-CLI diagnostic failed on the first integration sweep. The corrected service returns the setup error on an incomplete probe and checks accepted retries against the stored input.

389 unit tests, 122 integration tests and 17 targeted Chromium tests passed. The latter include two-window editing, dropped save and start responses, permission reset after a rename, explicit launch, draft capacity, keyboard focus and stale Team context. The UI received spacing and focus adjustments after the signed run. The final unsigned Apple silicon package passed a clean quit and relaunch with one incomplete draft, no goals and zero jobs. No public distribution or full cross-platform run was performed.

## Storage recovery and signed desktop workflow · December 29

R73–R75 passed the focused acceptance run. Strict TypeScript, 401 unit tests, 130 integration tests and 14 Chromium checks passed. The browser selection covered checkout previews, concurrent windows, optical alignment, runner setup, startup, local source scoping and workspace health. It was a subset of the browser suite.

- A disposable SQLite trigger rejected real event inserts for a fixture command. An unsuccessful retry retained the warning. Refresh after removing the trigger left the table empty. Explicit retry produced one failed job and one error at sequence zero. Reload did not start another job.
- Simulated HTTP failures covered critical and unknown capacity, a private copy of two edits, and a conflict that had to wait for an independent preference save. Storage was visible at 320 px. No disk was deliberately filled.
- A separate signed-in read-only run took 32 seconds. Its live backup captured the first 31 of 153 events in order. The old tab rejected the recovered database on the same port. A new window offered a fresh read-only draft for the interrupted turn. Only the original turn ran.
- The unsigned Apple silicon build passed the desktop storage, backup, checkout replacement, Team and goal draft smoke test with zero jobs. A separate 75-second signed-in desktop run reproduced a failing discount test, fixed it, added boundary coverage through threaded review, routed a Builder report to Team, verified a separate delivery branch and replayed the patch. All 36 independent checks passed at each verification point. Approval and resolution survived restart. Original local edits remained intact.
- Builder and revision recorded 1,637 and 894 visible frame intervals. Both medians were 16.7 ms. The respective p95 values were 17.6 and 17.9 ms. Neither sample exceeded 100 ms. These measurements cover the two active turns on this machine. They do not characterize cold startup or other hardware.

The floor and inspector matched throughout the recorded Builder samples. On revision, a sample at 2 ms still showed Review while the inspector had switched to Planning. They matched by the next sample at 981 ms. No mismatch reached the two-second threshold. Across the fault, fixture, live backup and developer galleries, Chromium decoded 56 captures and verified their jump links at both 320 and 1280 px.

## GitHub to Team and workspace accessibility · December 29

- The local GitHub CLI read cli/cli issue #15489 and pull request #15471, including the full PR head. The signed Chromium exercise opened the public issue, shared a local note and URL, and ran two read-only Codex turns on a separate disposable flags.mjs example. Builder traced an option precedence bug. Reviewer independently demonstrated the failed assertion. Both replies were attached to the same root. The unsent draft remained private. Restarting the service reopened the saved thread with two completed jobs and zero additional starts. The exercise took 38 seconds. No remote issue was fixed or posted to.
- A separate fixture covered a closed issue, selected PR excerpt, invalid quote replacement, changed PR head in the same thread, reload and the discussion preview. Concurrent identical changes coalesce. Divergent snapshots require review. Replay, project isolation and CLI argument checks use local fixtures.
- The first Chromium suite passed 121 of 123 cases. The workspace button omitted visible text from its accessible name and a fixture runtime case timed out waiting for a reply. After the label fix all 30 affected cases passed, including the runtime case with its original timeout. Seven focused cases passed again after the dialog fix. The cause of the first runtime timeout remains uncertain. This was a targeted rerun.
- Visual review found the Team preview extended 115 px beyond its dialog at 320 px. The shared dialog now constrains its grid column. The expanded audit checks both document and dialog width, cycles Map, Reports and Friction with arrow keys and checks active panels by accessible name. The final local runs passed all 70 combinations of 35 states and two widths (1440 and 320 px) with no reported axe violations under the WCAG 2.0 and 2.1 A and AA tags. This is automated coverage only. The Linux CI step still needs a hosted run.
- TypeScript, 416 unit tests, and 133 integration tests passed. Two isolated launches of the unsigned Apple silicon build retained local state with no jobs. Project creation in the immediate-input run had a 50 ms maximum sampled frame gap. On the separate launch with startup instrumentation, controls appeared at 463 ms and the first completed floor draw at 1,009 ms. The largest sampled frame gap was 49.9 ms. These timings describe individual launches on this machine.
- The private Chromium and Electron galleries contain 94 frames. All image decodes, jump links and document widths were checked at 1280 and 320 px. To reproduce the workflows see [Developer run](DEVELOPER-RUN.md) and [Contributing](../CONTRIBUTING.md).

## Branch comparison and signed Team review · December 29

- Created diverged main and feature branches in a disposable repository. Main had one additional commit. The feature had two, including an arithmetic regression. An unstaged repair masked that regression in the working file. The branch review showed the committed difference, left the base-only catalog out and preserved the local repair.
- Two signed-in runs took 39.2 and 39.8 seconds. Each spent two read-only turns. Builder found the removed minimum. Reviewer independently inspected the pinned objects with Git and suggested a regression test. In the second run the suggested case used a price of 500 and rebate of 700. Reviewer reported verification by inspection. A separate executable fixture ran the exact test programs against the same inputs and confirmed the ancestor returned 0 and the changed function returned −200.
- The first recording exposed replies below the fold after a jump to the topic. The second run confirmed the final message was in view and unread counts cleared. A separate browser case delayed the first launch, scrolled to earlier evidence and verified arriving replies remained unread until the operator chose Latest message. The active thread is acknowledged only at the bottom, independent of decision status.
- Both signed runs reopened the same targeted thread after restarting the service, retained exactly two completed jobs, and refused a stale comparison after the base moved. The second also checked that Pierre displayed the original committed line on reopen. The local galleries for these runs and the executable fixture contain 24 frames. Their images and navigation links passed at 320 and 1280 px.
- TypeScript, 426 unit and 144 integration tests passed locally. The integration suite includes eleven real Git branch cases. An initial Chromium run passed 18 of 19 with one inbox filter timeout overlapping integration tests. All 19 passed on an isolated rerun without a timeout change. Four focused browser cases then passed with the same-base guard and scroll regression, including three cases from the prior run. These are targeted browser results. The new Linux fixture step has not run on a hosted runner.

## Isolated fixes from committed reviews · December 29

- Built a diverged disposable repository with a pricing regression masked by an unstaged fix. Signed-in Builder and Reviewer inspected the committed version in two read-only turns. After a service restart, only the selected Reviewer reply accompanied the pinned range and path into a separate worktree. The target showed the broken implementation before launch. The original checkout retained the unstaged fix throughout.
- The first signed run reached human review in 124.4 seconds including independent checks. Its screenshot showed a real file change missing from the recorded patch list and a draft dominated by Git metadata. The composer now keeps quoted evidence and Git identities in a separate disclosure. Review reads the current tracked delta from Git and distinguishes it from session history.
- The next run passed the independent tests but failed the final patch assertion. Codex reported an absolute path while Git reported the same file relative to the checkout. The inspector now strips the exact checkout prefix for repair review, preserving each revision and comment identity. The original journal remains unchanged.
- An injected SQLite failure interrupted confirmation after the target draft was saved. In the first browser attempt the recovery action was missing from the request validator. After correcting it, Chromium reopened the same pending brief after reload and finished saving with no target jobs. Separate HTTP tests reopened the service, verified a single worktree and draft, and rejected changed replies, changed snapshots and stale checkout identities.
- The fixture, signed run and review scripts are documented in [Developer runs](DEVELOPER-RUN.md#isolated-fix-and-delivery). The screenshots and detailed journals stay local.
- The final signed pass completed in 123.4 seconds with six Codex turns. The approved Builder restored the zero floor. An independent check confirmed unchanged HEAD, only one modified file, no staged changes and three passing tests. The review grouped the Builder event and live Git delta as two revisions of one path. The script attached evidence, checked both acceptance criteria and recorded approval locally. The live snapshot did not enter the historical transcript.
- Final local checks passed with 431 unit cases, 176 integration cases and 31 focused Chromium cases. The rebuilt unsigned macOS arm64 app persisted a project, Team follow and incomplete draft, rejected a replaced repository and verified a backup and recovery copy. This desktop run used no model jobs. The signed delivery ran in Chromium.

## Approval scope for isolated fixes · December 29

- The signed Chromium run took 145.7 seconds. Two read-only Codex turns identified the lost zero floor in the committed pricing code despite an unstaged fix. After a restart, one selected Reviewer reply reached a separate checkout. Lead, Builder, Tester and Reviewer completed four more turns. The test approved the writing Builder only in that disposable worktree.
- Git reported a modified `discount.mjs` and an untracked `discount.md`. The repaired source matched the original bytes. The independent excess, equal and positive price tests passed with the original test file. The script included the Markdown file, inspected both current patches, marked the new revision, posted and resolved a thread and recorded local approval. HEAD, the source checkout and the historical transcript were unchanged by approval.
- A separate 27.4-second fixture run covered an interrupted receipt write, two Builder approvals and simulated editor saves. A change after preview rejected approval. Two refreshes kept confirmation mandatory. Reopening read only new file names until keyboard activation requested their contents. The preview matched the saved revision, then reported a later edit without changing the record. This fixture covers the comparison and focus changes added after the signed run. Linux CI now includes this case. The workflow was run locally on macOS.
- The initial 320 px run found an unnamed acceptance progress bar. The fix passed the rerun. The UI review also found lost focus when the comparison button disappeared. The fixture now checks focus on the checkout summary. Separate Git tests caught a hidden staged submodule pointer and missing metadata for omitted binary files. See [scope limits](DEVELOPER-RUN.md#what-a-repair-approval-covers).
- Local checks passed with 438 unit tests, 187 integration tests and 35 focused Playwright cases. The workspace accessibility sweep reported no automated violations across 70 checks at 320 and 1440 px. The rebuilt unsigned macOS arm64 app passed the temporary-profile smoke test with zero jobs. The signed, fixture and accessibility galleries opened at 320 and 1280 px with every image decoded and every local link present.

## Follow an isolated repair from Team · December 29

- The 132.9-second signed-in Chromium run used six real Codex turns in a disposable project. Builder and Reviewer identified the regression in the committed code despite a local fix. The base returned 0 for a 700-cent rebate on a 500-cent price and the branch returned −200. A selected reply went into the repair brief. Lead, Builder, Tester and Reviewer worked through one cycle in a separate worktree.
- The original thread showed the draft and the pending Builder approval. Opening the fix again retained the proposal. After the writing turn, independent tests passed for excess, equal and smaller rebates. The operator flow inspected the tracked patch, selected the new Markdown file, resolved a review thread and recorded local approval. Team showed the matching revision and two verified acceptance checks at desktop and 320 px widths. The source checkout remained untouched.
- A separate 42.6-second fixture run exercised failed loads in both directions, two Builder approvals, a stale review and a later edit. The unsigned arm64 app opened the same journals cold, warned about the changed checkout and returned to the original Team thread. Both job lists and outcomes were identical after quitting. The first desktop test had created SQLite sidecars when counting jobs. The corrected test verifies the journals are closed and reads them immutably. The new macOS CI step ran locally only.
- An earlier signed run exposed a keyboard-inaccessible code viewport at 320 px. Two delayed-highlighter tests now cover focus staying on the code and moving to the composer. All 41 other focused browser cases, 447 unit tests, 199 integration tests, TypeScript and scoped formatting passed. The accessibility sweep found no automated violations in 70 checks at 320 and 1440 px. All four local evidence pages loaded at 320 and 1280 px with every image decoded and every link present.
- Team displays the recorded decision. Use **Open fix** to compare the current files. The return link is available on newly prepared repairs. See [the repeatable workflow](DEVELOPER-RUN.md#follow-a-repair-from-team).

## Project fixes and canceled workspace switches · December 29

- The 150.4-second signed-in Chromium workflow used six Codex turns in an isolated Git project. Two read-only turns found a pricing regression. After restart the operator flow selected one reply, found the new draft by branch outside its discussion and reopened the matching thread. From Working tree it used Team inbox → Project fixes → Needs you. The original Builder proposal ID matched before approval. The four-turn delivery restored the zero floor and added documentation. Three independent tests passed. The run resolved a comment against the selected new file and found the local approval in History by revision prefix at 320 px.
- The 44.5-second fixture case used real worktrees, SQLite and a separate unsigned macOS arm64 package. After a cold launch the inbox found the same revision as the branch thread. The app detected a later edit and preserved the original approval and both journals' job IDs and outcomes. No live account was used for this desktop check.
- Two-thread HTTP tests kept an unaffected draft visible when a sibling switched branches. Storage tests exercised 36 simultaneous timestamps, pagination boundaries and new arrivals. The 13-item browser list used simulated receipts. It tested paging, keyboard focus, responsive layouts, a failed refresh and recovery. Reading an older receipt after a newer one now rejects the response. Changes to child progress on the same receipt remain valid.
- A browser regression test held a Team draft save and dismissed Open fix. Before the fix both the open and activation requests went out. The service can start recovery on activation even when the UI never reloads. The rerun observed neither request. Closing after a request had already gone out also suppressed a subsequent target lookup.
- Local results were 471 unit tests, 204 integration tests and the complete 132-case Playwright suite. All three inbox cases also passed against the final renderer after a presentation adjustment. TypeScript and scoped Prettier passed. A separate accessibility sweep found no automated violations in 70 checks. A temporary build initially lacked its adjacent migrations. The sweep used the matching migrations and production assets.
- The first packaged smoke test under concurrent browser load measured a 1,050 ms frame interval during project creation. An isolated run on the rebuilt package measured a 50.2 ms maximum. A separate launch recorded the first complete floor at 786 ms after navigation, with a 33.4 ms maximum sampled interval from the controls through 250 ms after that draw. These short samples do not establish the cause of the outlier or a consistent frame rate.

## Delivery from the approved repair · December 29

- The signed-in Chromium run took 151.5 seconds. Two read-only Codex turns reviewed a committed pricing bug hidden by an existing working copy edit. After a service restart the Team thread supplied one reply to a new repair. Lead, Builder, Tester and Reviewer completed four turns in the linked worktree. The test explicitly approved the Builder and the final decision in the disposable project.
- The downloaded patch matched both approved files byte for byte. An independent clone applied it at the pinned commit. New worktree staged the same two files on a separate branch. The repair, clone and staged checkout each passed three tests. Both existing checkouts retained their own edits. Nothing was committed or pushed by the delivery actions.
- An early run timed out because Chromium exposed the submit button without an accessible name. Moving the announcement to a polite live region restored the button label. The final 320 px validation and copy changes followed the signed run. The local fixture exercised those changes, a locked destination, retry after unlock, opening the staged diff and a stale download refusal. The complete fixture and unsigned macOS arm64 cold restart took 52.9 seconds. The app withheld delivery after a later edit, reopened the correct Team thread and preserved job IDs and outcomes across three SQLite journals.
- Real Git tests reproduced a deletion that Git could silently recreate, an ignored file, a hidden tracked edit and a worktree lock during verification. All four now stop before apply. A hidden edit after staging returns an incomplete result and preserves both changes. A write by another process after the final check remains possible. Inspect the index before committing.
- 482 unit tests, 215 integration tests and 32 focused Chromium tests passed. TypeScript, build and scoped Prettier passed. The automated accessibility sweep found no violations in 70 checks. The packaged startup sample observed the rendered floor at 865 ms and a maximum frame interval of 50 ms. These are local observations on one machine.

## Delivery history and recovery · December 29

- The signed-in Chromium run finished in 162.9 seconds. Two read-only Codex turns reviewed the committed pricing regression. After a service restart, the selected Team reply reached an isolated Lead, Builder, Tester and Reviewer workflow. The script approved the Builder and the final delivery in the disposable project. The download applied in a clean clone, the new branch contained the two approved files, and the history check independently matched the staged index. All three copies passed the three fixture tests.
- A 61.9-second local fixture and cold Electron run dropped a successful staging response. Both attempts appeared in the reopened history. Canceling Open before a delayed check returned sent no activation request. A lock blocked opening, a failed retry preserved that refusal and a later working copy edit showed drift. After restoring the file, Open went straight to Working tree. The unsigned macOS arm64 app then detected a later edit in the original repair while verifying the delivered worktree still matched. Three journals retained all job IDs and outcomes.
- A separate localhost test interrupted the terminal SQLite update after Git applied the change. Across restart the record retained its unconfirmed staging state. A fresh index check matched and replaying the attempt created no duplicate branch. Tests also covered prior revisions, clock rollback, journal recovery, branch substitution at the same commit and digest checks for both Git object formats.
- Independent review reproduced a revoked approval during the final Git status reads. The final synchronous approval check and file metadata comparison now precede apply. Revocation and deletion at this boundary each prevented the apply process from starting. External writers can still change files after a check.
- 486 unit tests, 231 integration tests, 32 focused Chromium cases and 70 automated accessibility checks passed. The signed run preceded a change to sanitize storage failure messages. The final integration suite exercised that error. The package restored a project and a Team follow. Project creation showed a 116.6 ms maximum frame interval once and 18.7 ms in a second sample. The second run observed the complete floor at 814 ms with a maximum sampled startup frame interval of 33.3 ms.

## From Team to a staged diff · December 29

- The first Chromium fixture reached Working tree but detected a mismatch between a file button’s visual and accessible names. The status indicator is now a separate sibling and the button describes its status. The repeated fixture passed. A signed-in run then reached the same page during loading and hit an ambiguous heading selector. Both navigation tests now look within the Working tree editor.
- The corrected signed-in run finished in 155.4 seconds. Two read-only Codex turns reviewed the committed regression. A Lead, Builder, Tester and Reviewer completed the isolated repair. The script granted the Builder and local delivery approvals in the disposable repository. Three independent checks passed in each of the repair, patch replay and staged branch. The source Team thread and Project fixes both verified the delivery. Open reached the staged diff without another launch.
- A separate 66.1-second fixture used real Git and SQLite and then opened the journals in the rebuilt unsigned macOS arm64 app. It verified delivery status directly from Project fixes before opening the repair. The script found a later edit in the repair, confirmed the staged delivery still matched and returned to the source discussion. All three journals retained their job IDs and outcomes.
- Independent testing changed the staged file during the second approval lookup. This previously returned a stale match. The destination comparison now follows that lookup, with a synchronous check for a reopened decision before publishing the result. These checks observe files at a point in time. They cannot prevent another process changing them afterwards.
- 495 unit tests, 236 integration tests and 32 focused Chromium cases passed. The automated accessibility sweep recorded zero violations across 70 checks. The packaged renderer observed the floor at 811 ms in one profiled launch, with a maximum sampled startup frame interval of 33.4 ms. Project creation peaks were 83.3 and 18.4 ms across two samples.

## GitHub Actions to Team · December 29

- The public GitHub CLI lookup returned zero jobs for several failed CLI workflows. The UI distinguishes missing job metadata from success. The live test used [pnpm’s WebAssembly run on attempt 2](https://github.com/pnpm/pnpm/actions/runs/52433153059/attempts/2), with failure at step 15 of job 162210467307.
- In a 24-second Chromium run, Builder and Reviewer received the selected metadata in two real read-only Codex turns. Builder proposed a possible API compatibility issue. Reviewer noted that the evidence could also fit a packaging or startup problem and recommended inspecting the first error. The test identified no confirmed root cause. It fetched no logs and made no GitHub writes. Both turns shared a discussion ID, the draft stayed out of the prompts, and restarting launched no further work.
- Subsequent UI changes put the failed step before the other 21 steps and distinguished the historical discussion from a later successful attempt. A 15-second repeat used live public metadata and fixture speakers. The visible thread cleared its unread count. Reopening the thread after restart sent no GitHub requests. Explicitly choosing View latest run linked back to the same thread.
- A simulated rerun and access outage exercised 320 px confirmation, retry, thread rendering and attempt history. The browser tests covered canceled verification, changed step content and an outdated attempt. The broader PR suite caught a canceled request that prevented the existing late-response check. The shared loader again discards late results, with request cancellation scoped to CI sharing.
- 508 unit tests, 236 integration tests and 21 focused Chromium cases passed, along with TypeScript and scoped Prettier. The rebuilt unsigned macOS arm64 application passed launch, recovery and saved-state checks. The profiled sample observed the floor at 862 ms. The live GitHub handoff itself ran in Chromium.

### Related CI work · 2026-12-29

- A 28-second Chromium run used public GitHub metadata and two signed-in, read-only Codex turns. Builder identified step 15 of pnpm job 162210467307 and proposed a hypothesis. Reviewer challenged the inference from the branch name and recommended examining the first error. The run retrieved no raw logs and established no root cause.
- After service restart the thread reopened without a GitHub request. Fetching the latest attempt showed both participants. A duplicate investigation offered both transcripts. Canceling and inspecting Reviewer retained exactly two completed SQLite jobs, unchanged source and an unsent message.
- A separate simulated run queued one investigation and selected two failures after reload. Cancel kept both selected. Draft all included both. Draft remaining included only lint. A subsequent passing attempt kept the earlier session accessible as history. A failed metadata read preserved selection. A late success after cancellation opened no composer.
- Review reproduced a misleading link from an unrelated prompt with altered handoff metadata. The matcher now checks the saved discussion, first operator prompt, speaker, turn and topic together. Direct investigation matching is advisory. A complete pasted brief can match and editing the generated identifiers may break the link.
- 519 unit tests, 236 integration tests, 24 focused Chromium cases, TypeScript and scoped Prettier passed. Accessibility checks caught mismatched session labels and missing count announcements in the reference picker. The final 70 cross-page scans reported zero violations.
- The unsigned macOS arm64 app passed both isolated launch checks, persisted the project and exited with zero jobs. One profiled run observed controls at 320 ms and the floor at 810 ms. The first smoke recorded a 49 ms maximum frame interval during project creation.

### GitHub Actions launch verification · 2026-12-29

- A 23-second signed-in Chromium run used the GitHub CLI and one read-only Codex Tester. The saved investigation reopened after local service restart without querying GitHub. Launch checked pnpm/pnpm run 52433153059, attempt 2, job 162210467307. Tester identified step 15 and recommended checking its first error and exit code. The metadata could not establish the cause. SQLite contained one completed job and the source stayed intact.
- A mixed batch initially rejected a valid investigation when a sibling completed during verification. The second check now compares the affected queue entry and prerequisites. Immediate requests can proceed after unrelated updates, while claiming the same session number still prevents launch. A 21-second repeat with public GitHub data used a fixture runner after tightening these checks and the prompt validation.
- Chromium exercised the comparison with a renamed job, a canceled read, a newer attempt, an offline response and a recovery. The original operator note and queue identity survived. A second fault injection dropped an accepted immediate launch response and the subsequent journal probe. Explicit retry sent the identical payload, issued no additional GitHub lookup and restored one session after reload.
- During development one response assertion timed out while the command was still running. The test now waits for review before asserting the reply. Locking the pending form also left its scroll container inaccessible to the keyboard. The surrounding region now receives focus while the settings are locked.
- These checks concern the saved metadata and selected job order. They do not prove that the local checkout matches the upstream commit. Legacy text-only drafts lack structured launch verification. The comparison is advisory and fetches no job logs.
- 531 unit tests, 249 integration tests, 33 focused Chromium cases, TypeScript and scoped Prettier passed. A broader accessibility sweep before the final recovery changes reported zero violations across 70 scans. The updated composer passed targeted axe scans, including the narrow comparison and the unconfirmed launch state.

### Packaged developer workflow · 2026-12-29 at 12:48 UTC

- Rebuilt the unsigned Apple silicon app and opened it twice with temporary profiles. Both checks restored saved data with no launches. In the profiled sample, controls appeared at 321 ms and the 3D floor at 838 ms.
- The separate 68-second signed-in workflow recorded 26 screenshots and two Codex turns. Team supplied a discount defect to Builder in a disposable worktree. The initial test returned negative ten cents. Builder filed an attributed friction report and clamped the balance at zero. A threaded review requested the equal-discount boundary test. The revision added that test and retained the review mark on the original change.
- The approved two-file patch matched the desktop download. Only the new delivery worktree had staged files. The other same-named repository had no Team or friction records. Approval and the attributed resolution survived restart. Replaying the exported patch there passed all three tests. Each of the initial repair, revision, staged delivery and clean replay passed the same 36 independent checks. The original unsaved edit remained intact.
- Builder and revision showed 19 and 10 distinct transcript lengths, 83 and 33 peak animated spans, and 25 and 20 worker positions. Both turns reached review with the floor and inspector in sync. Across 2,205 sampled visible frame intervals the median was 16.7 ms per turn, with p95 of 17.6 and 17.9 ms and a maximum of 18.7 ms. These samples exclude startup and measure opportunities to render on this Mac.

### Project chat and workspace controls · 2026-12-29

- Two real read-only Codex deliveries each ran Lead, Builder, Tester and Reviewer on a disposable gift card checkout. Each recorded four Team handoffs and three direct replies, reaching operator review without approval. The first conversation repeated the same request. After revising the prompts and separating the calculation from its tests, the second identified a gap in partial payment coverage and checked empty carts and zero balances.
- Reopened the second SQLite journal in Chromium. All four posts and three quoted senders appeared in #general. Following the final quote at 360px opened the Tester’s original note. The project chat browser fixture also covers live command presence and navigation at 320px.
- Tested the combined floor, sessions, review and GitHub changes in Chromium. The floor attention filter exposed two pending reviews in the sample workspace. Quiet mode disabled labels. Grouping by stage and compact density survived reload while the selected review group cleared.
- In Chromium, sent Builder a question about missing cart coverage using real read-only Codex, reloaded, and asked for the exact example. The second answer supplied `assert.equal(total([3, 5], 2), 6)`. Both turns reopened from SQLite. The final check also followed the Reviewer’s quote to the Tester on a 360px viewport. The live deliveries exercised sequential handoffs. A separate automated test covered replying across an intervening role.
- Eight browser checks passed for direct chat, project activity, delegation and reply navigation. Tested handoff drafts without dispatch, draft preservation and agent isolation. The final local TypeScript check, 599 unit tests and 39 focused integration tests passed.

### Channel questions and Slate · 2026-12-29

- In an isolated cart repository, asked Builder and Reviewer how to catch ignored discounts through the channel composer. The real read-only Builder suggested a 20% discount on $100. Reviewer received that answer and explained why returning $100 fails an $80 assertion. Both turns had the same discussion ID. The prior Builder DM was absent from the second prompt.
- Reopened the SQLite journal at desktop and 360px widths. Clicking the Reviewer quote focused Builder’s original SF-149 reply without launching another job. Fixed quote layout after observing overflow and verified it at 320px. Screenshots of the draft, running turn, response and reopened thread are in the local audit journal.
- Chromium exercised local-only mentions, one and two recipients, recovery, rich text and touch completion, code references, knowledge and GitHub discussion drafts. The local unit suite passed 606 tests and the focused Team and goal integration run passed 39 tests. These checks do not cover the packaged macOS build.

### Thread follow-ups and independent checks · 2026-12-29

- Used a disposable repository whose cart function subtracts a fixed coupon. The original example used a subtotal of 100, which hid the difference between percentages and fixed amounts. In the original thread, selected Builder’s reply and excluded Reviewer’s. Tester received one read-only turn, no excluded Reviewer message and no previous DM. Tester checked the function signature, identified the fixed amount and suggested `assert.equal(total([100], 20), 80)`. Reopened the thread on a 360px viewport with no new jobs.
- Updated Team prompts to ask for source checks and examples that distinguish competing interpretations. Asked a fresh Builder and Reviewer about an alleged percentage calculation on 60 with a coupon of 15. Both answered 45 and explained that a percentage would yield 51. They also posted findings about the existing test coverage. This was one observed conversation. The prompt does not enforce source inspection.
- Fixed four lingering unread notices for visible answers and findings. Reopened the same journal twice with no extra Codex jobs. Followed replies still stayed unread in channel view. Chromium covered message selection, omission in both prompts, stable thread destinations after reload, narrow navigation and scroll position.

### Delivery conversations in the originating thread · 2026-12-29

- Ran `node --experimental-strip-types tests/builder-live.cjs --signed-in --from-team --resume-draft` in a disposable Git checkout. The failing baseline reproduced a negative order total. The service and renderer restarted with one saved brief and no jobs. While Lead worked, guidance from the original thread was saved in the goal and appeared in the proposed Builder prompt. An unrelated reply stayed out of every prompt.
- Changed branches before Builder approval. The stale approval failed. After a fresh checkout check, only Builder received write access. Four Codex jobs completed in one cycle. All three independent tests passed, only price.mjs changed, and the index stayed clean. Reopened the original Team thread after reload, inspected the four agents’ messages and quotes, and opened the human review. The run took 99.7 seconds. The later session-specific guidance label was checked separately in Chromium.
- Chromium exercised source replies at 320 and 1100 pixels, exact job routing, retention of a draft across a turn change, explicit reselection, and jumping from a quote to the original agent thread. A SQLite test rejected a changed source, the wrong project, channel or root, a stale assignment and duplicate guidance.
- In a separate fixture, Chromium and the existing local macOS package used the same Git executable. After the service restarted, the app checked the staged index, detected the changed repair checkout and returned to the original Team thread with all three journals’ job IDs and outcomes unchanged. This check exercised desktop navigation with a previously built package.

### Targeted discussion guidance · 2026-12-29

- A signed-in Builder and Reviewer inspected a disposable cart implementation and its two tests. Posted an unrelated inventory reminder with Enter during the first turn. Sent a second note through **Guide Reviewer** requesting a check on a 74-unit coupon against a 70-unit cart. Verified the two read-only start requests shared the discussion ID. Neither contained the reminder. Only Reviewer received the extra case and Builder’s response.
- Builder identified 45 as the result of applying a fixed 15-unit coupon to 60. Reviewer confirmed that result, verified the additional case returns zero, and pointed out that the existing tests would pass for a function that always returned zero. Both jobs completed. Reopened the same journal after the byline changes at 1300 and 320 pixels, with no additional model requests, spurious unread counts or horizontal conversation overflow.
- The first automation attempt stopped because a text locator matched both Slate and the new post during save. Scoped the locator to the message log and repeated with a fresh journal. The delayed-admission Chromium fixture also verified that a draft survives a speaker change and requires reselection. The three-turn fixture excluded a local reply from all prompts and forwarded the clarification only to the second role.

### Per-discussion speaker settings · 2026-12-29

- Chromium at 1440×900 and 320×710 exercised speaker swaps, per-profile model and reasoning edits, cancellation, responsive layout and the reset path. The local Codex fixture received two read-only turns. Only the Reviewer request included the custom model, even after moving that profile to the first turn. Reopening the setup showed the saved defaults.
- With the catalog returning HTTP 503, invalid IDs blocked Apply, a valid manual ID was accepted and Reset restored the original profile. Unit tests covered late validation events, duplicate names, skipped profiles and clearing a named model. The new dialog tests used a separate production build while the full browser suite ran on the preceding revision.

### Linked agent replies · 2026-12-29

- Reproduced two failures with identical reply text addressed to different teammates. The publisher accepted a changed destination on retry and the goal journal collapsed separate replies. The new tests exercise both boundaries, kind changes, repeated call IDs, ambiguous origins and every briefing budget from zero to a full pair of linked messages.
- Ran `node --experimental-strip-types tests/builder-live.cjs --signed-in --from-team --resume-draft` in an isolated checkout. All four jobs completed in 96 seconds including draft recovery, a branch change that blocked stale approval and a fresh approval through the browser harness. Lead posted a note, Builder answered Lead, Tester saw one existing link and answered Builder, and Reviewer saw both links and answered Tester. Only Builder could write. The original tests were unchanged, three checks passed independently and the result awaited the operator’s delivery decision.
- In Chromium, followed a reply back to its source question and forward again, checked focus, then selected one of two replies in a 320px viewport after reload. The mobile test opens the navigation drawer before entering Team. Screenshots and the local journal were retained outside the public repository.

### Operator answers during live work · 2026-12-29

- Ran `node --experimental-strip-types tests/steer-live.cjs --browser-blocker` after building the renderer. One signed-in read-only Codex turn raised a Team blocker about negative totals. The browser sent a response while the agent's command was running. SQLite contained one job, one accepted steering event linked to that blocker and 114 streamed text updates. The final response contained the random confirmation marker, explained the current −40 cent result and specified the requested zero floor. The checkout was unchanged.
- Tested local posts, rejected answers, uncertain retries with an edited draft, quote navigation and reload in Chromium at 320px and desktop widths with the local fixture. The transcript and Team retained the same answer. Unit tests also exercised replacement blockers, late responses, mismatched receipts and lost session identity.
- Scope is a single live session that accepts steering. An answer acknowledges operator input. It cannot resolve a review, change access, start a job or retroactively change a completed turn.

### Revision and Team check evidence · 2026-12-29

- R102 and R103. Ran `node --experimental-strip-types tests/revision-live.cjs --operator` with signed-in Codex in a disposable checkout. Cycle one reproduced an excess-discount failure. Cycle two fixed it and reran the suite. The operator requested two additional one-cent boundary assertions through the review UI. Cycle three supplied evidence for the original two criteria and the request. All ten jobs completed and the independent rerun passed both unchanged tests and both boundary assertions. The delivery remained subject to operator approval.
- R104. The SQLite recovery test in `tests/goal-recovery.integration.ts` injects a checkpoint failure after a Reviewer has already reported a pass. A required check received during that review remains missing on restart. The previous Reviewer never runs twice. After explicit resume the following cycle reports fresh evidence.
- Browser coverage in `tests/review-revision.spec.ts` includes dropping the successful revision response, returning to the receipt after reload, expanding its evidence at 320px and opening the exact Reviewer transcript. `tests/team-check-history.test.ts` checks history ordering, ambiguous sessions, stale receipts, unrelated criteria and malformed reports.
- Limits apply to new instructions. Four additional Team checks of up to 500 characters each are allowed per goal. A delivery revision has one evidence line for the whole handoff, including any open threads. Factory validates the report format and links it to the session. A human still assesses whether the evidence is convincing.
- A signed-in run of `node --experimental-strip-types tests/builder-live.cjs --signed-in --from-team --require-check` finished in 112 seconds. Lead, Builder, Tester and Reviewer each posted to Team. The last three replied directly to their predecessor. A branch switch blocked the first approval. After refreshing the checkout, the Builder edited only `price.mjs`. Three independent tests and the one-cent assertion passed. After reload, the receipt displayed the exact third criterion from the Reviewer checkpoint and opened the correct Reviewer and Builder transcripts separately.

### Team blocker resolution · R105 · 2026-12-29

- Signed-in Codex, Chromium, local SQLite and a disposable Git ledger. Lead asked how to round invoice amounts and stopped on its final blocker. Answering from the original Team thread launched one more read-only Lead in cycle one. The second Lead checked the policy, sent a handoff, and stopped at the read-only Builder approval. Both jobs completed, the receipt matched the first note, and Git status stayed clean. This run ended before Builder approval.
- `tests/goal-blocker.spec.ts` uses the fixture runner and drops the successful answer response. It checks the source thread, Goals, the persisted receipt, exact retry role and cycle, and composer recovery. `tests/builder-review.test.ts` covers stale IDs, restart, lost writes, replay, fresh approval, supersession, cancellation and a Reviewer question overriding a pass.

### Operator decisions across cycles · R106 · 2026-12-29

- Reproduced the missing answer by revising a Builder proposal five times with 4,000-character edits. The retry received the decision, but Tester did not. The regression now follows the answer through Tester, Reviewer and the next cycle. A separate saturation test verifies that refusing an oversized decision leaves the question and older receipts intact.
- Signed-in Codex ran five read-only jobs against an isolated Git ledger. Lead asked how to round invoice amounts. The operator chose final-invoice rounding. The second Lead, Builder, Tester and Reviewer each received the same decision. Tester and Reviewer each ran `node --test invoice.test.mjs` with exit 0 and checked how line rounding would differ. Reviewer recorded a pass and left approval to the operator.
- A concurrent production rebuild interrupted the first Goals navigation. Reopening the same SQLite journal with a consistent build verified four briefs in both Team and Goals, the original five job IDs and a clean checkout. The Playwright fixture also checked transcript navigation and 390px layout in a two-cycle delivery.

### Rebuilding with an open Team draft · R107 · 2026-12-29

- Before the fix, removing a disposable copy of the build after opening Team produced a 404 on the first request for the Goals module. The same Chromium workflow now opens Goals without reloading, then returns to the unsent Team draft. Run `pnpm test:e2e tests/rebuild.spec.ts tests/startup.spec.ts` with `FACTORY_EVIDENCE` set to an existing screenshot directory to collect the three navigation states.
- `tests/renderer.integration.ts` covers two local servers serving different builds, a same-length replacement, incomplete builds with healthy APIs, retry, cache headers, unlisted files, invalid manifests, symlinks, concurrent reads and shutdown during capture.
- This build contained 636 files totaling 17,797,286 bytes. An unpackaged production service retains one copy in memory after first use. The build and loader limit the snapshot to 4,096 files and 64 MiB. Packaged Electron reads its existing ASAR directly. Vite development continues using HMR.

### Software WebGL first frame

- Three fresh 1280×840 Chromium contexts with reduced motion and SwiftShader (tests/startup.cjs) previously peaked at 5,453 / 4,408 / 4,524 ms per long task. With deferred presentation the peaks were 394 / 427 / 392 ms. The scene itself still needed 5.35–6.56 seconds.
- A separate run with motion enabled opened New session and filled the first field in 156 ms while the canvas was waiting. It reached the scene at 7.28 seconds and still recorded a 2.44 second long task. These are local samples, not performance guarantees for hardware WebGL.
- tests/floor-startup.test.ts exercises stale callbacks, repeated cleanup, missing or failed fences, and timeout fallback.

### Failure evidence and Team reruns

- Run `pnpm test:e2e tests/team-rerun.spec.ts tests/stalled-goal.spec.ts tests/goal-blocker.spec.ts` with a local `FACTORY_EVIDENCE` directory. The fixture exercises a repeated failing suite, a deliberate operator intervention, an independent pass, a contradictory Reviewer verdict and a lost answer response. Team uses the same suite history as the harness.
- The failure excerpt is bounded to 600 characters per failing invocation. The prompt still has a shared history budget. Command identities precede excerpts so a long report cannot push later commands behind it. A rerun needs a fresh completed job, the original slot and exact invocation, a checked result, no failed tools and a nonempty report.
- A signed-in run of `tests/revision-live.cjs` on December 29 used seven real Codex jobs in a disposable cart project. The first Reviewer failed the excess discount criterion. Both cycle two prompts for Builder and Tester contained the original failed assertion and the Tester session identifier, verified against the persisted SQLite journal. All six consecutive handoffs appeared verbatim in the recipient prompts. Cycle two passed both criteria, the exact suite invocation passed again, the independent Node run passed both unchanged tests, and the goal stopped at human review.

### Resume a paused delivery from Team

- In `tests/team-rerun.spec.ts`, a regular reply leaves the goal paused. Resume uses the same composer with explicit guidance. The test drops the response after dispatch and edits the composer before recovery. The receipt appears once, the new draft survives and the journal links the passing command after reload.
- The same fixture checks the focused card at desktop width and the delivery and retry controls at 320 px. With `FACTORY_EVIDENCE` set, inspect `delivery-focused.png`, `rerun-required.png` and `retry-mobile.png`. The rounded article owns its background and navigation highlight. Its outside margins stay transparent.
- `tests/goal-stall.test.ts` exercises stale and repeated submissions, uncertain persistence and write approval. `tests/goal-recovery.integration.ts` opens three loop catalogs over the same SQLite database and confirms a stale Team retry and a stale Goals resume both leave the first Builder proposal intact.

### Team review history · 2026-12-29

- Run `FACTORY_EVIDENCE=/path/to/evidence node --experimental-strip-types tests/revision-live.cjs --team` after building. This uses a signed-in Codex CLI and allows Builder writes in a disposable cart checkout. The exercise intentionally defers the repair until cycle two.
- Seven live jobs completed. Each of the six outgoing Team updates appeared in the next prompt. The initial Tester failure and second criterion rejection reached the next Builder and Tester. Both unchanged cart tests passed on rerun and independently. The final Reviewer accepted both criteria and the goal stopped for human approval.
- Compare `trail.png` and `brief.png` against the recorded verdicts. The browser fixture in `tests/review-trail.spec.ts` also checks the history after reload at 320 px and follows the link back to the original Reviewer. The unit cases cover truncated briefs, mismatched prompts, ambiguous session identity, missing evidence, late checks and regressions.

### Operator handoffs · 2026-12-29

- The Chromium fixture in `tests/team-rerun.spec.ts` loses the response after dispatch and recovers through reload. Only the cycle-three Builder credits the operator. The Tester credits Builder. The instruction matches the full prompt and excludes a later unsent edit. Inspect `retry-assignment.png` and `retry-assignment-mobile.png` under `FACTORY_EVIDENCE` for desktop and 320 px layouts.
- `tests/goal-blocker.spec.ts` follows the operator decision to the retry transcript. `tests/review-revision.spec.ts` checks that the revision receipt appears exactly once even though all three briefs include feedback. `tests/assignment.test.ts` checks ordinary notes, omitted guidance, stale receipts, duplicate identities and prompt mismatches.

### Named test retries · 2026-12-29

- Before the change, the same command could exit successfully after skipping the failing test and the goal would accept it. The Node spec and TAP subprocess cases in `tests/named-reruns.test.ts` reproduced this. They now exercise skipped, deleted, renamed and genuinely repaired cases in temporary suites. Other cases exercise verbose pytest identifiers, duplicate skips, retained obligations after restart and multiple incomplete runs.
- The signed-in `tests/revision-live.cjs --team` drill completed seven jobs. The Tester recorded `excess discount` failing in cycle one and passing in cycle two under the same `node --test cart.test.mjs` invocation. All six Team handoffs appeared in the next prompt. Both unchanged tests passed independently. The final Reviewer accepted both criteria and the delivery awaited operator approval.
- The desktop fixture in `tests/stalled-goal.spec.ts` exercises the opposite outcome. A zero exit with an unrelated pass and the failed case skipped stays outside delivery review after reload. Goals exposes the missing name. Team summarizes the count.
- Matching uses reporter labels, not test source identity. Supported labels include Node spec and numbered TAP, verbose pytest and check/cross markers. Names over 300 characters, unrecognized outputs and legacy failures without names use command-level matching. More than 64 outstanding recognized names on one command and Tester slot requires manual investigation. Human review remains necessary to assess the assertions.

### Desktop Goals navigator · 2026-12-29

The skipped-case workflow in `tests/stalled-goal.spec.ts` opens the incomplete attempt in Commands and resizes the adjacent Goals list with Home. It checks that all three template buttons fit, searches for a missing title and a status, restores focus with Escape, collapses and reopens Templates, and opens an editable performance investigation from its preview. With `FACTORY_EVIDENCE`, compare `goals-sidebar.png`, `goals-preview.png` and `rerun-inspector.png`.

### Guided cycle extension · 2026-12-29

Two desktop Chromium runs in `tests/extend-cycle.spec.ts` used the fixture runner. A failing test was skipped on its second attempt. From Team and Goals separately, the operator added a third cycle. Each run dropped the accepted HTTP response, retained the original seven turns and dispatched exactly one Builder, Tester and Reviewer. The named case passed and its evidence remained accessible from Team after reload. The Goals run also verified draft retention across collapse and reopen.

The full local unit and integration suites passed (673 and 270 tests), including competing SQLite writers, launch replay after restart, unchanged Builder approval and an interrupted acknowledgement. Nine focused Chromium cases passed against the production build. The extension tests did not call a live model.

### GitHub source updates · 2026-12-29

- The public main check returned the expected commit. An isolated build of b22c625 fetched the source and installed frozen dependencies, packaged Factory and replaced a disposable bundle while retaining its previous contents.
- The packaged Settings screen reached the real GitHub endpoint. A build continued while the dialog was closed and showed progress and the install action on reopen. The native prompts were automated in the test copy.
- `tests/source-update.test.ts` and `tests/desktop-lifecycle.test.ts` cover a moved main branch, invalid targets, concurrent requests, cancellation, failed saves, busy installation, rollback and shutdown ordering. `tests/source-update.spec.ts` exercises browser and desktop UI states with injected results.

## Proactive work and Team decisions · 29 December 2026

A signed-in Codex session received a checkout discount bug and a one-file edit limit in a temporary workspace. The request did not mention tests or Team. In the first trial the model fixed the bug but posted nothing and a compound command masked the failing exit. After clarifying local communication and standalone checks, the repeat produced one job, 99 streamed text updates and two local notes. Codex reproduced a negative total, posted the finding before editing, fixed the calculation, reran the suite and posted its handoff. Both original tests passed independently. This is one observed success. The model still decides when to use its tools.

To repeat with a local Codex login and Chromium installed, build with `pnpm build` and run `node --experimental-strip-types tests/initiative-live.cjs`. It uses model quota and grants write access in a disposable checkout. The printed evidence directory contains screenshots, a timeline and the journal. The additional masked-exit reminder is covered by a deterministic test.

A separate read-only signed-in drill used `tests/steer-live.cjs --waiting` to open the exact outstanding question from Team during a running command. One job recorded one steering receipt and 120 text updates.

The final local checks passed 685 unit and 271 integration tests. Of 24 Chromium cases, 23 passed on the first run. Opening a Team inbox assignment exceeded the click timeout once and passed three consecutive isolated repeats with unchanged timeouts. The cause remains unconfirmed.

## Builder regressions and independent verification · 29 December 2026

The initial regression test showed that the first Tester received no required rerun after Builder saw a failure and reported a local fix. The updated harness binds that failure to the first Tester slot. Tests cover passing a different command, passing in another slot, interrupted jobs, restarts, masked exit codes and the intentional TDD Red stage.

The signed-in exercise ran with `node --experimental-strip-types tests/builder-live.cjs --signed-in --from-team --require-check`. It consumes Codex quota and creates a disposable Git checkout. Lead reproduced the negative price. The original Team thread held the write turn until approval. Changing the branch invalidated the old approval. After refreshing the checkout, Builder observed the failing `excess` case and changed only `price.mjs`. The first Tester received a named rerun requirement, passed the same command and case, and checked the one-cent boundary. Reviewer independently confirmed all three criteria. Each of the four roles posted once and the three later roles replied to their immediate predecessors. The workflow reached operator review in about 137 seconds and verified the thread, evidence and transcript links after reload.

A separate browser fixture simulated a misleading PASS with a missing named test. The first UI run exposed a dropped incomplete-attempt link. After preserving that job in the Team history, all eight focused desktop scenarios passed, including opening the original Builder command from Goals. All 688 unit tests and 271 integration tests passed locally.

## 29 December 2026 · Recovering browser drafts

- The desktop test starts a chat, marks a region, reloads, hides and reopens the browser, cancels placement, then places the saved note at a new point. The fixture clicks the coordinates parsed from the delivered message. The counter changes once. The next plain follow-up has no browser grant. A draft typed while that follow-up waits for admission survives the acknowledgement.
- Linux job 162732022481 failed on the initial Chromium screenshot before the cancellation test reached its replacement load. A focused fault-injection test now reproduces that protocol error on the first capture and after a click. A second consecutive failure while opening another page leaves the original page, control identity and counter intact. The local test exercises retry handling, not the underlying Linux compositor.

## 29 December 2026 · Team excerpts through delivery

A signed-in run of `node tests/builder-live.cjs --from-team --resume-draft --signed-in --require-check` reproduced a negative cart total in a disposable checkout. Two selected passages survived a backend restart. The excluded passage stayed out of all four agent prompts. A branch switch invalidated the first Builder approval. Only the revised, approved proposal ran with write access.

Lead, Builder, Tester and Reviewer each sent one note. Each subsequent agent replied to the preceding agent. Three independent checks passed, including the criterion copied from Team. Only `price.mjs` changed. The original thread showed one status reply after reload and linked to the review. The run took 125 seconds and ended awaiting human approval.

## 29 December 2026 · Browser diagnostics

With Chromium installed and the Codex CLI signed in, run `node --experimental-strip-types tests/browser-live.cjs --resume --diagnostics` after building. This uses two real turns. The temporary workspace and cart server are isolated from the project. Set `FACTORY_EVIDENCE` to choose the output directory for the journal and screenshots.

The operator started an ordinary chat and shared a marked cart in the follow-up. One click changed the label to “Added to cart” while a local stock lookup returned HTTP 503. Codex requested diagnostics, reported the failed request and console error, and explicitly left backend success unverified. The activity trace recorded one click and control returned to the operator. This was a disposable local page, with no purchase or outside service.

## 29 December 2026 · Team excerpts through delivery

A signed-in run of `node tests/builder-live.cjs --from-team --resume-draft --signed-in --require-check` reproduced a negative cart total in a disposable checkout. Two selected passages survived a backend restart. The excluded passage stayed out of all four agent prompts. A branch switch invalidated the first Builder approval. Only the revised, approved proposal ran with write access.

Lead, Builder, Tester and Reviewer each sent one note. Each subsequent agent replied to the preceding agent. Three independent checks passed, including the criterion copied from Team. Only `price.mjs` changed. The original thread showed one status reply after reload and linked to the review. The run took 125 seconds and ended awaiting human approval.

## 29 December 2026 · Browser to Team

After building, `node --experimental-strip-types tests/browser-live.cjs --team` uses a temporary cart, an isolated workspace and two signed-in read-only Codex turns. The smoke run selected a single HTTP 503 in Browser diagnostics and opened an editable #engineering draft. The operator added the contradictory cart label. No job started before **Ask both**. Tester suggested a stubbed stock lookup. Reviewer received that answer and suggested checking for a transient success label and an unchanged cart quantity. Neither launch received a browser grant or the unselected console error. The agents proposed tests without running them.

## 29 December 2026 · Team picker and Codex history

Build with `pnpm build`, then run `node --experimental-strip-types tests/team-picker-live.cjs`. The default run uses the fixture. Add `--signed-in` to use two real Codex turns. Each run prints a private directory containing screenshots and a journal. Set `FACTORY_EVIDENCE` to choose its parent.

In the signed-in run, choosing and reordering speakers left the draft unsent. Builder identified the negative total and Reviewer received the exact answer, then reported a failing regression assertion. Both read-only jobs recorded ephemeral starts without resume handles. After a server restart the exchange showed the question and both replies. Following the quote focused Builder, with two jobs total and unchanged source. This checks the Factory journal and launch behavior. It does not inspect the Codex desktop history.

## 29 December 2026 · Promoting Team guidance during delivery

Run `pnpm build` then `node --experimental-strip-types tests/builder-live.cjs --from-team --resume-draft --signed-in --promote-check` with Chromium and a local Codex login. This runs one real four-turn cycle and authorizes one reviewed Builder edit in a temporary Git checkout. The evidence directory contains screenshots, the run journal, independent test output and the actual patch.

The 122-second signed-in run restored a saved brief after restart. During Lead, the operator sent guidance to verify a one-cent balance and made it mandatory. The original receipt remained intact. Switching branches invalidated the first approval. After refreshing and approving the updated proposal, only Builder wrote files. Each later agent replied to the previous speaker. The checkout retained its original tests and commit, and only `price.mjs` changed. All three tests passed and an independent assertion verified that 200 minus 199 returned one cent. Reviewer recorded passing evidence for the new check. After reload, Team opened the exact Builder and Reviewer transcripts. The goal awaited human approval.

The live screenshots showed the original and required versions of the same instruction separately. A subsequent UI change combined those same-turn receipts. The project chat browser fixture covers this presentation and lost HTTP acknowledgements. The SQLite Builder tests cover promotion during an already running review, rejection of stale or changed instructions and a fresh review cycle after restart.

## Continuing a channel exchange · December 30, 2026

After a production build, `node --experimental-strip-types tests/team-picker-live.cjs --channel --recent --signed-in` used two real, read-only Codex turns in a temporary checkout. Omit `--signed-in` for the local fixture. Set `FACTORY_EVIDENCE` to keep the screenshot journal in a chosen directory.

The first answer was −300 for `payable(200, 500)`. Searching for `payable` and opening the answer started no work. The follow-up asked to swap the arguments and returned 300. SQLite held two completed ephemeral jobs. After a full service restart the quote still led back to the question, no additional job appeared and the source file was unchanged.

For UI review, exercise `src/team/RecentAnswers.tsx` in the Team channel header with `tests/recent-answers.spec.ts`. Check the empty composer shortcut, search, focus after selection and Escape, channel and thread draft preservation, and two different speakers in one conversation. The picker lists up to 30 verified answers per public channel. A changed selection requires reopening the picker.

## Team replies, motion and macOS window controls · December 30, 2026

Two signed-in checks ran against disposable checkouts. The first used
`node --experimental-strip-types tests/team-picker-live.cjs --channel --continue --signed-in`.
Lead returned −300 for the original checkout and 300 when asked to swap the arguments.
The second message carried the selected exchange automatically. Both answers survived
a restart with two jobs total. The test took 24.7 seconds.

In the second check, `node --experimental-strip-types tests/team-picker-live.cjs --signed-in`,
Enter sent the question to Builder and Reviewer. Reviewer received Builder's exact
answer and the live quotation pointed to Builder. Both replies survived reload.
The two read-only turns took 39.8 seconds including restart. Both tests verified
that the original source was unchanged. Real response times vary.

For UI review, open Team and exercise `src/team/Team.tsx`, `AskBar.tsx`,
`MessageBar.tsx` and `messageGrid.css`. Send a typo, correct it, queue a pair,
then type “What if we swap those?” and clear the suggested reply. Check the
thread branches at 1× and 2× with `tests/reply-rail.spec.ts`, including the
reduced-motion path for `src/components/ui/changing-text.tsx`. Follow-up
recognition uses English phrases and only the most recent eligible exchange.

Run `pnpm desktop:build && node tests/mac-titlebar.cjs` on macOS to exercise
`desktop/main.ts`, `desktop/update.cjs` and `src/workspace/titlebar.css`.
The development Electron window reported native controls at (14,14), a 42px
toolbar and clickable search with the rail expanded, collapsed, narrowed to
an 800px window and restored. Renderer screenshots omit native traffic lights.
Check the packaged build visually in fullscreen and windowed mode before release.

## Queued follow-ups · December 30, 2026

`node --experimental-strip-types tests/team-picker-live.cjs --signed-in --channel --queued`
sent a follow-up at 2.3 seconds with the initial Lead turn still in progress.
One job had been requested. The second request included the original question
and its verified answer as the reply target. The answers were −300 and 300.
At 25.4 seconds both replies were present after restart, with two read-only
jobs in total, intact quote navigation and unchanged source.

For UI review, use `src/team/Team.tsx` and `src/team/ReplyTarget.tsx`.
Ask Builder a question in general, then type “What if the price is zero?”
while Builder is typing. Check the quoted question, clear it to restore
Lead, then retype and queue it. The browser case in `tests/channel-replies.spec.ts`
also posts an unrelated billing note and checks that it stays out of the request.
Only single-agent, top-level channel questions offer this pending target.
A missing answer, replaced job, ambiguous source or wrong project must never
fall back to a fresh unrelated question.

## 30 December 2026 · Channel threads and queued follow-ups

The single-question restriction above now extends to a chain of single-agent
answers. In two signed-in runs of
`node --experimental-strip-types tests/team-picker-live.cjs --signed-in --channel --queued --chain`,
the operator asked for the result of a local cart calculation, swapped the
arguments, then asked for the second result minus the first. Both follow-ups
were submitted while the preceding answer was pending. The three results
were −300, 300 and 600. Each run recorded three ephemeral read-only jobs,
unchanged checkout bytes and no replay on restart. The second run used the
new composer and took 33 seconds through restart. The screenshot journal
is local under `message-navigation/picker-LQW4hP`. The test uses a disposable
project and does not verify write-capable sessions.

UI review covers `src/team/ChannelOverview.tsx`, `MessageBar.tsx`,
`EmojiPicker.tsx`, `ReplyTarget.tsx` and `Team.tsx`. At 1440px, open Reply,
switch between two channel messages with unsent drafts, and press Escape.
Check restored focus, scroll position and each draft. Resize the thread and
check that formatting, emoji insertion and the discussion action stay reachable.
At narrow widths the overview moves out of view. Use the queued follow-up case
in `tests/channel-replies.spec.ts` to inspect the context preview with an
unrelated post in the channel. The unrelated post must be absent in both
the preview and request. The preview can only show the earlier answer once
it has been verified.

## 30 December 2026 · Handoff navigation

Open the Team rerun fixture in `tests/team-rerun.spec.ts`. Expand Agent
handoffs and select the Builder session following operator guidance. Check
the recorded sender, recipient, evidence counts, previous Reviewer and next
Tester in `src/team/DeliveryReply.tsx` and `src/transcript/Handoff.tsx`.
The local screenshots are `message-navigation/retry-assignment.png` and
`retry-assignment-mobile.png`. The specialists case in `tests/factory.spec.ts`
also follows the Reviewer link back to the Builder in a two-speaker chat.
The browser runs here use the fixture runner. The source resolver in
`src/team/handoffView.ts` treats missing, ambiguous and mismatched sessions
as unavailable. The evidence counts summarize recorded work and do not
certify the current checkout.

## Conversational delivery trials

These are individual signed-in Codex runs on local Git fixtures. Times measure the observed wait after confirmation unless otherwise noted. All changes stopped before a real merge or deployment. The counts describe the listed cases only.

| Task | Operator effort and elapsed time | Observed result |
| --- | --- | --- |
| Empty cart charge | Report in general, confirmation and one request to preserve the mixed-cart API. Offer in 8 seconds, result in 2m 17s. | Both reviewers passed five checks. A separate quantity matrix improved from 68/100 to 100/100. |
| Shipping threshold | Answered one question with “5000 cents.” Result in 2m 37s. | Seven tests passed. A preference for Given When Then names carried over from another checkout. |
| Free local pickup revision | One requested change and one manual retry, 2m 34s on retry. | The first attempt dropped tests and was held. The retry retained seven checks and added six. A separate matrix passed 48/48. This prompted an automatic test-preserving retry. |
| Counter with Undo | From Welcome, opened a second project, asked the manager, confirmed, stopped and resumed. 2m 41s to sign-off after resume. | Stop took about 2.2 seconds and left the checkout clean. Two reviewers passed and browser QA exercised eight actions, including keyboard use and Undo at zero. |
| Capacity limit on a linked issue | Asked for a sprint story, sent the prepared discussion, answered “3 guests.” and confirmed. 3m 55s after confirmation. No manual fixes. | Two reviewers passed four tests and QA exercised 12 browser actions. The same issue, owner, sprint and estimate survived reload in Review. An independent simulation against the selected preview matched the expected count and disabled controls for 4,096 length-12 Check in / Undo sequences, 49,152 transitions. |

An earlier historical Factory bug required four manual actions and a 237-character report. That run took 10m 13s. It passed 14 focused tests and 11 browser checks, with 17/18 combined held-out unit checks. The remaining expectation concerned internal object identity. It was a different task and is not a controlled speed comparison.

The board trial created an active sprint and epic in a manager DM, with a three-point frontend story and a two-point browser-testing task. Reopening the board preserved all links. A separate tally trial required a manual browser recheck when the first evidence was inconclusive. The subsequent five browser steps passed on the same tree.

Automated regression tests use simulated agent responses where indicated. In particular, approval tests use real temporary Git repositories with fixture check receipts. They exercise rejected transitions, late blockers, changed briefs and recovery without authorizing publication of a user project.

### Issue handoff and office checks

The independent review flagged a stale candidate after a late issue edit. The service checks the persisted board again at both release entry points. The revision form includes the exact brief displayed to the operator. A newer edit invalidates submission, and unrelated chat steering preserves the old snapshot.

- `tests/production-approval.test.ts` checks that a stale brief or late blocker leaves the temporary checkout unchanged. `tests/production-ui.spec.ts` exercises a changed issue, requested revision, renewed checks, explicit local test merge, reload and one card in Done. The manual batch fixture checks that the merge command and verification button disappear during a hold.
- `tests/department-seating.test.ts` checks clearance, orientation, paging and live assignment states. `tests/floor-departments.spec.ts` exercises camera panning, recentering, all four departments, person focus, Escape and label hit testing at 320 pixels. `tests/overview.spec.ts` checks that opening or resuming a manager draft starts no job.
- The final local run passed 1,093 unit tests and 302 integration tests. The focused Chromium group passed 31 cases. After further framing and accessible-label edits the six floor cases and five board cases passed again. axe found no WCAG 2.0 or 2.1 A/AA violations in the sampled office and board views at 320 and 1,580 pixels. Automated scans do not cover all accessibility requirements.

## 31 December 2026 · From a check-in bug to sign-off

### Signed-in trial

In a disposable Git project, one DM asked the delivery manager to fix overbooking in a workshop check-in page. The brief covered a three-guest cap, Undo, a 320px layout, the existing visual style and dependency-free regression tests. The manager offered a scope after 9.6 seconds. “Yes, please!” started the work. No one selected a model, assigned people or ran a command on the team's behalf.

- **First handoff** took 4m 06s after confirmation. Independent reviews and 17 browser actions passed. An outside reviewer held Enter on Check in. At capacity, focus transferred to Undo and the same keystroke removed the guests. Both automated checks and a separate click-only simulation had missed this.
- **Correction** took 4m 46s after a single change request in Team. The revised handoff reported four tests from each reviewer and 14 browser actions. The replay included a held Enter on Check in. The checkout remained clean at its original commit with the decision pending. No sample merge, push or deployment was approved.
- **Independent verification** covered nine held-key cases from counts zero, one and two at 320, 390 and 1,024px. The revised app stayed at three through release. A new press deliberately undid one check-in. Touch emulation at both phone widths passed. At 320px the controls measured 111 × 44 and 87 × 44 pixels. An exhaustive 4,096 length-12 sequence simulation matched the expected count and disabled state across 49,152 DOM actions. This is a single-page count that resets on reload and is not synchronized across devices.

The requested work needed one brief, one confirmation and one round of corrective feedback before sign-off. These times describe one trial. It did not demonstrate unattended success on the first attempt.

### Prevention and regression coverage

The automatic narrow-screen keyboard check was added after that trial. Running the two saved outputs back through Chromium rejected the original cross-activation before agent review and found no cross-activation in the revision. The automatic repair path and its limit are tested separately with fixture responses. No additional live model run is counted for those checks.

- `tests/production-browser.integration.ts` drives real Chromium on isolated HTML. `tests/production-qa-session.test.ts` rejects a click or the wrong held-key target as evidence of a requested hold.
- `tests/mobile-delivery.spec.ts` opens Team directly at 320 and 390px in touch contexts. `tests/floor-life.spec.ts` uses a simulated active delivery with real WebGL rendering to check walking, the meeting, camera tracking, pause and return to the desk. Office animations are never evidence of agent actions.

Local validation passed TypeScript, the renderer build, 1,105 unit tests, 309 integration tests and 50 distinct focused Playwright cases across the final runs. One screenshot retry test timed out during concurrent video encoding. The complete integration rerun passed. Two review tests used literal role names and now check the actual assigned session IDs, names and cycles. The approval assertions passed again with those changes.
