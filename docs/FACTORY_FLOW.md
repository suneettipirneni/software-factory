# Reviewed delivery

## Independent review in coding sessions

In an ordinary **Workspace write** session, Factory checks proposed edits before handoff. The conversation shows each independent read-only review, its commands and findings, and any correction by the original engineer. A pass needs an executable check beyond the builder’s initial passing checks, reruns of outstanding failures, and a matching project snapshot. The receipt describes the checkout at review time. Later edits can change it.

**Stop** interrupts the active turn. When **Retry independent review** appears, it starts a fresh review of the current checkout in the same conversation. Repeated findings or unchanged corrections stop the loop. There is no fixed cycle limit. The project stays read-only during independent review. Only private scratch is writable for tests. A missing or unstable checkout leaves verification unconfirmed. Managed goals keep their own review workflow.

## Team goals

In **New goal**, choose **Team workflow** for automatic or standard delivery, or [Compare builds](PRODUCTION.md) for independent implementations, blind comparisons and a shared landing queue. Goals lists both kinds of work. New team goals retain a snapshot of the decisions in **Knowledge → Project skills**.

Start in Team, select **Plan goal**, choose the messages or excerpts that matter, then enter one observable requirement per check. For manual checkpoints, choose **Use standard delivery** and enable **Review Builder handoffs**. Allow workspace edits only if you want the Builder to change files. Saving the draft starts no jobs.

## Automatic review

Fresh team workflows start with **Automatic review**. After all three project skills are saved, a blank New goal opens on Compare builds. Saved drafts, repair worktrees and explicit pipeline choices keep their own settings. Switching between pipelines resets edit access. Workspace edits start off. Enabling them authorizes the Builder for the whole run, including retries. A read-only Lead plans once, then each cycle runs a Builder, three fresh Tester jobs for behavior, boundaries and regression, and a fresh Reviewer. The four checks run serially. Fresh goals default to **No maximum**. Work continues until verification succeeds, progress stalls, input is needed or you stop it. You can choose a maximum number of cycles.

On new automatic goals each Tester has to contribute a distinct executable check. Required reruns still count toward closing failures. A shared suite alone cannot satisfy all three assignments. Search, syntax checks and inspecting the diff are supporting work. The harness compares command invocations and runner output. The Reviewer judges whether the probes cover different risks.

If evidence is missing, the same agent can continue in its slot with the same permissions while the set of missed tests or open milestones shrinks. Repeating a gap without progress stops for guidance. A Reviewer reporting all criteria passed alongside one failed tool and no recorded suite failure gets a fresh read-only review before another edit. The failed turn stays in the journal. A fresh pass still has to satisfy the review gates.

Open **Team → Waiting on you** to jump to the exact message for a pending decision. A final review shows the current cycle’s artifacts alongside the Reviewer’s report. Inspect an image or recording there. For a single eligible Builder demo, approve directly in the viewer. Choose **Review delivery** for a detailed review. Viewing a file alone never signs off a change. Approval clears the request. Reopening the delivery restores it.

To interrupt one assignment in Goals or its expanded Team thread, choose **Cancel turn**. The goal holds at that assignment. **Retry** repeats just that slot in the same cycle. Goals lets you add guidance. Team leaves your unsent draft alone. For a cancelled read-only turn, **Waiting on you** links to the retry in the agent thread. Cancellation leaves any partial edits on disk, so check them in Goals before retrying a writable Builder. If Builder review is enabled, retry requires fresh approval. The cancelled transcript moves to History when its replacement starts unless you have review work on it.

Before any Builder runs, the Lead must cite an observation from its own read-only turn. Expand **Plan and proof → Current behavior** to see the command, exit code and literal excerpt. A missing or unmatched excerpt returns to planning. Repeating the gap without resolving another plan requirement blocks the goal. An operator can then resume planning. This applies to new automatic and reviewed plans. Previously saved plans keep their original rules.

For new automatic goals, the Lead assigns distinct tasks to Builder, Behavior, Boundaries, Regression and Reviewer in pipeline order. Every original acceptance check must be assigned to at least one Tester. Invalid assignments follow the same progress checks as missing observations. Each worker receives its own task plus the full plan. The assignment stays fixed across cycles. Feedback, corrections and required reruns remain additional obligations.

