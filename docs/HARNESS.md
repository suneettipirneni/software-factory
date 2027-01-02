# Harness verification

Factory follows [Lauren Tan’s hierarchy](https://x.com/poteto/status/2130046873268334977). Start with a repeatable failure. Choose the cheapest reliable mechanism that can prevent it, and keep the counterexample in the repository.

| Layer         | What Factory should check                                                                                                                                                                     | Where to inspect                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Code shape    | Keep invalid phase transitions out of the orchestration loop                                                                                                                                  | candidateTransition and its event table      |
| Static checks | Reject mismatched worker and tool contracts before packaging                                                                                                                                  | pnpm exec tsc --noEmit                       |
| Behavior      | Reproduce the failure, keep failed test names, rerun both copies independently                                                                                                                | tests/production-candidates.test.ts          |
| Formal checks | For small finite models, enumerate legal edges and check invariants against an independent contract                                                                                           | tests/candidate-model.test.ts                |
| Runtime       | Check the current checkout, active turn, scope and work identity before exposing records                                                                                                      | supervisor, harness and workConversation     |
| Feedback      | In managed trials route a new failing builder result straight to the affected builder. Escalate repeated failures for independent diagnosis. Never use a builder pass as an independent vote. | trial assessment, round and evidence records |
| Judgment      | Ask reviewers for new counterexamples, user experience issues and tradeoffs. Evaluate changed instructions on comparable work.                                                                | independent ballots and product review       |

## Working context

Keep the standing brief small. [OpenAI’s harness account](https://openai.com/index/harness-engineering/) describes a navigable source of truth. [Anthropic’s context work](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) and [ACE](https://arxiv.org/abs/2510.04618) inform selective retrieval and retaining distinct observations. Roles have different information needs, as discussed in [Anthropic’s orchestration report](https://www.anthropic.com/research/multi-agent-research-system).

Authorized teammates can use factory_people to browse the directory, resolve a name or ID, and inspect public training metadata and recent project contributions. Isolated issue workers get their own crew and issue only through factory_issue_chat. When hasEarlier is true, builders can page back through retained public findings and responses eight updates at a time with `{"earlier":true}`. This leaves current messages unread and keeps name-based replies on the newest visible finding. Blind reviewers cannot use these channels to infer authors or other votes. Archived goal observations are available through factory_goal_history where eligible. Retrieved material cannot confer permission or establish verification.

Issue builders publish, reply and react through the same channel tool. A send resolves its recipient against the worker’s existing view before returning intervening messages. Retries replay the receipt without consuming newer messages. Replies can themselves receive replies or emoji. Distinct replies are preserved, and a worker can react to multiple messages in a turn. A shell notification distinguishes human posts, direct replies or named handoffs, and general updates without carrying peer text. A direct request can interrupt an unread burst of general updates once. Only a fresh read rearms notifications. Successful isolated builder browser calls return unread chat separately from browser evidence. A reaction cannot advance a ticket or authorize a change.

Public issue channels resolve the same project, board link and channel name in the worker and the app. Builders receive top-level human messages from that room with unread teammate updates. Reply targets are checked again against the saved post before delivery. Private threads, other rooms and independent ballots stay out of the feed. Messages provide context only. An operator’s explicit steering command continues through the normal goal controls.

Team sessions preserve acknowledgments through resume by attaching prior job and message IDs to the next admitted prompt. A resumed discussion must still match the original room and topic. Work notes are retained even when there are more than four. Handoffs select a bounded subset from the journal.

Repeated findings can prompt a proposed test model. The deterministic planner generates covering rows for pairwise interactions and escalates a repeated model to three-way interactions, following [NIST’s combinatorial testing guidance](https://csrc.nist.gov/pubs/sp/800/142/final). The rows are suggestions. Passing them cannot establish correctness for untested behaviors.

## Measuring changes

Record first-pass acceptance, time to verified result, model turns, suite invocations, human interventions and failures that escaped. Compare the same workload and verification requirements. A shorter prompt or fewer scheduled tests alone cannot establish faster delivery. Separate local contract tests, instrumented trials and observed customer work. Preserve the final human merge and publication decision.
