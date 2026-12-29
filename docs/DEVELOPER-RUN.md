# Desktop developer workflow

This opt-in check exercises a real account and consumes model credits. It launches the packaged application with a disposable profile, a fresh database, two same-named Git repositories and a repair worktree. The harness permits workspace writes only on the disposable repair turn and its follow-up. The test creates local commits for the fixtures, makes no remote Git changes and never opens the operator's production workspace.

## Run

Use Node 24, pnpm, Git, a signed-in Codex CLI and a graphical desktop. Finish active work before quitting any other instance of the desktop app. Do not rebuild while the Playwright web suite owns the production bundle.

```sh
pnpm desktop:package
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/developer-live.cjs
```

The default executable is the unpacked Apple silicon build. Supply another packaged executable as the first argument when testing a different target. The script prints the evidence and scratch paths. Without FACTORY_EVIDENCE, the journal is inside the temporary scratch folder. Keep evidence private. Screenshots, traces and patches may include local paths, prompts and tool output. Exclude profile data and SQLite files from reports.

## Compare recurring runs

Reuse a private evidence directory. Every run gets a new subdirectory and a local report. The **Compare runs** link opens `comparison.md`, which includes the previous attempt and most recent earlier success in the same directory. Earlier failures keep their own journal and screenshots. When regenerating an older report, run `node tests/workflow-report.cjs path/to/run-XXXXXX`. It only compares earlier developer journals and excludes Team runs.

Use transcript lengths and worker positions to confirm change over time. A longer response can produce more samples without smoother rendering. For each new live turn, inspect median, p95 and maximum visible animation-frame intervals, counts over 100 ms and background interruptions. These measure opportunities for the renderer to paint. Screenshots, hardware, backgrounding and other applications can affect the results. Compare on the same hardware and reproduce stalls before assigning a cause. Missing samples are reported explicitly.

The 3D scene updates on the next animation frame. Each timeline records elapsed milliseconds and whether the selected worker matches the inspector. A mismatch lasting two seconds at one stage fails the run. The final review step waits for the worker's Review label even when the inspector finishes first. The worker may still be walking to the station.

## Inspect each stage

| Stage | Acceptance | Inspect |
| --- | --- | --- |
| Baseline | A normal discount works. An excessive discount produces a debt of ten cents. | baseline.txt |
| Selection | Same-named folders are distinguishable. Only the repair worktree receives the run. | 01-projects |
| Team | A channel brief appears in the editable launch prompt. Access starts read-only and the operator grants write access. | 02-planning and 03-launch |
| Builder | Test, inspect, edit and retest. Check command details against the actual failure. Look for streamed text, worker movement and consistent phase labels. | 04-builder screenshots, transcript and timeline |
| Verification | Independent tests pass, only the implementation changed, no staging or commits occurred and the original edit survived. | fixed.txt, fixed-contract.txt and repair.patch |
| Reviewer | Mark the repair reviewed. Open its thread in Review and follow View patch to the exact revision. Verify the open comment blocks approval. Request changes and send the note on the same transcript. | 05-comment and 05-location |
| Revision | The agent adds a boundary test and reruns the suite. Filter to Unreviewed. Check that the repair retains its mark and the new patch remains visible. | 06-revision and 06-new-file |
| Delivery | Check cumulative files separately from current-turn verification. Require closed comments, a checked criterion and evidence. | 07-review, retested.txt and delivery.patch |
| Feedback | Verify the reporter, failed assertion and suggested repair. Jump from Team to the same finding. Save resolution notes and queue a follow-up. | 08-notice and 09-team |
| Export | Unreviewed export is unavailable. Review each diff and confirm the downloaded bytes equal a full-index Git diff. | 10-tree, 10-export and factory.patch |
| Delivery worktree | Stage both reviewed files on a separate branch. Compare the new index to the exported bytes, require a clean unstaged diff and rerun 36 independent cases. The repair index stays untouched. | 10-transfer, 10-staged, 10-delivery and delivery-contract.txt |
| Scope | No original conversation or friction appears in the sibling. Its files are still untouched. | 11-isolation |
| Recovery | Restart the packaged application and reopen the repair worktree. Check approval, reporter and resolution. | 12-restart, 13-resolved and 14-report-back |
| Replay | Apply only the downloaded patch to the independent baseline. Rerun tests and a separate price and discount matrix. | replay.txt and replay-contract.txt |

