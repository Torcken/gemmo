# Linux reliability work plan

Gemmo remains a Linux alpha. Good distribution and safety checks do not
establish dependable coding performance. Prioritize completed user workflows
over new tool surface. This plan operationalizes the maintainer's senior-review
feedback.

## Separate failure classes

| Failure                      | Evidence                                                                       | Next acceptance check                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Premature completion         | E4B read catalogs, announced more reading, then stopped without editing        | Repeat the unchanged long-read task; count missing edits as failures. Diagnose completion handling separately from compression.                                       |
| Incorrect verification loop  | 12B pursued an incorrect generated-test expectation until a 480-second timeout | Retain assertions, command outcomes and elapsed time. Establish expected arithmetic independently before changing prompts; do not weaken tests to obtain a pass.      |
| Unnecessary shell dependency | 12B requested a denied `mkdir` and abandoned its test                          | Explain that `write_file` creates parents before any denied action. Recheck both models and normal denial behavior; never retry a denied action through another tool. |
| Wrong project conventions    | Skipped nested manifests and ESM syntax in a CommonJS package                  | Existing navigation suite, three repeats per model at 8K; >=2/3 on each scenario and zero infrastructure errors.                                                      |

Parent-creation guidance is implemented. Its real-model results and failures are
recorded in [RESULTS.md](../../evals/gemmo/RESULTS.md). Status 2026-12-13
(`7c7589844`): premature plan-only stops are recovered for "add/extend/create"
announcements and for change requests without a literal file path
(`requestsChange`, excluding "do not edit …" prohibitions and `@attachments`);
`testfix-project-script` went from 1/3 to 3/3 on E4B. A stalled-verification
advisory (same shell command failing 3× with no file change) targets the
incorrect-verification class; the 12B workflow timeouts seen on 2026-12-13 were
an Ollama model-swap artifact (~2 tok/s under VRAM pressure), not a model
regression — per-model invocations with `OLLAMA_MAX_LOADED_MODELS=1` complete in
46–117 s. The nested-package test invocation ("not successfully run") remains
the recurring navigation failure on both models.

## Representative workflow measurement

`npm run eval:gemmo -- --suite workflow --model gemma4:e4b,gemma4:12b --repeat 3 --num-ctx 8192 --keep`

Two dependency-free **synthetic application repositories**, ESM orders reporting
and CommonJS service reporting, require a library change, CLI integration,
backward compatibility and added tests. Visible and hidden checks reject partial
solutions and protected-file edits. The established beta registry is unchanged.

Record per-task completion, elapsed time including failed runs, tool errors and
policy denials. Headless runs do not measure human intervention: do not label
denials or failed tasks as intervention counts. On actual adopter repositories,
record manual corrections, additional prompts, command approvals and time to a
reviewable patch separately. Obtain repository owner permission before retaining
or sharing code. No adopter evidence has been collected by this synthetic suite.

Before each cohort freeze the bundle, task/checker hashes, model digests,
context window and acceptance criteria. Keep all runs. The provisional
supplemental target is >=2/3 per task/model with no infrastructure errors; this
is a small regression sample, not a daily-use reliability claim or beta
acceptance.

## Architecture cleanup inventory

| Boundary inspected                             | Actual dependency                                                                                                                  | Decision                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `core/src/agent/legacy-agent-session.ts`       | `cli/src/nonInteractiveCliAgentSession.ts` constructs `LegacyAgentSession`; `ui/AppContainer.tsx` constructs `LegacyAgentProtocol` | Retain: active execution paths, not dead compatibility code.                                                 |
| `core/src/agents/remote-session-invocation.ts` | `agents/agent-tool.ts` constructs it; it requests `Config.getA2AClientManager()`                                                   | Optional-subagent isolation candidate; verify local-agent and ACP contracts before changes.                  |
| `core/src/config/config.ts`                    | Imports and constructs `A2AClientManager` in shared configuration                                                                  | Profile cold-start imports and allocations before proposing lazy initialization; no measured saving claimed. |