Select a stage in the graph to see its assignment. Expand **Assigned checks** in the transcript or Team handoff to read the original criteria. Automatic signoff compares the current cycle’s recorded assignments and prompts with the accepted plan. This verifies routing and declared coverage. It cannot judge whether a particular assertion tests the right behavior.

Every check needs executable evidence. Missing proof, a failed criterion even alongside PASS, or an outstanding rerun prevents approval. The harness returns the findings to the Builder while the operator’s chosen cycle budget allows it. Repeated failures can pause for guidance. Repairs keep their separate approval requirements.

The running local service records a passing, untouched delivery alongside the final checkpoint, even when the browser tab is closed. It replays the three Tester journals and the Reviewer journal before approving. Keep the service running until the goal finishes. Quitting the desktop app stops its service. Open **View delivery record** for the evidence or **Reopen for review** to take over. Manual notes, edited checks and review threads leave the decision with you. Nothing merges or publishes. Visual checks depend on browser access and the task. Videos are optional by default.

### Human decisions

In **Team → Waiting on you**, open a visual review or checkout recheck. Type a correction in the goal thread. **Enter** posts a normal message. **Send to Builder** requests changes and starts the displayed cycle with the original Builder access. The team receives your note, and the next Reviewer must verify the correction. A restored draft or a change of turn requires you to confirm the recipient first. Text written while the handoff is saving stays in the composer.

This shortcut accepts up to 3,000 characters of plain feedback for an untouched automatic review with a remaining cycle. Clear any reply quote or file references first. For edited reviews, use **Review delivery**. If the request is unconfirmed, check **Team → Waiting on you** before trying again.

For an untouched automatic review with visual proof enabled, Factory fills in the passed checks and evidence from the final Reviewer and three independent Testers. Opening the review saves nothing. If there is a single Builder demo, play it from the final Team message, the latest cycle in Goals or the review desk. After playback starts, select the passed check count to see the criteria. **Verify demo & approve locally** records the visual confirmation and approval together without leaving the current page. Use this only after checking the behavior. Closing the viewer leaves approval pending. The full review remains available for individual checks, missing recordings, operator edits and discussion.

If another cycle is available, select **Request changes** while playing the demo. Factory pauses the video and pins the current time. Describe the correction, check the next cycle’s permissions, then choose **Send to Builder**. The Team revision links to that moment in the original recording. The next Builder, Testers and Reviewer receive the timestamp and your note. Describe what you saw in words because the agents receive a text reference to the recording. A saved request can be recovered from the original Reviewer message.

When the next recording is ready, start playback to see the last requested change beside the approval controls. Open the check count for the full notes. To compare against the original, expand **Verify all changes requested** under **Goals → Acceptance criteria** and replay the marked moment. This historical clip cannot approve the new delivery. The full review also shows the correction under **Checks & evidence**.

You can also add review notes or leave unresolved patch comments. On an eligible automatic review, **Send to Builder** posts the feedback to Team and starts another cycle with the original workspace permissions. The correction becomes a required check for later reviews. Factory verifies the saved feedback and final job before dispatch. If the response is lost, it looks for that exact request before reporting success. A gated Builder, unavailable cycle or concurrent goal keeps the separate handoff path.

### Recovering a revision

Open **Team → Waiting on you → Revision** and check the feedback, access and cycle number on the Reviewer’s message. New text in the composer stays separate.

- **Start revision** sends the saved review for a new cycle. **Edit review** returns to the review desk first. A gated Builder shows **Prepare revision** and still needs approval.
- **Resume revision** appears when the handoff is already saved but the next assignment has not started. It uses the original feedback and permissions. It cannot resume a different cycle or add a second handoff.

If the next assignment already started, check its status in the thread. Open Goals for later interruptions, exhausted budgets or unavailable requests.

### Independent reruns

New reviewed and automatic goals carry recognized standalone test failures from the Lead into the Builder and first Tester briefs. For example, if the Lead reproduces a failed checkout test, the first Tester must rerun that command and show the same case passing. A Builder pass, a different Tester or a renamed or skipped case cannot clear it. Every correction cycle needs fresh Tester evidence for earlier failures. Existing saved goals retain their original rerun policy.

For new automatic goals, Factory fingerprints the contents and file modes of files reported by Codex Builder file-change events. It checks them again after each completed Tester and Reviewer. A changed or unreadable file puts local approval on hold even if every check passes. **Team → Waiting on you → Recheck Builder files** opens the report. Earlier results stay available for comparison. Verify the current files and supply evidence, or request another cycle. A new Builder pass starts fresh verification including paths reported in earlier cycles.