Open index.html for a visual timeline, or read JOURNAL.md for the elapsed times. Keep the report and its neighboring files together. Compare command details, rendered labels, assistant text, diff paths and test output. Distinct text lengths and worker positions show incremental progress. They do not measure frame rate. Evaluate animation quality separately. A missing screenshot for a short-lived intermediate phase may reflect sampling. Never infer a passed phase from an empty log.

## Repair loop

On failure keep the original journal, failure screenshot if available, stack trace, fixture and remaining steps. Identify whether the mismatch is in the product, test assumptions or environment. Assign a narrowly scoped fix with reproduction evidence and expected transitions. Have the UI thread inspect visible changes. Rerun the focused test and repeat the affected workflow from a clean fixture. A resumed run should record the interruption and any stages reused. Keep independent evidence for the original failure and the correction.

For browser control, run `node tests/browser-live.cjs "$PWD/release/mac-arm64/Factory.app/Contents/MacOS/Factory"` separately. This spends one additional turn. Use a freshly rebuilt app. Set `FACTORY_EVIDENCE` to a private output directory for the journal and two screenshots. The script uses a throwaway profile, database, checkout and local cart. Confirm one addition in the page title, one Codex click in Browser activity, the updated label in the transcript and control returning to the operator. Use the deterministic integration and browser suites for additional coverage of stopped jobs, reconnects, invalid permissions, failed gates, GitHub reads and multiple agents. Do not count fixture responses as live model runs.

## Recover an active Team exchange