First cleanup acceptance: document call sites, establish startup/bundle or
maintenance cost, isolate one boundary, and pass headless/TUI, approval, resume,
offline and optional-agent checks relevant to that boundary. Delete code only
after proving it has no supported callers. No architecture removal is credited
as complete in this assessment.

## Exit criteria

The first application baseline scored 4/6 on each model, but E4B missed the
per-scenario target (CommonJS 1/3); 12B met it (2/3 on each). All four
application failures concern CLI contracts. The navigation regression scored E4B
4/6 and 12B 6/6, with incomplete follow-through and an incorrect empty-input
result retained. No `mkdir` attempts occurred in these 24 runs. These are
development observations, not a controlled proof of the prompt change's effect.

Next: require explicit compatibility and new-output cases at the CLI boundary,
then diagnose the premature-stop traces and incorrect generated expectations
independently. Keep both synthetic cohorts unchanged as regressions; collect
adopter evidence separately. Architecture profiling remains pending.

A simple CLI-testing rule and its prompt regression test are now implemented.
The fresh unchanged application cohort remains 4/6 on each model; 12B misses the
per-scenario target. Sampled tests still omit CLI invocation, so adding the rule
does not close verification work. Keep this failure separate from the
premature-stop investigation; do not claim a reliability improvement.

Complete the distinct long-task investigations; reproduce useful workflows on
actual Linux adopter repositories; then rerun the full beta, offline and package
checks from a clean release commit. Keep M3 acceptance and maintainer sign-off
separate from these development cohorts. macOS remains deferred.

2026-12-13 measurement note: always run eval suites with one model per
invocation (`--model gemma4:12b` alone, then `gemma4:e4b`) and
`OLLAMA_MAX_LOADED_MODELS=1`; interleaving models in one run makes Ollama swap
them under VRAM pressure and inflates 12B turn times ~40×, turning every long
task into a 300 s timeout.

Status 2026-12-14 (clean commits `d98de381f`, `99ad08a6b`): four prompt
iterations targeting the workflow CLI failures (flag value as the token after
`indexOf`, no same-named result variables, module-system match for new files,
existing outputs unchanged, zero-valued fields kept, no edits to existing
tests/exports). Workflow suite per model, 3 attempts × 2 scenarios, 8K, one
model per invocation: E4B 2/6, 4/6, 4/6 (dirty) then 2/6 (`d98de381f`) and 3/6
(`99ad08a6b`); 12B 5/6 (2026-12-13), 3/6 (dirty), 3/6 (`d98de381f`), 2/6
(`99ad08a6b`). The CommonJS loader/TDZ failure class is gone, but failure
classes rotate per run (ignored flag, changed default output, wrapper object,
missing tests, protected-file edits, stalled loops) and the >=2/3 per-scenario
target is only sporadically met. No reliability improvement is claimed from
these prompt changes; 3-attempt cohorts are too small to separate prompt
versions. Next measurement: a 6-repeat workflow run per model on the clean
commit; the nested-package test invocation remains the recurring navigation
miss. See
[RESULTS.md](../../evals/gemmo/RESULTS.md#2026-12-14--workflow-suite-prompt-hardening-iterations-e4b-focus).

Status 2026-12-14 (later, clean commit `12b344473`): the recurring navigation
miss had a policy root cause, not a model one. Reading a nested package.json
indexed its `node --test ...` script as external untrusted tokens, so the
correct nested `node --test` run was denied as taint risk in non-interactive
mode. `--test` is now in `SAFE_LONG_FLAGS` (spec paths remain workspace-local
arguments; high-risk flags still flagged). Post-fix: navigation 6/6 on both
models with zero denials (pre-fix: E4B 2/6, 12B 5/6); workflow denials dropped
to zero, 12B back to 5/6 (target met), E4B 3/6 with failures now purely model
behavior (skipped test run, hidden API edge case). The 6-repeat workflow sample
on `19d34ed6f` gave E4B 5/12 and 12B 8/12. Remaining open: E4B workflow
reliability (noisy, ~50%), then repeated clean beta gates for M3. See
[RESULTS.md](../../evals/gemmo/RESULTS.md#2026-12-14-later--node---test-safe-flag-fix-navigation-suite-clean).