The check covers up to 16 regular files of at most 512 KiB each inside the checkout. Missing files, sensitive paths, links, nested repositories and unsupported names require inspection. In folders without Git, shell edits without file-change events can escape detection.

In a Git checkout, Factory also compares two local observations after the Builder and after each completed verification turn. These bind the branch, commit, staged entries and metadata for dirty or untracked paths, including changes made from the shell. Factory retains a digest and does not open untracked files for this check. Hidden index flags, conflicts, unsupported files, an interrupted read or a changing checkout hold the decision. The limits are 256 status entries, 1,024 path components and an 8 MiB index listing. From **Team → Waiting on you → Recheck Git checkout**, open the review and choose **Inspect working tree** to examine the current diff alongside the decision.

If a file or checkout changed, open the request in **Team → Waiting on you**. Choose **Recheck & auto-approve** on the Reviewer’s message to stay in the thread. For a closer look first, choose **Review delivery** and use the same controls there. The original message tracks progress, marks the old report as superseded and links to the latest decision. This starts three fresh Testers and one Reviewer, all read-only. They use the current files and original acceptance criteria. Only a stable, passing result can be approved locally. The previous report stays in the graph as superseded. Previously failing tests must pass again on this checkout, including the original named cases.

By default, a failed recheck pauses for guidance or stops at the cycle limit. If cycles remain, select **Return failures to the Builder** to continue automatically. The control shows the original Builder access and remaining budget. A failed test or acceptance criterion goes back to the Builder for correction, then through fresh independent verification. Existing Builder approval gates still apply. Missing evidence alone, changed assertions, another checkout change or an operator pause prevents automatic repair.

While the checkout is on hold or a recheck is running, **Earlier evidence** keeps the previous report visible on request. After the new review, **Compare cycles** distinguishes the superseded report from the recheck even when both ran in the same cycle. Team keeps the earlier findings in review history.

This shortcut is available once per automatic goal, including at the cycle limit. Edited reviews, visual decisions, changed test assertions, repair worktrees and unavailable file or checkout observations keep their existing manual review requirements.

An unrelated local edit can trigger review. Ignored files and changes inside submodules are outside this Git check. Coarse timestamps can hide a same-size rewrite. Changes made and reverted between observations or edits after the last read can escape detection. The receipt records the verification at that time. It does not lock the checkout.

For new automatic goals without visual review, Factory also fingerprints the original test file for a recognized single-file failure like `node --test total.test.mjs`. It compares the bytes at matching rerun checkpoints and final review. If the file changed or could not be checked, the delivery stays in Review. Inspect the assertions and approve once or send feedback to the Builder. Factory prepares the passing checks and evidence and preserves your edits.

This check covers up to eight regular local JS or TS files of at most 512 KiB each. Symlinks, sensitive paths and files outside the checkout cannot be verified. Commands like `pnpm test` still use the existing rerun policy. Checkpoint comparisons cannot detect edits made and reversed inside one turn or changes in imported helpers.

In **Goals → Acceptance evidence**, open **Failure** to see the originating command or **Incomplete rerun** to inspect a skipped case. After the cycle limit, choose **Guide one more cycle** to supply a correction. Team shows the linked attempts without copying command output into the channel.

When a Builder appends a regression and runs it in one command, the Tester must avoid repeating the edit. For a literal single-line `echo` append followed by `&& node --test` on the same file, a named failure can be cleared by a standalone run that passes the same cases. A compound pass cannot substitute for that standalone run. Other setup, filters and environment changes are outside this equivalence rule. The original command remains in the transcript.

### Visual proof

Turn on **Review visual proof** in New goal when the result needs a visual check. The harness asks the Builder to exercise the real app and attach a recording when permitted. Read-only agents cannot create recordings. Testing, independent review and retries continue as usual. Local approval waits for the operator even after a clean verdict.

If the agent cannot start a browser, open the trusted local app in **Browser**. Choose **Record**, exercise the acceptance path and choose **Stop → Review clip**. Compare the visible result with the criterion. **Save WebM** keeps an operator copy locally. The clip contains sampled preview frames and can miss brief transitions. It excludes audio, desktop windows and Factory controls. The recorder stops at 60 seconds and rejects clips over 16 MiB.