Run this additional paid scenario separately when investigating handoffs or reconnects.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/team-recovery-live.cjs
```

The fixture has an asynchronous search race. Inspect the pinned source, move it to an engineering draft and reload before sending. The saved draft must retain its location with zero launches. Start two read-only roles. The harness withholds the launch response from the first window after the backend accepts the request. Reload and check that the exact job reappears and the reply arrives once. Verify that the launch count stays at one until the operator resumes. Reviewer should address Builder’s proposal with a concrete test. Inspect attribution in the transcript. Reopen the same database and verify exactly two launches and an unchanged source file. Compare the journal and screenshots with `launches.json` and `thread.txt`. Keep any failure evidence alongside retries.

The Builder must also leave one local finding with `factory_team_update`. Confirm that the journal contains the correct author and originating job before resuming. Compare the actual note in `relay.txt` with the original transcript. The test checks the exact attributed note occurs once in the Reviewer request. An addressed final answer alone does not demonstrate note delivery.

For an account-free package check, run `node tests/desktop-smoke.cjs` after packaging. The check creates a temporary Git repository, saves a project and reloads the window. It swaps the temporary Git directory, expects the old window to lose access, restores the original and checks ownership in SQLite after exit. It expects zero model runs. Record frame intervals separately from pass or fail. Run the signed-in workflow separately to evaluate agent behavior.

## Check steering during a command

After packaging, run `FACTORY_EVIDENCE="$HOME/Factory QA" node tests/steer-live.cjs` to spend one signed-in, read-only turn in a disposable checkout. The script sends a calculation and random marker while the model is reading a file. Inspect the three screenshots and the ordered event timeline. A pass requires the marker and result in the final **assistant** message, an unchanged fixture, exactly one job, one matching steering event and one completed turn. The screenshots are local and may contain project context.

For a no-credit recovery check, run `node tests/desktop-smoke.cjs` against the same package. It uses an isolated account directory, creates a local Team post, follows the thread, quits and starts Factory again. It checks the restored subscription in the renderer and SQLite. A nonzero job count fails the check.

### Optional public GitHub check

Run `node --experimental-strip-types tests/github-live.mjs` with an authenticated GitHub CLI. The script reads public cli/cli data and selects a small open PR. To repeat a particular case, append a PR number from the first 35 open results. It reads the patch twice around the checks and review discussion, then builds a single-file draft in memory. Save the resulting counts and revision in the run journal. No prompt is submitted and nothing is posted. An empty checks or threads list exercises only the empty state. Repeat with an active discussion for coverage of populated results.

### Isolate first draw from interaction timing

For a local GPU-enabled run, create the evidence directory and use `FACTORY_PROFILE_FLOOR=1 FACTORY_EVIDENCE="$HOME/Factory QA" node tests/desktop-smoke.cjs` after packaging. Capture standard output with the journal. This optional mode expects the WebGL scene to render. It records the first observed ready state, waits another 250 ms, then takes a screenshot before clicking. A fallback or a 15-second timeout fails this measurement.

Renderer startup times are milliseconds from navigation, excluding Electron process startup. The reported control and first draw times are upper bounds observed by the test. Buffered long tasks are pairs of start time and duration when supported. Frame sampling starts once the controls are available. Run the regular smoke test separately to exercise clicks during startup.

### Steer from a Team thread

To exercise live steering through Team, set `FACTORY_STEER_FROM_TEAM=1` when running `node tests/steer-live.cjs`. This variant uses one signed-in read-only turn. During the running command, open its original Team thread and send a correction with **Steer session**. Verify that the correction appears once as a Team receipt, the matching draft clears, and the transcript contains the same text. The receipt sequence must fall between command start and completion. Check the final answer for both the negative total and a fresh marker. The script records a local HTML timeline and ordered event metadata. Use a fixture run to exercise rejected, uncertain and duplicate delivery without spending additional turns.

## Recover a running turn

Build once with `pnpm run build`. The first command below uses a deterministic CLI and a temporary disk-backed checkout. The second is opt-in and spends one signed-in read-only turn. Both launch Chromium against an isolated service and print the evidence directory.

```sh
node --experimental-strip-types tests/backup-live.cjs
node --experimental-strip-types tests/backup-live.cjs --signed-in
```

Open the generated `index.html`. Check the live command on the floor, the workspace backup receipt, the recovery path at 320 px, and the finished session. Reload the old URL against the recovered database on the same port. Opening the current workspace must reveal the interrupted transcript. The new draft must contain the original title and default to read-only. Verify the original events begin with the exact snapshot prefix and the recovered database contains that prefix alone. Both runs assert one launch, unchanged source and no renderer errors.

The script removes its disposable databases and repository after the test. Screenshots and journal entries remain. To recover a real project, use the [operator instructions](../README.md#back-up-and-recover-a-workspace).

## Exercise knowledge across sessions

Build the web app first and use an isolated evidence directory. The first command after the build runs with the local Codex fixture. The final, optional command spends one signed-in read-only turn in a temporary checkout.

```sh
pnpm build
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/knowledge-live.cjs
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/knowledge-live.cjs --signed-in
```

Open the local `index.html` beside `JOURNAL.md` and keep the screenshots in the same directory. Follow the message from Team through selection, queue, revision comparison, live transcript and reload. The signed-in test requires a generated policy ID found only in the selected note, a ledger calculation and a recorded read command. The persisted first prompt must contain the approved revision and exclude the unsent draft. The disposable fixture tests a small arithmetic defect. It does not measure model quality across repositories.

## Verify a Builder handoff

Use a private evidence directory. The default run uses fixture replies and a disposable Git repository. It checks a branch switch at the same commit, approval after a refresh, the live job count, a second cycle, cancellation, decline and persisted history. It also checks the approval button at 320px.

```sh
pnpm build
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/builder-live.cjs
```

The optional signed-in run spends four Codex turns. Only the Builder receives write access in the temporary checkout. It fixes a negative total in a price calculation. Tester and Reviewer receive read-only sessions. The script runs its own tests, checks the changed paths and saves the patch before removing the disposable checkout.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/builder-live.cjs --signed-in
```

