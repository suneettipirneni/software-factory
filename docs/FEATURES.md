# Factory interaction and acceptance catalogue

[Requirements](../REQUIREMENTS.md) defines the release gates. This catalogue describes how to exercise each workflow and what observable state to check. The upstream links explain the product inspiration. Limits, labels, access rules and local adaptations are Factory decisions. A requirement here does not establish that the corresponding test passed.

## 01 · From a room to a running session

[Agently Work](https://agently.dev/docs/work) brings task entry points together. The [Shewbox thread](https://x.com/anthonyshew/status/2132559561878118532) motivates navigating via physical stations. In Factory the floor, queue, review inbox, activity history and team conversations must refer to the same session IDs.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| W01 | Choose a folder in Electron, add a project label, then select All projects. | The directory stays fixed. Settings and the Codex launch form expose the actual folder. A new label never changes the working directory. |
| W02 | Search for a title, SF number or a distinctive phrase using Cmd/Ctrl K. | Select a result by keyboard. The correct inspector opens. A session outside the current scope changes that scope. Escape dismisses the overlay. |
| W03 | Pick a station with one task, then a station with several tasks. | The single task opens directly. The multi-task station filters the session list. Clear the filter without losing the selected project. |
| W04 | During a turn, switch Factory → Kitchen → Studio → Office, zoom, orbit and reset. | Workers retain their session identity and destination. Counts follow the data when labels are hidden. Recenter restores the default camera and zoom readout. |
| W05 | Pause floor motion while a real command runs. | The transcript still advances and stage changes still arrive. A visualization control must never interrupt a job. Reduced motion removes decorative motion and layout transitions. |
| W06 | Resize the divider by pointer and keyboard, expand the session, then dock it again. | Preserve the currently open tab, entered draft and selected session. A docked reader can still see the scene. Mobile fits a composer and a scrollable transcript without horizontal page scrolling. |
| W07 | Filter the table by source or stage, search title/project, pin a row, switch to board and reopen the task. | Preserve the ID and current scope. A pinned session appears first in default order. Sorting by title, recency or duration is independent of the pin. |

## 02 · Compose and supervise a run

[Devin Local modes](https://docs.devin.ai/desktop/devin-local/modes) motivate separating investigation from edits. [Devin customization](https://docs.devin.ai/desktop/devin-local/customizations) and [Agently Skills](https://agently.dev/docs/skills) motivate inspecting reusable instructions. [Codex app-server](https://developers.openai.com/codex/app-server/) drives the actual turn.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| C01 | Start a session as Reviewer and select a procedure with a different default agent. | The agent updates. Override it, select one reference and open Preview instructions. The chosen profile, procedure and one reference appear. Deselect the reference to remove it. |
| C02 | Select Workspace write, cancel, then reopen New session. | New drafts default to Read only. The direct-edit warning is visible for write access. A later approval cannot retroactively authorize an edit. |
| C03 | Start a read while another read is running. Try a write, then attempt a fifth read. | Allow at most four reads. Reject overlapping writes or exhausted capacity with visible feedback. Failures leave the launch input editable. |
| C04 | Collapse a long submitted prompt, reveal it and copy it. | Preserve the exact prompt including hidden text. Copy controls take no empty line in the compact bubble. Reopening historical responses never animates them as new output. |
| C05 | Observe the first assistant response, a command and a second response. | Incoming text grows in place. The same command row receives its output and terminal state. No repeated completion text, internal reasoning, private protocol messages or synthetic test results. |
| C06 | Draft a follow-up while Codex works. Switch to Commands and return. | Preserve unsent text. Block submission during the turn. Allow explicit submission on a resumable thread after completion. Quote inserts assistant text without sending it. |
| C07 | Make a command emit several lines and then sit quiet. | Show command, elapsed time and latest output. After five quiet seconds show update age. A failed command remains distinguishable even when the turn subsequently succeeds. A simulation uses a clearly labelled countdown. |
| C08 | Scroll up, let output arrive and activate Latest. Load earlier history. | New tokens do not pull a reader to the bottom while reading older text. Latest restores tracking. Older content is accessible in batches of 80. |
| C09 | Search the transcript with Cmd/Ctrl F for command output. Open and close a trace, tool, patch and long prompt. | Search includes details. A matching command reveals its output. Disclosure transitions animate height and opacity both ways. Reduced motion disables them. Escape first dismisses find. |
| C10 | Lose the event connection, reload a running session, then interrupt the service during a separate test run. | Reattach to the same job from the last offset or replay its saved prefix and journal. No second model request. A restarted service marks an unfinished turn interrupted. |
| C11 | Follow a JSONL file, pause, append two messages, resume and reload. | Catch up once. File contents and handles remain transient. Invalid or incomplete lines produce feedback. A Claude-format import is read-only and cannot launch a Claude agent. |
| C12 | Lose both the immediate launch response and the journal check. | Keep the original request ID and session number. Freeze the settings while the result is unknown. Explicit retry sends the same payload and an already accepted job reattaches once. |
| C13 | Press Cmd/Ctrl N and K during launch or while fixing a rejected draft. | Keep the composer, queue identity, access and evidence intact. Allow keyboard scrolling while launch controls are locked. |

## 03 · Review work and make a decision

[Blume deliveries](https://blume.codes/docs/deliveries) joins an outcome with evidence and decisions. [Agently approvals](https://agently.dev/docs/approvals) and [Linear triage](https://linear.app/docs/triage) motivate the focus queue. [Pierre Trees](https://trees.software/docs) and [Pierre Diffs](https://diffs.com/docs) supply navigable source views.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| D01 | Cycle between two pending reviews. Snooze one for 15 minutes, one hour or one day. | Remove only the selected decision from Needs you. Undo or unsnooze restores eligibility. It remains available in Needs review throughout. |
| D02 | Open a session with two files and two edits to one path. Filter by filename, then select a leaf. | Count unique paths. Selecting a path displays each patch for it. The tree and changes panel use the same selection. File metadata cannot imply a diff when none was supplied. |
| D03 | Compare unified, split and raw views. Toggle wrapping, hide the file tree, copy the patch. | JetBrains Mono is used for code. Preserve real hunk ranges when provided. Raw mode and copying preserve the supplied patch. No staging, Git writes or remote publishing. |
| D04 | Switch to Commands and search stdout. Filter failed commands, collapse and reopen output. | The filtered count matches visible items. Returning from the failed-only view restores matching successes. A running tool is distinct from an empty completed result. |
| D05 | Add two acceptance checks and supply evidence using command output. | Approval stays disabled with either check incomplete, no checks, or blank evidence. Review notes alone cannot satisfy evidence. Approval moves the session to History. |
| D06 | Request changes with blank notes, then add notes and reuse them in the composer. | Require notes. Do not auto-send. Sending a follow-up resets the decision, evidence and checked state while keeping check text. Reopening an archived task returns it to review. |
| D07 | Log friction from a run. Convert it to a fix and save a lesson. | The original task remains accessible. The follow-up enters the queue and the lesson is selectable in the source project. Resolve and reopen the friction entry without losing its source. |

## 04 · Parallel work, reusable procedures and schedules

[Devin orchestration and session analysis](https://docs.devin.ai/work-with-devin/advanced-capabilities), [Shewbox report intake](https://x.com/anthonyshew/status/2132559577170473460), [Agently Brain](https://agently.dev/docs/brain) and [Agently Routines](https://agently.dev/docs/routines) inform these flows.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| P01 | Import a Markdown report containing a shared brief, two level-two headings and a heading inside a fenced example. | Preview the report and propose two packages. Each inherits the brief. Preserve the fenced example. Unstructured input becomes a single package under the report title. |
| P02 | Edit one proposed title and instructions. Deselect the second package. | Queue only the selected item with the assigned profile and report association. Preserve the source document verbatim. Empty titles block submission. |
| P03 | Review the launch queue, choose multiple eligible tasks and confirm a read-only batch. | Show the real folder and available capacity before starting. Each task receives an independent job and transcript. Keep rejected work queued. An individual launch can explicitly choose write access. |
| P04 | Inspect an agent, follow a linked playbook, then inspect a dependent automation. | Each level shows the actual linked record. A schedule reveals its referenced procedure, cadence, status and next date when enabled. Cross-project schedules require switching projects before launching. |
| P05 | Edit an example title on Test prompt, copy the resulting instructions and open as draft. | Preview uses the same assembly logic as New session. No generation occurs. The draft carries the title, agent and applicable procedure or reference. |
| P06 | Duplicate a playbook or enabled automation. Change its name before saving. | Copies have independent IDs. A copied schedule starts disabled. Reject duplicate names ignoring case. Editing a schedule title alone preserves its next due time. |
| P07 | Rename a custom agent used by a playbook. Attempt to remove it and to delete a scheduled playbook. | Reassign dependent playbooks on rename. Show the dependency before editing. Prevent deletion while a reference still exists. |
| P08 | Search a linked playbook name on Automations. Sort by Next run. | Enabled items sort by due date before disabled schedules. Run now opens a draft. Hourly, daily and weekly schedules queue work while the service runs. No automatic model spend. |
| P09 | Advance past several missed occurrences, check twice, then restart. | Coalesce missed intervals into a single queued item. Preserve the next due time. An old occurrence cannot create another ticket. |

## 05 · Team conversations

[Slack threads](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions) inform the room interaction. [Agently specialists](https://agently.dev/docs/meet-your-workforce) inform role handoffs. Factory keeps its own local posts and uses the configured Codex harness for participating agents. There is no external chat integration.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| T01 | Open a project channel and post an ordinary message. Reply in a thread. | Create a channel using a 1–32 character lowercase name with letters, digits, underscores or hyphens. The reply remains associated with its parent, project and channel. Pin a message, acknowledge it, filter to pins and search by sender. No Codex job starts for an ordinary local post. Reload restores the conversation. |
| T02 | Mention a profile in the composer. Choose two different profiles and a limit of two, four or six turns, then start the discussion. | Identify the speakers and turn limit before launching. Begin one read-only turn, show which agent is responding, then feed its actual answer into the next agent’s instructions. |
| T03 | During a live discussion, post a local reply and send a separate clarification with Guide. | Only the named next speaker receives the clarification alongside the reviewed topic, earlier agent responses and selected context. Post and Enter stay local. When the turn changes mid-draft, explicitly select the new speaker. Recovery excludes prior attempts, unrelated messages and instructions addressed to other agents. |
| T04 | Open the source of an agent reply. Navigate to the floor and return. | The task ID, transcript, command history and session status agree. Switching pages leaves the discussion running. |
| T05 | Stop mid-turn or induce a failed or empty response. | End the exchange and make termination visible. Do not dispatch another agent. Failure to start a turn leaves the operator’s topic intact. |
| T06 | Reach the selected turn limit and reload. | Show the final response and termination event. Previously stored posts do not authorize a new model request. Reload during an exchange may recover the active job but must not silently resume the relay. |
| T07 | Delegate a reply and add one other message. | The draft includes only the chosen excerpts. Preview the final prompt. Confirm another channel, a running session and unchecked replies are absent. |
| T08 | Close the client after launch but before acknowledgement. | Reload and follow Source message to the original reply. Show one job and one activity row without an extra assignment post. |
| T09 | Change a queued source or remove a parent of nested work. | Block a stale saved-post launch. Preserve the brief for correction. Detach dependent work from a thread whose identity no longer matches. |
| T10 | Open a thread with two live Builders. | Identify both by title and session number. Local Post never steers. An unconfirmed instruction stays bound to its original job and request ID. |
| T11 | Finish the selected session during guidance. | Keep newer draft edits and require a fresh recipient selection before steering another worker. Reload and verify that each accepted instruction has one receipt. |
| T12 | Require a check in an active delivery. Interrupt the response and reload. | Show one receipt with the original condition, the first receiving session and the latest check status. An ordinary guidance receipt cannot confirm a required check. |
| T13 | Require a check while the Reviewer is running. | An already dispatched Reviewer cannot pass the new check. Keep earlier tests in scope, run another cycle if allowed and require fresh Builder approval when configured. |
| T14 | Expand Review evidence on a Team receipt and select a Reviewer. | Show only this check's evidence, newest review first. Keep the operator's original message unchanged. Link to the exact Reviewer session and hide the link if its identity is ambiguous. |
| T15 | Request changes after a passing delivery. | Preview the saved notes and open code threads. A changed review invalidates a stale preview. An accepted request has one receipt and remains a required check for the rest of the run. |

## 06 · Insights and evidence

[Devin session analysis](https://docs.devin.ai/work-with-devin/advanced-capabilities) motivates identifying patterns across work. [Blume deliveries](https://blume.codes/docs/deliveries) informs the link back to review decisions.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| I01 | Choose Codex as the source, then Flagged. | Exclude imported and sample work. Flag failed, interrupted or stopped turns, command errors and requests for changes. A completed turn can still have a command error. |
| I02 | Switch between Sessions, Commands, Failed commands and Edited files. | The chart groups the selected metric by stage. Count each edited path once per session. Track approval independently of a completed run or a move to History. |
| I03 | Select an agent, then a chart bar or the keyboard-accessible stage filter. | The chart reflects the chosen agent and the detail list reflects both filters. The agent table still shows peers in the same source and outcome scope. Empty results offer a reset. |
| I04 | Open a failed-command session, then inspect a missing-evidence session. | Open Commands for recorded command errors and Review for other sessions. The detail table reports checked versus total acceptance items. |
| I05 | Export a filtered set and compare the file with the list. | Export every matching session, including rows beyond the current page. Include IDs, titles, project names, sources, results and counts. Omit prompt bodies, stdout, patch contents, evidence text and review notes. |

## 07 · Operator workflows

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| O01 | Save a named session view and reload. Restore from Views or Cmd/Ctrl K. | Restore the project, page, source, agent, filter, search, sorting and board or list layout. Identify unavailable agent results. |
| O02 | Select filtered rows, pin or snooze them and export metadata. | Only matching selected sessions are affected. The export excludes the transcript, code and review notes. |
| O03 | Queue a configured session. Review it individually or in a read-only batch. | Queuing starts no model run. Restore the project, selected role, playbook and references. Show the exact batch prompt before confirmation. |
| O04 | Use the patch gutter or file action to add a comment. | Show the path and line if selected. Include open comments in an editable follow-up. Block approval while comments are open. Allow resolution and reopening. |
| O05 | Draft messages in two channels and create a check from a post. | Drafts survive reload within the same project, channel and thread. Confirm the target session and editable check. Retrieve the original message from Review. |
| O06 | Draft a brief from a template and switch pages. | Restore the draft during navigation, allow Markdown export, and prompt before switching documents with unsaved work. Save explicitly to retain changes across reloads. |
| O07 | Load a pull request patch and then narrow the search to a different result. | Both the displayed patch and the Codex draft must be scoped to the selected pull request. |
| O08 | In Knowledge, edit a project reference, swap the two comparison versions and restore an earlier version. | Show text changes in a Pierre unified or split diff. Restore appends a revision. Independent copies start at version one. Reload and verify both prior values remain available. |
| O09 | In Reports, chain packages in order or choose individual prerequisites. Try circular links, an incomplete check and a reopened approval. | Reject the cycle. Block single and batch launches while a prerequisite lacks approval. Show the prerequisite session and preview its bounded summary and evidence before launch. Revalidate in SQLite. |
| O10 | Reply on a patch, then inspect the thread after the file changes. | Keep replies and original coordinates. Label the older thread outdated. Include unresolved replies in a request for changes. Resolve, reopen and verify the approval gate. |
| O11 | From Working tree, inspect staged and unstaged changes in the same file. | Preserve Git scope, show binary and truncated states, list untracked paths without reading their contents and prepare an editable review draft from selected tracked changes. |
| O12 | Use Agent desk to inspect the active role or assign a specialist. | Show role-specific activity and linked sessions. Verify the role in the draft before any Codex invocation. |
| O13 | Filter the review inbox or select two sessions from a list. | Apply the current search, project, agent and source before computing quick filter totals. Compare the replies, steps, evidence and file lists. Highlight shared paths in the same project. Open either session at the selected tab. |
| O14 | Replace an interrupted, stopped or failed report delivery. | Confirm before creating a fresh queued session. Keep the previous attempt in History, clear evidence, reset checks and move pending dependents to the replacement. No model turn starts during recovery. |

## 08 · Local operator workflows

The [Devin Agent Command Center](https://docs.devin.ai/desktop/agent-command-center) informs branching, quotes and folders. [Agently Work](https://agently.dev/docs/work) and [Needs you](https://agently.dev/help/needs-you) inform layout and attention management. [Devin session tools](https://docs.devin.ai/work-with-devin/devin-session-tools) inform event navigation.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| E01 | Resize the navigation, collapse, reopen and reload. Drag and keyboard-resize inner dividers. | The restored width matches. Reset inner dividers by double-click. Narrow pages retain controls. |
| E02 | Hide the crew, move Sessions and pin work. | The layout persists. Restore defaults without losing tasks. |
| E03 | File sessions by folder and branch a result from History. | A fresh draft includes bounded evidence and preserves its parent link. |
| E04 | Snooze a review and follow Up next to its blocker. | The badge omits snoozed work. The review stays available and checks remain intact. |
| E05 | Delegate a thread from Team. | Draft includes channel, author and bounded context from the thread. |
| E06 | Select source lines and add another file in Codebase. | Only selected context enters the editable brief. Skipped paths and size limits remain visible. |
| E07 | Mark a patch viewed, advance, refresh, inspect failed GitHub checks. | Working tree progress belongs to that snapshot. A failed check can start a Tester draft. |
| E08 | Freeze a feed, filter by agent and bookmark a command. | Running jobs continue. The bookmark returns to the relevant event. |
| E09 | Follow a delivery edge or shared path in Map. | Explicit dependencies are distinct from possible path conflicts. |
| E10 | Restore a report or import an edited reference. | Earlier saved data remains accessible. Review the restored draft before saving. |
| E11 | Extract a playbook and schedule it once. | A due time creates a queue item. Starting it remains a manual action. |
| E12 | Choose an Insights window and follow a failed command. | Metrics update with scope. The original evidence remains inspectable. |
| E13 | Assign an urgent issue, open its fix and save a lesson. | Keep links to the original work and resolution. |
| E14 | Zoom to a worker, change sessions and return with Escape. | Camera, chat, handoff and phase match selection. Reduced motion uses a still pose. |
| E15 | Rename an agent and choose reasoning effort. | Select supported levels from the CLI. Confirm model and effort at turn start. |
| E16 | Save a team with two Testers. Change assignments after launch. | Running goals retain the snapshot. Both checks must produce successful command evidence. |
| E17 | Ask a side question and a follow-up. | The separate read-only thread resumes. The parent transcript is unchanged. |
| E18 | Open a local app, delegate a browser check and take control. | Show local page feedback beside the transcript. Reject further tool calls after revocation. |

## 09 · Checkout to delivery

[Devin Agent Command Center](https://docs.devin.ai/desktop/agent-command-center), [Devin Review](https://docs.devin.ai/work-with-devin/devin-review) and [Agently Work](https://agently.dev/docs/work) inform the local navigation, triage and handoff workflows. Use the [live workflow](DEVELOPER-RUN.md) to verify a delivery.

| ID | Action | Expected result |
| --- | --- | --- |
| J01 | Pick two checkouts with the same basename. | Distinguishing directories, branches and commit IDs remain visible after filtering. |
| J02 | Create a worktree after the displayed HEAD changes. | Reject the stale request and require refreshed Git state. |
| J03 | Switch while a snapshot write is pending. | Wait for durable storage. On failure stay in the original checkout with a retry. |
| J04 | Restart on the same port with another workspace. | Reject the stale tab's requests. Offer a fresh entry point. |
| J05 | Delegate from Team and follow the worker. | Preserve the originating thread, live job and handoff. Keep the inspector visible next to the worker. |
| J06 | File a finding as Builder and change its assignee. | The caller stays attached. An unassigned report cannot silently launch a job. |
| J07 | Queue a fix, resolve and reopen. | Keep the linked task, evidence and notes. Prevent duplicate live fixes. |
| J08 | Reproduce a failure, repair it and approve the delivery. | Failed commands remain searchable. The successful session does not count as a failed run. |
| J09 | Request a test and resume. | Show both changed files. Only current command results count as fresh verification. |
| J10 | Modify a reviewed path before export. | Reject the stale patch and require a new review. |
| J11 | Apply a reviewed download to a clean checkout. | Verify full Git object IDs, run the tests and confirm the original unsaved edit survived. |
| J12 | Switch GitHub repository during issue or PR selection. | Clear old selections, patch details and review drafts. Ignore late responses. |
| J13 | Combine deliveries with shared paths. | Flag possible conflicts, failed work and missing evidence before handoff. |
| J14 | Restore a project reference and edit a team. | Preserve inaccessible records, earlier revisions and the pipeline snapshot of a running goal. |
| J15 | Disconnect a live transcript during a command. | Replay subsequent events once from the accepted cursor and preserve operator input. |

## Recovery and verification

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| K01 | Edit project labels from two tabs. | Reject the stale save. Preview local and remote counts. Keep both labels after a confirmed merge and reload. |
| K02 | Choose two different floor themes. Cancel the discard once. | No automatic merge is available. The second choice remains unsaved until the operator confirms discard. The saved theme returns after reload. |
| K03 | Download a local copy before resolving. Edit the collection in another window during review. | The JSON contains unsaved values. A third change requires a fresh decision. Keep the backup private. |
| K04 | Switch folders or quit while a save is pending. | Finish saving before replacing the hydrated window. On error preserve the current workspace or ask before abandoning failed writes. |
| K05 | Start with Codex absent. Recheck while composing. | Source inspection and queueing remain available. Show a short failure reason. Preserve text and require an explicit launch after recovery. |
| K06 | Search source contents. Open a changed result or hit a scan limit. | Report skipped files and partial results at 150 matches, 16 MiB or five seconds. Reject stale content and require a fresh search. |
| K07 | Pin lines, discuss in Team, then edit the draft. | Preserve earlier text, attach only the retained locations and keep source bodies out of the post. Reopen a saved reference only against the active checkout. |
| K08 | Reload during a bounded discussion. | Match the active job and collect its reply once. Pause before the next speaker. If identity is uncertain, show Retry and Dismiss. Never retry automatically. |
| K09 | Resume a handoff and restart after completion. | Attribute the second turn to the referring agent. Restore the topic and both replies. No third launch occurs. |
| K10 | Run two Testers and a Reviewer. Start a second cycle. | Recompute progress by cycle and assignment. Failed file edits appear in the transcript without an applied diff. Failed tools veto a passing summary. |
| K11 | Withhold launch acknowledgement and close the window. | The original session reappears after hydration. Resume on the existing Codex thread. |
| K12 | Start two queued turns and persist the first while the second is still starting. | Preserve both job IDs and delivery relationships. Reject conflicting replacement of the outstanding session. |
| K13 | Restore a Team draft with a source reference, then lose the parent thread. | Keep the text, offer copy or move to an empty channel draft and never send automatically. |
| K14 | Simulate a failed post save and retry. | Retry storage only. Prevent stale acknowledgements from clearing new edits. |
| K15 | Inspect an issue, a PR with the same number and an issue in another repository. | Only exact operator URLs match. The project filter still applies. Hidden selections remain part of batch duplicate detection. |
| K16 | Reuse a bound database for a second checkout. | Stop before showing any previous sessions, drafts or jobs. Reopening the first checkout still works. |
| K17 | Change HEAD, then replace the .git directory. | Preserve the first history on HEAD changes, reject a stale window on replacement and keep independent default journals. |
| K18 | Rapidly switch skins, including a return to the initial selection. | Only the active preparation may publish a ready scene. Test motion enabled and paused. |

## From failed CI to local delivery

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| L01 | Filter Team inbox by decision and mark all updates read. | The Unread count clears. Needs you retains pending work and opens its original thread. |
| L02 | Open an active pipeline with several earlier handoffs. | Only the current actionable assignment appears. Earlier replies stay in the thread. |
| L03 | Resolve a finding, reopen it, and compare another checkout. | Resolution removes it from attention. Reopening brings it back only in the owning project. |
| L04 | Inspect a failed Actions run and expand a long job. | Show the commit, attempt, job results and failed steps. Label partial data and link to the omitted details. |
| L05 | Select two failures and draft an investigation. | Revalidate the attempt. Carry the chosen failures and source links into editable instructions without launching a model. |
| L06 | Rerun a workflow or switch repositories mid-request. | Ignore late responses. Refresh after a superseded attempt. Retry a permission error after restoring access. |
| L07 | Queue a delayed automation and rename it. | The projected history follows the ID. A same-named unrelated session stays separate. Preserve the original due time and missed count. |
| L08 | Skip a queued occurrence, reload and restore it. | The skipped row is distinct from success. Restore the same ticket with no job, no second queue entry and no change to the schedule. |
| L09 | Review a draft, launch read-only and restart the service. | The original run reopens on its transcript. The database contains a single ticket and one job with its original launch key. |
| L10 | Open an untracked file, preview it, mark it reviewed and hide the preview. | No content request before preview. Keep the review valid only for the same revision. Disable sending untracked paths to a review draft. |
| L11 | Edit a selected new file or change its executable bit. | Reject the stale export. Reject sensitive names, links, nested repositories, binary content and files over 192 KiB. |
| L12 | Select a staged readme, unstaged fix and new test on separate paths. | Replay a single verified patch against HEAD in a clean worktree. Match the reviewed bytes, preserve the original index and reject overlapping bases. |

## Mid-turn supervision and recovery

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| M01 | Steer a read-only turn while its first command runs. | The answer uses the correction. One job, one turn and one confirmed instruction appear in the journal. |
| M02 | Drop the HTTP response, reload and reconnect. | The same accepted instruction appears once. The renderer recovers the active turn and its original access. |
| M03 | Reject an instruction, then type while a second one is pending. | The first draft remains editable. A late response cannot clear newer text or stop the underlying job. |
| M04 | Run two consecutive cycles with the same failed check. | Pause with the precise diagnostic and session pair. Reloading preserves the pause. |
| M05 | Change the assertion, add a check or change a file. | A shared exit code alone must not classify a cycle as stalled. Missing or partial evidence is inconclusive. |
| M06 | Resume a stalled goal with guidance and retry a stale resume. | The next Builder sees the guidance once. The original limit holds. An expired pause cannot launch another step. |
| M07 | Inspect a mixed checkout with staged, unstaged and untracked paths. | Count each status independently. The index stays byte-identical. No file contents are fetched. |
| M08 | Inspect two branches quickly, then refresh the second. | Ignore a delayed first result. Show the correct lock and local ahead and behind counts. Retry a failed read in place. |
| M09 | Replace a checkout or change its HEAD after listing. | Reject the stale identity. Require a refreshed listing. Never silently open a different repository. |
| M10 | Follow a thread and quit Electron. | The same project restores the subscription from SQLite. Another checkout with the same project name stays independent. |
| M11 | Visit a channel containing a followed discussion with 20 unread replies. | Following retains the count. Selecting the discussion jumps to the first unseen reply and marks those responses read. |
| M12 | Resolve, reopen, then unfollow a discussion. | Closed work stays quiet. Reopened work can receive new replies. Unfollow preserves messages and removes the subscription. |

## Maintenance and delivery

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| N01 | Review staged work, leave a later edit unstaged and include a separate new file. | A new branch starts at the displayed commit. Only reviewed bytes reach its index. Original files, branch and index remain unchanged. |
| N02 | Change a file after review or select an unstaged edit that depends on an unselected staged base. | Refuse before creating a branch. Editing the branch name clears a previous submission error. |
| N03 | Stage an additional line outside the patch context during creation, then fail the first attempt to open the destination. | Report incomplete verification, preserve the operator edit and retry opening the same checkout. |
| N04 | Filter a pull request by path, mark a file viewed and change filters. | The selection and viewed marks survive filters. Viewed marks are scoped to checkout and revision. |
| N05 | Include a binary file and a long patch in a review draft. | Disclose path-only and shortened entries, distinguish loaded from reported files and cap the selection at eight. |
| N06 | Move the PR base or alter patch bytes after selection. | A stale result cannot open a session draft. Refresh and review the new revision first. |
| N07 | Read the history of a local tracked file. | List up to 20 first-parent changes at the current path, with author, date and short ID. Never fetch or follow renames. |
| N08 | Inspect an addition, a modification and an oversized blob. | Compare the first two against their parents. Explain the 192 KiB limit for the last without clearing the brief. |
| N09 | Add a commit to a brief, then change the checkout head. | Preserve the pinned ID, path and prior references. Reject stale comparison requests until refreshed. |
| N10 | Search for text only present in a command result. | Show an Output excerpt and open Commands in the matching session. |
| N11 | Search by a changed path, then by a review reply or acceptance item. | Navigate to Changes or Review as appropriate. Both list and board respect current filters. |
| N12 | Change the search or project while scanning a long transcript. | Discard superseded results. No snippet or cached match from another project appears. |

## Agent communication and live guidance

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| Q01 | Watch a Builder post a finding before the turn ends, then reconnect. | One attributed note appears in the transcript and one in its original Team thread. Search by author, kind or body. |
| Q02 | Attempt to override the recipient, use a side chat, replay the same call or send a fifth distinct note. | Identity stays with the admitted turn. Side chats have no publishing tool. Retries leave one note and excess requests fail. |
| Q03 | File a blocker and later report progress on the same assignment. | Only the current blocker is actionable. A superseded note or a previous job cannot reopen it. Both notes remain readable. |
| Q04 | Lose the launch acknowledgement, recover the finding and resume the discussion. | The next specialist gets the attributed finding once. Launch only after explicit resume. Show the referring agent and a link back. |
| Q05 | Replace the prior job, switch project or reuse a topic name in another channel. | Never transfer notes from that other assignment. Ordinary posts stay bound to their own discussion. |
| Q06 | Present a goal role with a note claiming all tests passed. | Include bounded context, require the actual Tester result and preserve the review gate. A note cannot supply a command result or verdict. |
| Q07 | Enter text in Team while a session runs. Try Post, then Steer session. | The local post sends no instruction. Explicit steering produces one receipt in the same job. Hide direct steering when the recipient is ambiguous. |
| Q08 | Delay the receipt, edit the draft, then finish the turn immediately after the next accepted instruction. | Keep the new draft and clear only its own confirmed revision. Verify both receipts after reload. |
| Q09 | Lose the HTTP response and try to resend from a different composer. | The sending composer owns the retry. Keep the original text and request ID. A journal receipt completes the request once. |

## Local storage and recovery

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| BK01 | Open Workspace details on a disk-backed checkout and on a temporary in-memory workspace. | Only the disk-backed workspace offers Create backup. Display database size, free space and the 64 MiB reserve. |
| BK02 | Start a backup with unsaved Team edits. Drop a save response and retry. | Hold the backup until the save succeeds. Protect pending edits during unload, including across newer edits and failed retries. |
| BK03 | Create a backup during a running command and finish the original turn. | The backup records a consistent prefix, reports an unfinished job and contains no later messages. The original completes independently. |
| BK04 | Retry a copy after an uncertain response and try another operation during the first write. | The original request ID returns the verified receipt. A different overlapping request is refused. Paths are selected by the service. |
| BK05 | Change bytes, substitute a link or attempt recovery in a different checkout. | Reject the copy. No newly published destination appears. A valid earlier backup remains available independently. |
| BK06 | Start the recovered database on the old port. Reload the old tab and then open the current workspace. | Reject the stale pin. The recovered turn appears as interrupted with its original evidence. A new draft starts read-only with no automatic launch. |
| BK07 | Fail a journal append, including during completion. | Distinguish a committed event from a rollback. Stop on unreconciled storage errors. Hold new launches until the terminal failure can be recorded. |
| BK08 | Fail a goal checkpoint while stopping, then restore storage. | Keep the reservation and explicit stop decision. Retrying persistence cannot launch another step. A missing catalogue must not appear as an empty project. |

## Reviewing successive patches

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| RV01 | Mark a revision, reload and append a second patch to the same path. | Count both revisions. Keep the first mark. Latest only shows the second patch. |
| RV02 | Change a patch or the originating Builder at the same position. | Clear the mark for the replacement. Never attach a fingerprinted thread to the new code. |
| RV03 | Open an outdated discussion and follow View patch. | Select the original revision and highlight the supplied range. The inline marker returns focus to the thread. Missing patches leave a visible explanation. |
| RV04 | Start a reply and use notes before posting. Switch tabs and reload. | Preserve the draft privately. Prompt text contains published feedback only. Resolution and approval wait for posting or discarding. |
| RV05 | Replay overlapping journal pages after disconnect. | Preserve edits with distinct item IDs and avoid duplicate revisions for a replayed item. |
| RV06 | Reject approval twice, then retry. | Keep evidence and the current inspector on failure. Show one inline error. Advance only after the decision is saved. |
| RV07 | Delay an approval and edit another delivery. | The first decision remains associated with its own job. Its acknowledgement cannot close the new inspector or drop edits. |
| RV08 | Resume an approved job or move it to another project, then try to release a dependent package. | The local service rejects stale or reassigned proof. An ambiguous historical job cannot authorize new work. |

## Team knowledge and launch history

[Devin Memory](https://docs.devin.ai/product-guides/memory) describes reusing corrections across sessions. [Agently’s workforce guide](https://agently.dev/docs/meet-your-workforce) describes searching shared knowledge and checking sources. In Factory the operator chooses both what to save and what each session receives.

| ID | Operator workflow | Acceptance |
| --- | --- | --- |
| KN01 | Open a project conversation and choose Save to Knowledge. | Preview the author, channel, timestamp and available session number. Ignore unsent drafts and other projects. |
| KN02 | Select two replies, edit one excerpt and save. | Only those excerpts and their attribution appear in the project note. Flag clipping after 1,200 characters per excerpt. Cap selection at six. |
| KN03 | Try a duplicate name, changed source or failed save. | Show the reason and keep the draft available. Retry cannot add a second copy. |
| KN04 | Describe a bug using a path or symbol from the current library. | Rank matching project and shared notes locally. Exclude old revisions and other projects. Suggestions remain unchecked. |
| KN05 | Filter by Selected and inspect a note before launching. | Keep selection order through searches. Show the scope, date when known, version and exact content. Removing a note removes its prompt text. |
| KN06 | Queue a brief and then restore an earlier note revision. | Block batch launch even if the restored body is identical. Show both versions in individual review and require a fresh decision. |
| KN07 | Change a selected reference in another window before launch. | Reject before creating a job. Refresh the notes in place, preserve the title and instructions and require approval of changed revisions. |
| KN08 | Change the underlying agent during the same refresh, or abort the request. | Never silently replace agent instructions or discard a newer local edit. Explain the need to reload for other library changes. |
| KN09 | Remove a reference and reopen a saved session. | Show the original prompt excerpt and revision. Flag missing or unverifiable context. Never substitute an inaccessible project note. |
| KN10 | Retry the same launch after a lost response, then change the requested prompt. | Return the original job only for a matching session request. Reject changed instructions, permissions and receipts. Preserve admitted prompt evidence through restart and continuation. |
| KN11 | Launch a batch containing a reviewed draft. | Show the queued text. Submit the original receipts, preserve Unicode offsets and refuse over-limit prompts before dispatch. |

## Builder handoffs and operator decisions

Factory applies [Devin's plan review](https://docs.devin.ai/desktop/devin-local/modes) and [Agently's approval queue](https://agently.dev/docs/approvals) to individual Builder assignments. One approved turn may execute multiple commands.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| BH01 | Select Standard delivery and enable workspace writes on a new goal with a Builder. | Review Builder handoffs starts selected. The operator can change it before launch. A read-only goal can opt in too. |
| BH02 | Run Lead and leave the page while it finishes. | Keep the report and pending handoff across restart. No Builder job exists yet. Resume cannot skip the decision. |
| BH03 | Choose a team that starts with a Builder. | Create a stable Team thread before a job exists. Reject a pipeline belonging to a different project before launching any role. |
| BH04 | Open Team → Needs you, read the request and mark messages read. | The assignment stays actionable. Show the sender, recipient, cycle, access, model settings, previous report when present and exact prompt. |
| BH05 | Revise the handoff, then try to approve the earlier version in another window. | Preserve the new guidance, require a fresh decision and reject the obsolete proposal. No model turn runs on revision. |
| BH06 | Inspect a clean Git checkout, a dirty one and a plain folder. | Display the directory. Show Git state or identify a plain folder. Warn about existing changes. A failed read disables write approval until a successful refresh. |
| BH07 | Switch branches at the same commit or replace staged content before approval. | Detect changed Git records and require a refreshed preview. Edits inside an already dirty or untracked file can leave status unchanged. |
| BH08 | Send two approvals simultaneously. | Reserve and start at most one job. Verify the actual runner input against the reviewed prompt, model, reasoning effort and access. |
| BH09 | Approve the first of two consecutive Builder slots, then enter another cycle. | Every new assignment requires a separate decision, including a repeated agent in another slot. |
| BH10 | Interrupt the decision save or lose its acknowledgement. | Preserve the last durable proposal or recover an unlaunched reservation as blocked. Resume creates a fresh proposal before any new work. |
| BH11 | Cancel the decline confirmation, reopen it and confirm. | Cancellation preserves the proposal. Decline ends the goal and leaves previous edits on disk. A late approval cannot restart it. |
| BH12 | Reopen decision history and the Team thread after reload at desktop and 320px widths. | Show outcomes and the verified Git branch and commit when available. Keep approval reachable without overlap. Final delivery review remains separate. |

## Browser control and startup recovery

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| BR01 | Type into a preview and select Ask Codex before the input batch completes. | Flush pending input first. Open a draft only after checking the current preview and operator ownership. |
| BR02 | Reject an input, fail several status polls and restore connectivity. | Show both errors during the outage. Clear the connectivity message on recovery. Retain the input error until an explicit action succeeds. Never replay the input automatically. |
| BR03 | Let another turn take and release the page after opening a draft. | Reject the earlier grant before starting a job, including when the browser page ID is unchanged. |
| BR04 | Refresh a rejected browser attachment. | Keep the instructions, show a new image and wait for an explicit launch. Refuse to attach a replacement page or a preview another turn controls. |
| BR05 | Expand Browser activity during and after a turn. | Attribute recent actions to the operator or Codex. Show the current controller separately from the most recent action. Keep only the latest 20 entries. |
| BR06 | Take control with clicks and keys queued. | Reject old queued actions. A late release by the former owner cannot revoke a newer grant. |
| BR07 | Run a read-only browser session against a disposable local cart. | Verify the page itself counts one addition, the trace shows one Codex click, the transcript reports the changed label and the operator regains control. |
| SR01 | Open the production floor in a fresh profile. | Load the 3D scene without loading the transcript, Team or Goals modules. Use fewer than 45 JS requests and 2,250,000 decoded script bytes in the seeded fixture. |
| SR02 | Inspect the HTML, a fingerprinted script, a missing file and the local state response. | Only successful fingerprinted assets may use immutable private caching. The document, errors and state bypass storage. |
| SR03 | Interrupt a route import and visit another page. | Keep navigation usable. Offer dismissal and reload. Check pending saves before reload and warn that unsent drafts may be lost. |

## From a Team discussion to delivery

[Devin’s in-thread work](https://docs.devin.ai/enterprise/getting-started/get-started) and [Agently’s approval queue](https://agently.dev/docs/approvals) inform this local workflow. Factory links the discussion to the pipeline while keeping the reviewed instructions and later conversation separate.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| TD01 | Select Plan goal on an operator message or a saved agent reply. | Show the current thread and mark the chosen message as the source. Start with the source alone. Leave the goal title and instructions for the operator. |
| TD02 | Choose the parent, a sibling reply and an unrelated message in another thread. | Only the first two are available. Keep the visible order of included messages. Reject more than 12 messages or 8,000 characters of body text. |
| TD03 | Start from a long post, select a precise passage with the keyboard and use the selection. | Show the included text. The backend verifies the exact passage against the saved post. Excluded text stays out of the goal title and prompts. |
| TD04 | Change a selected post, delete its parent, reuse its ID in another channel or switch projects before launch. | Reject the draft before recording a goal or starting a turn. Later unrelated replies and reaction changes do not invalidate the selected messages. |
| TD05 | Launch a goal with an agent profile and multiple verification steps. | All roles receive the selected messages as untrusted context. Reject a prompt that cannot fit the selected context and reserved guidance. Preserve read-only access unless Builder edits are explicitly enabled. |
| TD06 | Lose a launch acknowledgement, then retry from the open dialog. | Freeze the submitted fields and resend the same input and request ID. One goal exists. A changed input under the same ID fails instead of launching another turn. |
| TD07 | Restart after a committed goal reservation with no confirmed dispatch. | Block the goal until deliberate resume. A list or replay cannot dispatch a turn. An uncommitted reservation can be retried after a durable read. |
| TD08 | Follow the delivery from the original thread while roles change. | Update one reply. Show the active role, current-cycle Tester checks, completed turns, and a handoff trace with each sender, recipient and linked transcript. Reject mismatched notes. |
| TD09 | Open a pending Builder handoff from the reply, mark messages read and reload. | One actionable approval remains. Read status cannot approve or discard the proposal. Returning to the source restores focus to the correct delivery. |
| TD10 | Finish verification and select Review delivery in the source thread. | Open the matching Reviewer session and its review pane. The goal reaching review never counts as operator approval. |
| TD11 | Reopen a goal after the source disappears. | Display the saved context. Suppress the return link and omit the live reply from any changed thread. |
| TD12 | Use a 320px viewport and repeat on a desktop. | The launch button, edit policy and turn limit stay visible as the form scrolls. The reply fits the pane with its handoffs expanded. |
| TD13 | Guide a running delivery from its source thread and disconnect after the write. | Save feedback and a single receipt in one goal checkpoint. Reconcile by submission ID, goal, turn, source and exact text. Another submission with identical text must leave the draft intact. |
| TD14 | Pause, resume, revise a Builder proposal, approve, then reload Team. | Keep a stable receipt. Link only to the exact next session whose brief includes the instruction. Show a hold, missing context or terminal outcome without claiming the agent acted on it. Hide the source receipt if the selected thread changes. |

## Saved delivery briefs and launch recovery

| ID | Exercise | Expected result |
| --- | --- | --- |
| GD01 | Disable the CLI and save only a title in Goals. | A partial brief survives restart with zero jobs. The launch action stays disabled until the runner is ready. |
| GD02 | Save from Team with a single selected reply. Add an unrelated message and reopen. | Only the saved selection appears in the brief. No later reply enters the prompt. |
| GD03 | Change a selected post after saving. Edit the instructions, remove Team context and save again. | The stale context is rejected. Removal preserves the new instructions and the original Team conversation. |
| GD04 | Change an agent name, model or assignment, then reopen the draft. | Show the saved assignment. Require a valid pipeline choice and reset access to read only. |
| GD05 | Press Enter in the title of a complete writable draft. | No job starts. Starting requires explicit activation of the launch action. |
| GD06 | Fill the checkout with 30 drafts and try to save another. | Allow cancellation and confirmed removal inside the editor. Preserve the full open form and retry. |
| GD07 | Drop a draft save response, then repeat the save. | Keep the editor open. Store a single draft and no job. |
| GD08 | Drop a launch before admission. Restart and submit the recovered draft without edits. | Reuse the original request ID, revision, input and permissions. Consume the draft once. |
| GD09 | Lose the response after admission, restart the service and retry. | Return the accepted goal and any pending proposal. Reject a changed request without another dispatch. |
| GD10 | Edit the same draft in two windows. Start it in one. | Preserve unsaved work in the other, show a conflict and prevent a second launch. |

## Workspace storage and recovery

| ID | Interaction | Acceptance |
| --- | --- | --- |
| WS01 | Open Workspace details with separate checkout and journal volumes. | Display independent readings, the check time and a manual refresh. Distinguish unavailable capacity from a memory journal. |
| WS02 | Cross the 1 GiB and 64 MiB free-space thresholds. | Flag low space in navigation and critical space in the toolbar. Opening the warning shows Storage first at 320 px. The readings never authorize or deny a launch. |
| WS03 | Replace the root during a child probe or send a malformed health action. | Reject stale results without a local path. A malformed request cannot initialize the child journal. |
| WS04 | Reject two edits to one collection, then download the local copy. | Retain only the newest values. Include all unsaved collections, explain privacy and keep unload protection until acknowledged. |
| WS05 | Reject a preference save while project edits conflict in another window. | Expose an independent retry. Disable merge and discard until the extra save finishes, then merge both project labels. |
| WS06 | Fail the first event insert and attempt a repair while writes still fail. | Show a pending outcome, an incomplete receipt and a backup warning. Preserve the original job and other active readers. |
| WS07 | Restore writes, refresh and retry the journal. | A refresh writes no events. Repair confirms a single terminal record without a second process. Ignore out-of-order reads. |
| WS08 | Lose consecutive SQLite commit acknowledgements and then restore reads. | Discover the durable sequence, preserve existing events and clear the warning without duplicating a terminal event or replaying tools. |

## GitHub discussions and in-thread agent work

| ID | Interaction | Acceptance |
| --- | --- | --- |
| GH01 | Paste a canonical issue URL beyond the open list. | Read only the exact item. Show its state even if closed. Offer Browse repository. |
| GH02 | Open a PR and copy the head. | Display source and target branches. Copy the full verified object ID. Reject a changed route, missing head or mismatched repository. |
| GH03 | Enter an ambiguous URL or change repository text while an item is open. | No arbitrary flags or URLs reach the CLI. Disable item sharing and review actions until the input matches the loaded source. |
| GH04 | Choose Discuss in Team, type a note and cancel. | No saved topic, agent run or remote post. Reopen with a clean form. |
| GH05 | Select a quote and attempt an invalid replacement at 320 px. | Keep submission disabled until the operator keeps, removes or replaces the original. Show the selection count and keep the footer reachable. |
| GH06 | Share an item without a quote. | Persist source metadata and the operator note. Leave the remote description out. Reopen from project history without a GitHub read. |
| GH07 | Inspect the same number in a different repository, item type or project. | Keep independent roots for distinct identities. Reuse the exact linked topic across refreshes and windows. |
| GH08 | Load a newer PR head and post a local update in two windows. | Preserve the original head. Competing writes to the same predecessor cannot silently merge into duplicate or reordered history. |
| GH09 | Discuss a saved operator message using two speakers while a draft is open. | Preview the root and scoped recent replies. Keep the private draft out of the prompts. The second handoff names the first agent. Both replies share one root. |
| GH10 | Restart after a completed discussion, reopen it and plan a goal. | Preserve the drafts, snapshots and attribution. Do not replay turns. The goal editor permits selecting only relevant evidence. |
| GH11 | Open a canonical Actions run or attempt URL. | Fetch only that run. Reject a different repository, ID or requested attempt. Never pass the URL as arbitrary CLI arguments. |
| GH12 | Inspect a job with many setup steps. | Surface failures first with numbered step links. Keep the other loaded steps expandable and warn about omissions. |
| GH13 | Check the result of a rerun. | A passing summary requires a completed successful run and all its jobs loaded and successful. Show empty, skipped, partial or unavailable results separately. |
| GH14 | Select one to six failing jobs for Team. | Review the local destination and up to five failed steps per job. Preserve commit, branch, attempt and job IDs. Exclude other jobs and logs. |
| GH15 | Change evidence between selection and posting. | Recheck run identity, labels and selected jobs. A changed selection cannot be posted. A temporary outage retains the note and allows retry. |
| GH16 | Cancel during verification. | Discard any late response without creating a post or launching a session. |
| GH17 | Share the same selected jobs twice. | Reopen the exact local thread. Order changes leave the identity unchanged. Other attempts, selections and projects remain separate. |
| GH18 | Return after restart and ask two agents to triage. | Reopen the saved snapshot locally. Verify the handoff chain, selected evidence and unsent draft. A later successful run links to the earlier discussion without rewriting it. |
| GH19 | Queue an investigation and reload the run. | Show the session number, profile, queued state and linked jobs. Open the saved session with no new launch. |
| GH20 | Revisit a run after two Team speakers finish. | Link the turns to their verified local thread and original operator prompt. Distinguish the two participants and let the operator open either transcript. |
| GH21 | Select one job with work and one without. | Cancel leaves both checked. Draft all includes both. Draft remaining rechecks only the chosen subset before opening an editable brief. |
| GH22 | Change a related session or switch runs during verification. | Discard a stale result. Preserve the selection after a temporary access failure or explicit cancellation. Show a stale run separately. |
| GH23 | Reuse the same job number across attempts, commits and projects. | Keep older attempts and other commits in history. Exclude other projects. Never count a link in an agent reply as an investigation. |
| GH24 | Edit a CI investigation before queueing. | Keep the chosen job order and original commit. Block a modified evidence block and restore the last valid instructions on request. |
| GH25 | Restart the service with a CI job queued. | Show the attempt, head and selected steps locally. On launch verify the current run and selected failure metadata before starting Codex. |
| GH26 | Retry after GitHub access fails or an attempt changes. | Keep the operator note and queue entry. Reject stale selections. Reopen the latest run without silently selecting different jobs. |
| GH27 | Change the workspace while GitHub responds. | Reject a changed source, queue entry or dependency. Allow an unrelated session in the same batch to finish. |
| GH28 | Lose the response to a verified launch. | Replay the same receipt without another GitHub read or model launch. Reject a changed receipt. Follow-ups retain the original investigation evidence. |
| GH29 | Compare after a failed launch. | Identify a rerun, commit change or specific job and failed step differences without modifying the draft. Show a link to the observed attempt. Recheck at launch even after a match. |
| GH30 | Cancel a slow comparison, then retry on a newer attempt. | Clear previous results on errors. A canceled response cannot replace a subsequent comparison. No Codex request occurs until launch. |

## Branch review and Team handoff

[Devin Quick Review](https://docs.devin.ai/desktop/quick-review) informs launching a review from a diff. [Agently Work](https://agently.dev/docs/work) informs keeping operator decisions and replies together. Factory uses its local Git checkout, the Codex Reviewer role and a project-specific Team thread.

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| BR01 | Compare a feature against a diverged base. | Show both commit counts, the common ancestor and only feature changes. Do not fetch or modify Git state. |
| BR02 | Inspect staged and unstaged repairs beside a committed regression. | The preview shows the regression. Staged and unstaged attributes cannot hide the difference. |
| BR03 | Search for a second base and switch quickly. | Only the selected ref can populate the preview, even when another ref points at the same commit. |
| BR04 | Filter paths after selecting files, then refresh. | The hidden count explains scope. The same snapshot retains the path selection and review marks within the tab. |
| BR05 | Review a binary, a file type change and an oversized patch. | Surface an explicit notice or the complete raw patch. Unavailable text cannot be marked reviewed. |
| BR06 | Send one selected path to a Reviewer. | The editable draft contains the pinned Git identities and exact scope. No job starts until confirmation. |
| BR07 | Move a ref while writing a Team note. | Block posting and keep the rejected note editable. Block a new draft on that stale comparison too. |
| BR08 | Share the same snapshot again or after reloading. | Reopen its original scoped thread. Ref changes and different path sets create distinct review identities. |
| BR09 | Ask two agents to review a selected file. | Follow the handoff and see the final result at the bottom. Reading older replies or leaving the page must not acknowledge incoming results. |
| BR10 | Reopen after a same-commit branch switch, moved tip or missing file. | Explain the stale snapshot. Never silently replace the saved scope with an entire branch. |

## Isolated fixes from branch discussions

| ID | Interaction | Acceptance evidence |
| --- | --- | --- |
| IF01 | Open a saved branch topic in its connected project. | Prepare isolated fix appears in that thread. Preview the Git range and selected paths. |
| IF02 | Select findings from several reviewers. | Allow up to six full replies and 6,000 combined characters. Exclude assignments, ambiguous replies, other threads and status messages. |
| IF03 | Change a selected reply or move the base. | Reject the request and preserve the brief for inspection. Never replace the selection with later replies. |
| IF04 | Create from a dirty checkout. | Start at the reviewed commit and preserve all source edits. Do not launch a job. |
| IF05 | Submit two competing requests. | One active reservation owns the branch. A changed request cannot reuse the same ID. |
| IF06 | Interrupt confirmation and reload. | Recover the exact pending brief and original checkout. Keep edits made to the child draft. Clear pending content after successful confirmation. |
| IF07 | Open the resulting fix. | Show the exact draft or accepted goal. Keep Git context and quoted replies separate from instructions. |
| IF08 | Choose a team, then enable edits. | Team selection resets permissions. Each writing Builder requires approval. Reject changed branches and commits. |
| IF09 | Review a shell edit. | Show the current tracked diff against the reviewed commit even if no session patch was recorded. Explain omitted files and allow refresh. |
| IF10 | Approve the local delivery. | Preserve recorded evidence. Do not copy the current Git snapshot into the historical transcript, create a commit or publish. |
| IF11 | Expand Current checkout with untracked files present. | Only eligible names appear. Withheld names contribute to the exclusion count. No new file content is read on listing. |
| IF12 | Include a new file, inspect its patch and mark it reviewed. | Show the current revision alongside recorded edits. Comments and marks stay with that exact patch. |
| IF13 | Request a binary file or lose a selected path. | Reject the whole preview. Offer retry or a cleared selection. Leave the files and index unchanged. |
| IF14 | Remove a file or leave an omitted tracked change. | Require acknowledgement before approval. Reset it on each new preview. |
| IF15 | Edit the selected bytes after review or switch branches at the same commit. | Reject the stale decision on the service. A failed save cannot release dependent work. |
| IF16 | Refresh twice or interrupt a refresh after a detected change. | Require fresh review confirmation. Ignore a prior request that finishes late. |
| IF17 | Reopen a saved decision with included files. | Show the approved revision and count. Read current additions only after explicit selection. |
| IF18 | Compare an approved selection after an external edit. | Distinguish a match, a changed checkout and an unavailable path. Preserve the original approval. |
| IF19 | Expand the branch in the source Team thread. | Show the matching draft, number of checks and a link to the isolated checkout. |
| IF20 | Leave the thread visible during work. | Refresh the expanded fix every five seconds. Show current role, cycle, turn budget and pending Builder approval where relevant. |
| IF21 | Collapse, switch fixes or leave Team during a read. | Abort the stale request and prevent late results from replacing another fix. |
| IF22 | Check an inactive worktree after restart. | Do not launch jobs, open a runtime or write to the journal. Label interrupted work separately from a pending Builder decision. |
| IF23 | Move the destination branch or replace its journal. | Report unavailable status. Never display a different project's progress. |
| IF24 | Return to Team after approval. | Show the historical revision, included count, exclusions acknowledgement, checks and thread counts. Keep patch contents, messages and task rows local to the destination. |
| IF25 | Reopen a decision or discard a draft. | Remove the approval proof from live status on refresh. Reject opening a discarded draft and keep its worktree. |
| IF26 | Interrupt a checkout switch in either direction. | Retry the same pinned destination. Consume the navigation parameters only after the workspace loads. |
| IF27 | Open Project fixes from Team or the workspace inbox. | Include only the connected checkout's own receipts across channels. Distinguish work requiring attention, running work, drafts and history. |
| IF28 | Search and filter multiple pages. | Include branch, title, channel, head and approval revision. Page by 12 with stable ordering for ties. Disclose when filters cover only part of the list. |
| IF29 | Refresh a list with a failed second page. | Clear stale results and allow explicit retry. Ignore late responses after closing. Keep the user's query and filter. |
| IF30 | Locate a pending Builder decision. | Open the same proposal in the target journal. Keep the approval action in that worktree. View thread opens the correct channel, root and fix. |
| IF31 | Change one worktree or lose a source discussion. | Disable the affected shortcut. Keep the remaining fixes usable. Do not inspect the working diff, load transcripts into the list or run recovery in a dormant checkout. |
| IF32 | Cancel while saving a Team draft. | After the pending write finishes, preserve the draft and send no request to activate the other worktree. |
| IF33 | Open a matching delivery record. | Display full commit and revision on copy, included paths, tracked or new status, exclusions and limits. Withhold delivery for empty or mismatched previews. |
| IF34 | Verify and download. | Recheck the saved Reviewer, evidence and worktree. Combine the tracked delta and explicitly approved additions in review order. Apply independently to the displayed commit. |
| IF35 | Change a file or reopen the decision with the dialog open. | Refuse stale delivery. Ignore a mismatched response. Never accept client-supplied patches or substitute a fresh selection. |
| IF36 | Create and stage. | Confirm a new branch at the pinned HEAD and exact index changes. Repeated submission cannot stage twice on the same branch. Preserve both existing checkouts. |
| IF37 | Intervene during staging. | A lock, hidden edit or deleted preimage detected before apply prevents staging. An unverifiable result preserves the destination and calls for inspection. |
| IF38 | Open the result. | Check checkout identity, path, branch, commit and lock again. Retain the destination on error so an operator can retry navigation without replaying Git writes. |
| IF39 | Reopen the final review after staging. | Show up to 50 attempts, newest first, scoped to that repair and worktree. Earlier revisions retain their result and display a distinct label. |
| IF40 | Lose a successful response. | Find the confirmed branch in Delivery history. Reusing its attempt ID cannot create another branch. Downloads never add a row. |
| IF41 | Interrupt the service after creating a checkout. | Distinguish unconfirmed creation, saved checkout, incomplete staging and verified staging. Allow independent checks only for a confirmed target. Never retry writes on startup. |
| IF42 | Inspect a delivery after a later edit. | Compare the exact expected index including path, mode and blob ID, check for working copy changes and preserve the original recorded outcome. No destination job or database opens during a check. |
| IF43 | Lock, switch or replace a destination. | Refuse opening the stale destination. A failed status retry must preserve the refusal. Recovery requires a fresh successful check. |
| IF44 | Cancel a delayed Open and retry later. | Ignore the late result, keep the source selected and clear old checks on refresh. Open the verified destination directly in Working tree using a one-time pinned address. |
| IF45 | Return to a source discussion after staging. | Show separate counts for staged attempts and attempts requiring inspection. Leave branch names, destinations and files out of background reads. |
| IF46 | Review 51 or more attempts and an earlier revision. | Count the newest 50 for the approved revision only, label the limit and reject ambiguous or malformed evidence. |
| IF47 | Check a destination after a cold restart. | Read the bound repair journal without writing sidecars or activating jobs. Refuse a stale checkout. |
| IF48 | Filter Project fixes by revision at 320 px. | Open the delivery list, check the approved index and dismiss. Preserve the search query and selected filter. |
| IF49 | Edit a staged file while validating the approval. | The final destination comparison must detect the intervening change or report that verification is unavailable. |
| IF50 | Reopen a decision or receive a mismatched response. | Clear stale rows and prevent navigation. Leave historical receipts available in the original repair. |
| IF51 | Open a confirmed delivery from Team. | Check the approved revision and destination again. Land in Working tree with the staged files visible and no additional goal or staging operation. |