To keep the recording with a delivery, play it in **Browser → Review clip**. Check the footage for sensitive details. Select **Attach to review** and choose the goal by title, cycle and Reviewer session. Factory saves a copy in the current checkout and opens Review beside Browser. Only pending visual reviews in this project are offered. This action does not mark any checks verified. If the response is lost, retrying the same clip for the same review reuses the saved bytes. Closing the dialog during a save stops navigation but the clip may already be stored.

In **Review → Visual proof**, choose **Verify per check** to match evidence to individual requirements. Use **Attach operator WebM** to save a recording from Browser or another trusted local tool. When the Builder supplied no recording, the upload button is also available directly on an untouched review. The file picker copies the selected file into the local journal immediately. Each final review can store up to eight operator clips totaling 32 MiB. Identical bytes reuse the same clip. Operator clips stay separate from Builder artifacts.

When you have multiple Builder recordings or are verifying per check, play a clip in Review and select **Verify checks with this clip**. Playback pauses. Select the behaviors you observed and confirm them together. Press Escape to discard the selection. The picker leaves previous assignments and unfinished observations alone. Use the dropdown beside a check to change its evidence.

A Builder can pass `checks` to `factory_artifact` with the one-based numbers demonstrated in a recording. The journal carries these suggestions into the work handoff and video checklist. They never select a checkbox, satisfy a test or approve a delivery. A recording with an out-of-range suggestion displays no hints.

For checks the clip does not show, choose **Other verification** and describe the observed behavior. Approval requires evidence for every row in this mode. Switching to **Whole goal** clears the per-check selections. Reopening a decision clears confirmations but retains the clips for that review. New cycles require fresh proof.

In Review, play the recording and confirm the observed outcome. Only a nonempty MP4 or WebM attachment from a completed Builder in this cycle is offered. If the demo is missing, incomplete or unplayable, verify the behavior another way and record what you observed, or request changes. The confirmation is a human statement. Factory cannot infer what a clip shows from its filename. Reopening clears the decision.

## What the standard reviewed harness enforces

1. **Plan.** A read-only Lead reports intent, current behavior, one to six proposed tasks, proof and risk. The Lead can repair an incomplete report in the same read-only slot. Repeating the same gaps without progress blocks the goal. A failed process or an explicit blocker takes the existing recovery or question path.
2. **Decide.** Review the proposed split, baseline, risk, target checkout, access and exact prompt. Request a revision, reject, or approve one Builder turn. The plan is untrusted context. Its bullets cannot create jobs, change the frozen roster, or grant permissions.
3. **Build and challenge.** Later assignments receive the plan even after older reports roll out of context. The Builder is asked to reproduce the issue and guard against recurrence. Tester and Reviewer each need their own current-cycle job with a successful executable check. The Reviewer must supply evidence for every requirement and a passing verdict. A prose claim alone cannot pass.
4. **Correct.** Failed tests, missing evidence and unresolved criteria return to a fresh Builder decision within the cycle budget. Named failures require named passes. Repeated failures can pause for guidance. Exhaustion requires an operator decision. Use Team to answer blockers or require an additional check.
5. **Review.** Success opens human review. Check the diff, command logs and relevance of the evidence. There is no automatic merge or publication.

New reviewed deliveries with Lead → Builder(s) → Tester(s) → Reviewer and separate agent IDs across roles use the saved `intent-v1` policy. Existing running goals, API clients that omit the policy, ungated deliveries, TDD and optimization pipelines keep their own rules.

## Scope