Open the generated `index.html` beside `JOURNAL.md`. Check the run label before comparing results. To rebuild a gallery from existing evidence, run `node tests/workflow-report.cjs "$run_directory"` with the path to the directory containing the journal. Compare the original request, edited instructions, failed approval, refreshed branch and decision history. The signed-in run should finish awaiting human review. The fixture should stop on a declined second cycle. Neither publishes a branch.

## Start a delivery from a discussion

Use the same throwaway checkout and verification steps as the Builder handoff check. Add `--from-team` to start from an operator message and leave an unrelated reply out. The first command uses fixture responses. The second spends four signed-in Codex turns on the single checkout.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/builder-live.cjs --from-team
FACTORY_EVIDENCE="$HOME/Factory QA" node tests/builder-live.cjs --from-team --signed-in
```

Check the before and after test output, the patch, each recorded prompt, branch drift refusal and the return to a single status reply. Open the review from that reply. The script leaves final operator approval undecided. For recovery and narrow layouts use `pnpm test:e2e tests/team-delivery.spec.ts` with the same evidence directory. The test discards the first response after the local service has committed it and holds the list temporarily unavailable so it can exercise an explicit retry.

## Resume a saved Team brief after restart

Run `pnpm build`, then `FACTORY_EVIDENCE="$HOME/Factory QA" node tests/builder-live.cjs --from-team --resume-draft` for the local fixture. Adding `--signed-in` spends four real Codex turns. Use an isolated evidence directory. The script creates a disposable Git checkout and journal, saves the draft and restarts the service and renderer. Compare the stored brief and permissions before and after. Before explicit launch, SQLite must show one draft, zero jobs and zero goals. At the pending decision, verify a single goal using the draft ID as its request ID, zero drafts and one read-only job. Continue through branch drift, the revised Builder proposal, independent checks and the source thread. Read the generated gallery alongside the separate fixture run.

Run `pnpm test:e2e tests/goal-drafts.spec.ts` to cover lost responses, concurrent edits, changed specialists and the 30-draft limit. Run `pnpm desktop:package` and `node tests/desktop-smoke.cjs` to exercise incomplete draft recovery after a full Electron exit.

## Compare the floor with the first transcript

Run `pnpm build`, then `FACTORY_EVIDENCE="$evidence" node tests/startup.cjs` with an existing private evidence directory. This uses a local fixture and consumes no model turns. Save the three samples, floor and transcript images and accessibility snapshot together. Compare first paint, shell mount, floor readiness, long tasks and first transcript separately. Judge the desktop build with its own smoke test. Keep the raw range alongside medians and investigate isolated slow launches.

For browser recovery, run `FACTORY_EVIDENCE="$evidence" pnpm test:e2e tests/browser-recovery.spec.ts tests/startup.spec.ts`. Inspect the 320px controls, the rejection after reconnection, the refreshed preview before submission and the missing-view fallback. The fixture injects request failures. The preview itself uses a real loopback page.

## Exercise storage recovery

With a private evidence directory, run the local fault tests before the optional signed-in backup run.

```sh
pnpm test:e2e tests/workspace-health.spec.ts tests/concurrent-windows.spec.ts
node --experimental-strip-types tests/backup-live.cjs
node --experimental-strip-types tests/backup-live.cjs --signed-in
```

Set `FACTORY_EVIDENCE` for each command to preserve screenshots. The browser suite uses a disposable SQLite trigger, a fixture runner and simulated HTTP failures. It never fills the disk. Check that the first retry fails safely, a refresh inserts nothing and a later retry saves exactly one error for one job. In the mixed failure case, check that retrying preferences allows the project merge and both labels survive.

The last command consumes a signed-in read-only turn. Compare the original and recovered journals and inspect the 320 px receipt. A running snapshot must reopen interrupted, with no second launch. Keep this evidence separate from the injected failures.

## From GitHub to an agent discussion

Run the deterministic tests without a GitHub account or model calls.

```sh
node --experimental-strip-types --test tests/github*.test.ts tests/team-discussion.test.ts
pnpm test:e2e tests/github-discussion.spec.ts
```

The optional commands below read public items from `cli/cli` with the local GitHub CLI. They require network access. Build once and use a private evidence directory. The first command checks both issue and PR lookups. The second exercises the UI with fixture speakers. Only the last spends two signed-in Codex turns.

```sh
pnpm build
node --experimental-strip-types tests/github-item-live.mjs
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs --signed-in
```

The public issue is a link fixture. The agent assignment concerns a separate disposable file. The initial preview should contain the local note and the issue URL only. Confirm that Builder explains the precedence of the conflicting flags and Reviewer supplies a failing override case. Check the SQLite outcomes, reopen the thread after a service restart and confirm the unsent message remains. None of these scripts posts a GitHub comment.

### Actions failure handoff

Run the deterministic checks with `pnpm test:e2e tests/ci-team.spec.ts tests/githubActions.spec.ts`. They simulate a mid-share outage, changed step, late response and successful rerun. Confirm that a phone-width view keeps the original thread reachable.

Queue the Linux investigation, reload and open the same run. Select Linux and lint together. Cancel the overlap dialog and confirm both selections remain. Check that **Draft all** includes both failures and **Draft remaining** includes only lint. After a rerun, verify the Linux session is labeled with the earlier attempt. A linked session records local activity. Its presence does not establish a fix. Direct investigation matching requires intact generated identifiers in the first operator instructions. A complete pasted brief can also match.

The optional live exercise reads public metadata for [pnpm’s WebAssembly test attempt](https://github.com/pnpm/pnpm/actions/runs/52433153059/attempts/2). It requires the built renderer and a signed-in GitHub CLI. Use a private evidence directory. Only the second command calls Codex.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs --ci
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs --ci --signed-in
```

Check for job 162210467307 and step 15 in the preview. Neither a passing job nor raw logs should appear. For the signed run, evaluate whether the agents distinguish a hypothesis from a confirmed cause. Confirm a read-only handoff, preserved draft, local thread recovery after restart and navigation back from the latest attempt. Check that the current run lists both participants and opening a transcript or canceling the duplicate draft leaves the job count at two. If the public run expires or is superseded, the script deliberately fails rather than discussing a different attempt.

### Launch a saved CI investigation

Use `pnpm test:e2e tests/ci-launch.spec.ts` to exercise a metadata edit, recovery, offline launch, stale attempt, delayed verification, mixed batch and return to GitHub. The local test server supplies workflow metadata and a fixture runner.

After a rejection, choose **Compare latest run**. Inspect the changed job, cancel an in-flight comparison, and check the next attempt at 320 px. Confirm the saved job selection and operator text remain unchanged and the comparison creates no session. During launch try both New session and Search shortcuts. Keep the settings locked and confirm the scroll area remains keyboard accessible.

For the unconfirmed case, drop the launch response after the service accepts the request and drop the first journal probe. Select **Retry same request** with GitHub offline. Compare both submitted payloads, including the session number and request ID. Verify the service does not need another GitHub lookup, the existing transcript opens and only one session remains after reload.

For the public WebAssembly workflow above, build the renderer and use one of these commands. The signed-in variant spends one read-only Codex turn.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs --investigation
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/github-team-live.cjs --investigation --signed-in
```

Review the chosen step in the composer and confirm the queue opens after a service restart without fetching GitHub. Check the launch, read-only result and return to the same run. Confirm exactly one completed SQLite job and unchanged source. This verifies the saved failure metadata. Local checkout equivalence and the cause of the failure require a separate investigation.

## Committed branch review

Run `pnpm build` first. Each run creates a disposable repository with diverged branches, a committed pricing regression and an uncommitted local fix. Git must support `--attr-source`. The first command uses the fixture. The second spends two read-only Codex turns.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs --signed-in
```