The [seven-layer workflow](https://x.com/0xcodez/status/2137946611636490336) informed the split between planning, execution and proof. This implementation runs serially in the selected local checkout. Proposed tasks are advisory. The harness checks report structure and command evidence. It cannot establish that a check covers the right behavior, prove an invariant mathematically or guarantee a screenshot represents the final change. Use separate worktrees for concurrent work and retain operator review for critical changes.

## Lead observations

The Baseline section must include one line beginning with `Observed: ` followed by 6–160 consecutive characters from a standalone inspection or recognized test command. A source expression or failing case name is enough. The output must precede the report in the same journal. A test exiting 1 can supply a baseline when its output reports failures. This does not count as a passing verification. The harness checks that the excerpt occurred, while the relevance of the observation still needs judgment.

## When a suite finds no runnable tests

Check the test path, filter, dependencies and skip conditions. Rerun the corrected selection in a standalone command with a test summary. For example, use `node --test test/price.test.mjs` and check the pass count.

When the harness recognizes an empty or all-skipped report, the same Tester slot (or the Reviewer in a reviewed delivery) needs a fresh passing summary. The gap survives a restart and carries into the next cycle. An unrelated silent check or a parallel run already in progress cannot provide it. A multi-package run can include empty packages when other tests ran successfully. A previous failure still requires its original command and any recorded case names. Runner formats vary, so inspect unfamiliar output during review.

## Reproduce

Run `pnpm test`, then `pnpm build` and `node --experimental-strip-types tests/builder-live.cjs --from-team --resume-draft` for the local fixture. Adding `--signed-in --require-check` consumes real Codex usage in a temporary Git checkout. The script prints the evidence directory. Its signed-in scenario checks a failing discount calculation, draft recovery, approval invalidation on branch change, the exact write prompt, three tests and an extra one-cent boundary condition.

## Standing seven-layer acceptance targets

Use the [0xcodez workflow](https://x.com/0xcodez/status/2137946611636490336) as a design target for the local Codex harness. These targets guide implementation and evaluation. A prompt asking for a behavior is insufficient proof that the harness enforces it.

| Layer               | Acceptance target                                                                                                                                                                                                   | Remaining gap                                                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent              | Before a write, show the problem, observed baseline, intended change, owners, dependencies, risk and reproducible checks. Return an incomplete plan for correction.                                                 | Baseline excerpts now match local output. Verify that the proposed work split addresses the observed problem.                                                                                         |
| Agents              | A read-only Lead assigns bounded pieces, tracks dependency order and consolidates each worker’s result and demonstration. Keep independent changes in separate local checkouts.                                     | Automatic stages have assigned work and coverage. Individual turns support cancellation and retry. Parallel checkouts and result reconciliation remain open.                                          |
| Signals             | Group equivalent incoming reports within one project. Wake work on a new signal, link its source and show an operator what changed since their last visit, decisions first.                                         | Verify duplicate suppression across sources and replay, plus a decision digest with links to the original messages.                                                                                   |
| Codebase            | When the same defect recurs, capture a failing example and introduce an executable repository rule or regression test.                                                                                              | Track repeated corrections across goals and verify the new guard rejects the old behavior.                                                                                                            |
| Cleanup             | Establish the guard before removing duplicate implementations. Check the affected callers and report remaining exceptions.                                                                                          | Record before and after counts with executable evidence. Avoid broad rewrites without authorization.                                                                                                  |
| Proof               | Exercise the real feature and attach a short recording per user-facing change. Four fresh non-author jobs challenge the result. Route failures back to the Builder and show the operator the final result.          | Visual review is opt-in and applies to a cycle. Builders can suggest acceptance checks per clip. Add autonomous capture for authorized previews and verify coverage against the original change plan. |
| Critical invariants | After the guard, cleanup and proof layers are dependable, model high-impact state changes such as permission grants and sync conflicts. Generate adversarial event sequences and retain replayable counterexamples. | Add systematic exploration and explicit invariant checks. Distinguish sampled tests from exhaustive verification.                                                                                     |

For each evaluation, record the checkout, role, cycle, commands, expected outcome, observed outcome and any remaining uncertainty. Include an interrupted or failing run alongside the happy path. Reopen the project and check that retry history and evidence still resolve to the correct work. A simulated failure establishes routing behavior only.

### Comparison goals

Goals applies the same review principles to independent candidates. The Lead must match its observation to command output and include the required test. Builders work in parallel on separate disposable copies of the pinned commit. Reviewers receive anonymous patches in opposite orders. Goals prioritizes open decisions and combines reports with the same normalized claim and acceptance target. Rule audits require five distinct passing mutation cases. The ticket tests visit every reachable phase and try every event.

Weekly review groups the same named failure on distinct tickets and links to their evidence. For a timed workload, the baseline, both implementations, each independent review and every landing host must report comparable samples. Semantic grouping, autonomous intake, proof that a cleanup preserved every caller and automatic recording remain open. The event tests cover the ticket graph, with separate examples for concurrency and repository state. See [verification notes](VERIFICATION.md) for the boundary between exercised behavior and simulation.