Inspect the screenshots and journal. Verify two commits ahead and one behind, no base-only file, and a single selected path retained on refresh. The note should contain the selected path and full Git identifiers. The committed implementation subtracts the rebate without enforcing a minimum. A rebate above the price must be identified as the failing case, even though the checked-out file already repairs it. Read the signed answers to assess that conclusion. Automation checks scope, completion, handoff, viewport behavior, restart, stale refs and unchanged local edits. The fixture does not assess the quality of the code review.

Comparison reads up to 600 refs and 600 paths, with 50 commit subjects and a 512 KiB patch ceiling. Renames appear as a deletion and an addition. A repository with nonempty local Git info/attributes overrides requires another checkout without those overrides. No comparison performs a fetch.

## Isolated fix and delivery

After building, choose a command from the project root. These runs use a disposable repository, worktree directory and SQLite journals. The fixture injects a failed final receipt write and reopens the brief after a reload. The signed run spends two read-only discussion turns and normally four goal turns, including one explicitly approved workspace-write Builder. The test approves the handoff and local decision in the disposable checkout only.

```sh
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs --repair
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs --repair --new-files
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs --repair --new-files --signed-in
```

Inspect the selected reply, permissions, checkout path and final patch. The signed run compares both program and test file to known fixture bytes before independently executing three tests. The source checkout must retain its original local edit. The resulting journal and screenshots are private.

The source journal keeps the pending brief during creation and partial save recovery. After success or confirmed failure the receipt keeps metadata and a digest. A crash before the checkout identity is recorded requires manual inspection of Projects & worktrees. Factory cannot safely infer which directory belongs to a partially completed creation.

With `--new-files`, the fixture approves two Builder proposals, simulates local editor changes, checks the new file preview and resolves a discussion on it. It changes the file again before approval, verifies rejection and confirms that repeated refreshes cannot skip review. After approval it checks for later drift. In signed mode Codex edits the checkout and the script checks the actual files. Remove `--new-files` for the original single-file task.

### What a repair approval covers

Review shows up to 40 tracked text patches within 512 KiB. The first 100 eligible new paths can be offered, subject to a scan limit of 512 paths and 2,048 path components. Include up to ten new UTF-8 text files of at most 192 KiB each, with a separate combined 512 KiB preview budget. Contents of new files are read only on explicit selection. The filter for sensitive filenames is a precaution. Inspect the names before opening them.

The service rechecks the checkout, branch, HEAD, index, tracked preview, new file inventory and selected contents when approving. It counts staged submodule pointers as omissions. Ignored additions and edits inside submodules are outside the comparison. Omitted regular files use metadata where available, which may miss rapid rewrites on coarse filesystems. Hidden or excluded contents are not verified. A concurrent editor can still write after the final read. Refresh before relying on an earlier approval.

### Deliver the approved files

Both `--new-files` runs compare the browser download byte for byte with the approved preview. Inspect `approved.patch` for the complete selection. The earlier `delivery.patch` is a tracked-only diagnostic from Git. The test replays the download with `git apply --index` in a disposable clone at the original HEAD. It also exercises **New worktree** → **Create and stage** on `delivery/discount`. Compare `checks.txt`, `download-checks.txt` and `staged-checks.txt`. Each should report three passing tests. The fixture additionally checks a locked destination and edits made with the dialog open.

Delivery requires the recorded final approval in its original journal and a matching fresh preview. Factory replays at most 1 MiB of regular text patches in a temporary Git repository before releasing the patch or creating the destination. A large original file may need more temporary space. If verification fails after a branch was created, inspect its status and index manually. The local service serializes its worktree operations. It cannot lock out editors or Git commands run by other processes between checks.

### Recover delivery history

The branch report links directly to the captured discussion, approval, staging and verification steps when those screenshots exist. A failed run shows the time and the beginning of the error above the timeline. Use the failure capture or journal for more detail. Regenerate an existing report with `node --experimental-strip-types tests/workflow-report.cjs path/to/signed-XXXXXX` without running the agents again.

The two-file workflow checks the delivery history at 1280 and 320 px. The fixture also drops the success response for a second branch, dismisses Open while a check is pending and simulates a failed check on a locked destination. A later edit in the delivered worktree must show **Changes detected**. Restore it and repeat the check. Open should land on the staged diff. With the packaged desktop option the test subsequently reopens this history after a cold restart, with a later edit in the original repair.

The SQLite receipt contains the source, goal, branch, commit, revision, file count, attempt ID, timestamps, outcome, confirmed destination ID when available and a digest of the expected index changes. The digest comes from a private replay of the approval. Only a fresh check reads the destination Git state. A check is a point-in-time observation and leaves the stored outcome unchanged. History predating this migration cannot be reconstructed from branch names. Downloaded files stay outside this ledger.

### Check staging from the original discussion

1. After staging, return to the original Team thread. Expand the repair and compare the staged count with the saved attempts. A failed or uncertain attempt needs inspection even if a later check finds a matching index.
2. Select **View deliveries**. Check the branch, revision and file count. **Check status** compares the destination with the recorded index and checks for local edits. A locked checkout or a branch switch should block **Open**.
3. At 320 px, search **Project fixes → History** by revision. Open **View deliveries**, check status and dismiss the dialog. The search and filter should survive. Use **Open** to verify the branch again and inspect the staged diff.
4. Reopen the decision in the repair checkout. The next Team refresh should remove the delivery controls. An already open dialog must refuse a new check. The repair’s own **Delivery history** retains earlier attempts.

The source reads the newest 50 attempts for this approval. Polling exposes counts and an overflow flag. Requesting the list also returns branch names, attempt metadata and opaque destination IDs. No filenames, patches or job records are copied into Team. Reading the list and checking status leave dormant checkout journals closed. Opening the worktree activates it.

### Follow a repair from Team

In the **Isolated fixes** list, expand a branch. Check the draft count and current phase. In the target checkout, wait for a Builder proposal. Choose **Open source thread**, verify **Builder approval needed**, then use **Open fix** and confirm that the proposal ID is unchanged. After local approval, return to the thread. Confirm the same revision prefix and check count. Other checkout messages, comments and files must stay in their original journal.

The status is read on expansion and every five seconds while the tab is visible. The inactive reader requires an existing bound journal without SQLite sidecar files. If status is unavailable, check the worktree and use **Open fix** to inspect the checkout directly. Interrupted work stays interrupted until the operator opens the checkout and inspects recovery. Only new repair drafts include an origin link. Older repairs can still be reached from their source thread.

The local fixture interrupts both directions of the switch and exercises recovery. On Apple silicon, run the following after packaging to include a cold desktop launch using the same temporary journals.

```sh
pnpm desktop:package
FACTORY_EVIDENCE="$HOME/Factory QA" node --experimental-strip-types tests/branch-live.cjs --repair --new-files --desktop
```

The desktop step compares job IDs and outcomes before and after navigation. It uses an isolated profile and performs no additional Codex turns. The test exits if a journal is still open when it needs a cold snapshot.

### Find work across Team discussions

1. Leave the source thread. From **Team → Project fixes**, search for the branch. Choose **View thread** and verify that the correct branch expands. Opening the list by itself must leave the worktree inactive.
2. When the Builder needs approval, return to the source checkout. From **Working tree**, choose **Team inbox → Project fixes → Needs you**. Choose **Open fix**. Confirm the proposal ID is unchanged before proceeding.
3. After approval, search **History** by the saved revision prefix at 320 px. Compare the returned revision and the record in the worktree. An approval describes an earlier snapshot. A later change should be visible when comparing the approved selection.
4. For paging and recovery, run `pnpm test:e2e tests/project-fixes.spec.ts` separately. The browser fixture includes 13 receipts, an unavailable worktree, a network failure and a delayed draft save. A dismissed switch must send no target lookup after the pending write resolves.

The dialog loads 12 fixes at a time. It checks the loaded pages every 20 seconds while visible. Refresh publishes the pages together. A read error clears the list until retry, which starts at the newest page. A single unavailable worktree keeps its own row. Close the dialog to stop checking. The source thread's expanded fix uses its own five-second check.
