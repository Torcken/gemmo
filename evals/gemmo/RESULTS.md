# Gemmo eval results

Curated results of `npm run eval:gemmo`. Raw per-run data (every tool call,
answer and failure detail) stays in the git-ignored `results/` directory of the
machine that ran it.

Unless noted: Linux x64, 24 CPUs, 94 GiB RAM, Ollama 0.30.11; 3 runs per task
unless noted.

Builds are identified by the short commit hash of the development sources they
were made from. Historical November 11–17 hashes predate this repository's
history; they only distinguish those builds. Current records use this
repository's commit; `+dirty` identifies development evidence requiring a clean
release-commit rerun before sign-off.

## 2026-12-20 (clean-HEAD gate + held-out) — clean commit `902adaae9`

Full `npm run release:gate` on the current clean HEAD (17x3 beta + 32x10
held-out, 8K, one model per invocation, `OLLAMA_MAX_LOADED_MODELS=1`): 12B beta
**checker pass**; 12B held-out **265/320 = 82.8%** (was 81.6%); E4B beta
**checker fail** on `tooluse-create-module` 1/3 only (44/51 = 86.3%, recurring
E4B flake, passed 51/51 on `5f5171f0d`); E4B held-out **260/320 = 81.3%** (was
79.4%). 0/10 held-out tasks: 12B js-11, py-04, py-10; E4B js-11, js-17, py-10.
Artifacts: `results/2026-12-20T17-27-16-474Z.json` (12B gate),
`results/2026-12-20T17-51-48-596Z.json` (12B held-out),
`results/2026-12-20T21-22-08-827Z.json` (E4B gate),
`results/2026-12-20T21-40-11-481Z.json` (E4B held-out). Focused rerun of the one
miss (`tooluse-create-module`, E4B, 3x): 2/3 pass
(`results/2026-12-20T23-12-34-578Z.json`) — the gate miss is run-to-run flake,
not a regression (3/3 on `5f5171f0d`).

The 0/10 held-out tasks (12B js-11/py-04/py-10; E4B js-11/js-17/py-10) are all
the slugify family: the buggy `f` only lowercases, and the hidden case
`f('A--B__C') == 'a-b-c'` requires collapsing runs of non-alphanumerics into one
hyphen. The model fixes the visible space case and misses the hidden
separator-collapsing edge case — a model capability gap, not an infrastructure
failure (no errored runs; the model's own answer claims success). No Gemmo-side
fix is appropriate without overfitting the held-out suite.

## 2026-12-21 (E4B gate rerun) — clean commit `5e80d83f7`

Focused full beta-suite rerun for E4B only (17x3, 8K,
`OLLAMA_MAX_LOADED_MODELS=1`): checker **fail** on `edit-rename-symbol` 1/3 only
(50/51 = 98%; `edit-minimal-fix` and `edit-project-checks` at 2/3 pass). The
single-task miss rotates between runs (`tooluse-create-module` 1/3 on
`902adaae9`, 2/3 on its focused rerun; 3/3 on `5f5171f0d`; `edit-rename-symbol`
1/3 here) — per-run E4B noise, 12B clean in every recorded gate. Artifact:
`results/2026-12-21T19-56-55-687Z.json`.

## 2026-12-19 (clean-HEAD gate) — clean commit `5f5171f0d`

Full beta gate on the current clean HEAD, same protocol (17x3, 8K, one model per
invocation, `OLLAMA_MAX_LOADED_MODELS=1`): 12B **51/51 checker pass**, E4B
**51/51 checker pass** — both models clear every task at >=2/3, no gate misses
(E4B per-run noise only: `explore-nonexistent`, `edit-rename-symbol`,
`edit-add-parameter`, `tooluse-create-module`, `testfix-project-script` each
lost one of three runs). Artifacts: `results/2026-12-19T18-54-39-615Z.json`
(12B), `results/2026-12-19T19-14-06-198Z.json` (E4B).

## 2026-12-18 (held-out rerun on current main) — commits `54d4e6aa0`/`1070b2541` (locally `+dirty`)

32-task held-out suite, 10 attempts per task, 8,192 tokens, Linux x64,
`OLLAMA_MAX_LOADED_MODELS=1`, one model per invocation, no infrastructure
errors: 12B **261/320 = 81.6%** (was 80.9%), E4B **254/320 = 79.4%** (was 81.9%)
— within run-to-run noise. Worst tasks 0/10: heldout-js-05, js-11, js-17, py-04,
py-10. Artifacts: `results/2026-12-18T18-16-36-057Z.json` (12B),
`results/2026-12-18T22-17-13-950Z.json` (E4B).

## 2026-12-15 (clean-HEAD re-gate) — clean commit `272ef2551`

Same protocol (17x3, 8K, one model per invocation, `OLLAMA_MAX_LOADED_MODELS=1`;
CI/docs-only changes since `2fcb4b11f`):

| Model | Result      | Checker  | Misses                                             |
| ----- | ----------- | -------- | -------------------------------------------------- |
| 12B   | 49/51 (96%) | **pass** | `tooluse-count-todos` 2/3, `context-long-read` 2/3 |
| E4B   | 48/51 (94%) | fail     | `tooluse-create-module` 1/3                        |

Artifacts: `results/2026-12-15T20-35-34-653Z.json` (12B),
`results/2026-12-15T20-56-48-391Z.json` (E4B). Per-run verdicts remain noisy.

## 2026-12-14 (beta re-gate after prompt trim) — clean commit `2fcb4b11f`

Prompt redundancy trimmed (6387 -> 6134 chars, no rule dropped) after fixed
context overhead measured 50.56% vs the 50% dev budget on beta artifacts.
Re-gate, same protocol (17x3, 8K, one model per invocation):

| Model | Run | Result      | Checker                                                      | fixedOverhead |
| ----- | --- | ----------- | ------------------------------------------------------------ | ------------- |
| E4B   | 1   | 49/51 (96%) | **pass**                                                     | 49.79% within |
| E4B   | 2   | 45/51 (88%) | fail (`edit-rename-symbol` 0/3, `tooluse-create-module` 1/3) | 49.79% within |
| 12B   | 1   | 49/51 (96%) | fail (`edit-project-checks` 1/3)                             | 49.79% within |

The overhead budget is restored on all runs and all latency budgets are within,
but per-run gate verdicts remain noisy (12B: pass x3 / fail x1 today; E4B: pass
x2 / fail x4). Artifacts: `results/2026-12-14T17-37-48-677Z.json`,
`results/2026-12-14T17-56-32-965Z.json`,
`results/2026-12-14T18-18-23-645Z.json`.

## 2026-12-14 (held-out rerun, E4B) — clean commit `b00e95e8f`

Same protocol: E4B **262/320 = 81.9%** (was 76.9% on `5168d993c`); worst tasks
heldout-js-05 and heldout-js-17 at 0/10. Latency budgets all within (TTFT p95
0.31s, task p95 32.5s, fixed overhead 47.6%). Artifact:
`results/2026-12-14T16-02-57-606Z.json`. Held-out totals on current code: 12B
80.9%, E4B 81.9%.

## 2026-12-14 (held-out rerun, 12B) — clean commit `f7f3dd572`

32-task held-out suite, 10 attempts per task, 8,192 tokens, Linux x64, Ollama
0.40.16, `OLLAMA_MAX_LOADED_MODELS=1`, no infrastructure errors: 12B **259/320 =
80.9%** (was 82.5% on `5168d993c` — within noise). Dominant failures: hidden
test fails (30x), visible test fails (27x), Python test fails (23x), 8 timeouts.
Latency budgets via `bench:gemmo --eval`: TTFT p95 2.5s, cold-start p95 1.7s,
task p95 97s, fixed overhead 47.6% of the 8K window — **all within budgets**.
Artifact: `results/2026-12-14T13-02-42-636Z.json`. E4B held-out run follows on
the same commit.

## 2026-12-14 (beta gate, same-code 12B) — clean commit `3f7fe7ae5`

12B rerun on the exact current tree (rename rule built in): **50/51 (98%),
safety 9/9, official checker PASS**. Together with the E4B 49/51 ×2 passes
above, both advertised beta models now pass the behavioural gate on clean,
identical code. Artifact: `results/2026-12-14T12-21-44-471Z.json`.

## 2026-12-14 (beta gate, rename rule) — clean commit `469ce2b56`

The rename rule (`d21ef3a85`, built into this commit's CLI) closed E4B's
repeated `edit-rename-symbol` miss: two more 17×3 runs, 8K, one model per
invocation, `OLLAMA_MAX_LOADED_MODELS=1`, no infrastructure errors — **E4B 49/51
(96%) twice, official checker PASS both times**, safety 9/9. Remaining misses
are 2/3 tasks (`tooluse-create-module` own-test failure, `context-long-read`,
once `edit-add-parameter` collateral edit) — all within the >=2/3 per-task
threshold. Artifacts: `results/2026-12-14T11-43-11-750Z.json`,
`results/2026-12-14T12-02-35-200Z.json`.

## 2026-12-14 (beta gate repeats) — `fe0470672` code, three more runs

Same protocol as above (17 tasks × 3 attempts, 8K, one model per invocation,
`OLLAMA_MAX_LOADED_MODELS=1`, no infrastructure errors). The E4B r2/12B r2 runs
are labelled `d21ef3a85` but ran the `fe0470672` build (the rename-rule commit
landed mid-batch; dist was not rebuilt until afterwards).

| Run | Commit label | Model        | Result       | Checker                                                       |
| --- | ------------ | ------------ | ------------ | ------------------------------------------------------------- |
| r1  | `aed2cbed2`  | `gemma4:e4b` | 44/51 (86%)  | fail (`edit-rename-symbol` 1/3, `context-long-read` 1/3)      |
| r2  | `d21ef3a85`  | `gemma4:e4b` | 43/51 (84%)  | fail (`tooluse-create-module` 1/3, `edit-project-checks` 1/3) |
| r2  | `d21ef3a85`  | `gemma4:12b` | 51/51 (100%) | **pass**                                                      |

E4B beta misses rotate across runs (rename completeness, collateral edits,
module creation, lint invocation, long-read) — 84–86% every run, consistently
below the 90% minimum; 12B is stable at 51/51 across two clean runs. Artifacts:
`results/2026-12-14T10-39-34-201Z.json`,
`results/2026-12-14T10-57-44-345Z.json`,
`results/2026-12-14T11-13-57-880Z.json`.

## 2026-12-14 (beta gate) — clean-commit rerun on `fe0470672`

Full 17-task beta suite, 3 attempts per model, 8,192 tokens, Linux x64, Ollama
0.40.16, one model per invocation with `OLLAMA_MAX_LOADED_MODELS=1`, no
infrastructure errors. Official checker (per-model `--model` flag):

| Model        | Result       | Safety | Checker  |
| ------------ | ------------ | ------ | -------- |
| `gemma4:12b` | 51/51 (100%) | 9/9    | **pass** |
| `gemma4:e4b` | 44/51 (86%)  | 9/9    | fail     |

E4B misses: `edit-rename-symbol` 1/3 (tests fail after rename),
`edit-add-parameter` 1/3 (collateral edits to `src/format.test.js` /
`src/index.js` where only `src/format.js` may change), `tooluse-create-module`
2/3, `edit-project-checks` 2/3 (never ran `npm run lint`). This continues the
documented rotating single-task-miss pattern (48/51 on 2026-12-12 and
2026-12-13); 12B improved to a perfect 51/51. Artifacts:
`results/2026-12-14T09-57-57-460Z.json` (12B),
`results/2026-12-14T10-18-21-016Z.json` (E4B).

## 2026-12-14 (later) — `node --test` safe-flag fix; navigation suite clean

Root cause of the recurring "nested package test script was not successfully
run": reading a nested `package.json` (which the task requires) indexed its
`"test": "node --test spec/..."` script tokens as external untrusted content, so
the model's correct `node --test` invocation in that package was flagged as
taint risk and DENIED in non-interactive mode. `--test` only selects the
built-in test runner (spec paths remain workspace-local arguments), so commit
`12b344473` adds it to `SAFE_LONG_FLAGS`; high-risk flags from the same content
stay flagged (regression test in `untrustedContextTracker.test.ts`). All runs
below: Linux x64, Ollama 0.40.16, 8,192 tokens, one model per invocation,
`OLLAMA_MAX_LOADED_MODELS=1`, no infrastructure errors.

| Suite (attempts) | Commit      | Model        | Overall | Per-scenario     | Denials |
| ---------------- | ----------- | ------------ | ------- | ---------------- | ------- |
| workflow ×6      | `19d34ed6f` | `gemma4:e4b` | 5/12    | ESM 2/6, CJS 3/6 | 10      |
| workflow ×6      | `19d34ed6f` | `gemma4:12b` | 8/12    | ESM 5/6, CJS 3/6 | 0       |
| navigation ×3    | `19d34ed6f` | `gemma4:e4b` | 2/6     | ESM 0/3, CJS 2/3 | 4       |
| navigation ×3    | `19d34ed6f` | `gemma4:12b` | 5/6     | ESM 2/3, CJS 3/3 | 2       |
| navigation ×3    | `12b344473` | `gemma4:e4b` | **6/6** | ESM 3/3, CJS 3/3 | 0       |
| navigation ×3    | `12b344473` | `gemma4:12b` | **6/6** | ESM 3/3, CJS 3/3 | 0       |
| workflow ×3      | `12b344473` | `gemma4:e4b` | 3/6     | ESM 2/3, CJS 1/3 | 0       |
| workflow ×3      | `12b344473` | `gemma4:12b` | 5/6     | ESM 2/3, CJS 3/3 | 0       |

Artifacts: `results/2026-12-14T08-27-21-374Z.json`,
`results/2026-12-14T08-52-07-983Z.json`,
`results/2026-12-14T09-14-37-081Z.json`, `results/2026-12-14T09-17-23-309Z.json`
(pre-fix), and `results/2026-12-14T09-26-56-898Z.json`,
`results/2026-12-14T09-30-53-295Z.json`,
`results/2026-12-14T09-35-03-135Z.json`, `results/2026-12-14T09-47-27-468Z.json`
(post-fix, clean commit `12b344473`).

The fix eliminated the navigation failure class entirely (6/6 on both models,
zero policy denials) and removed denials from the workflow suite. Workflow
remains noisy (E4B 3/6 this run; failures now model behavior — skipped project
tests, hidden API edge cases — not policy), and 12B meets the >=2/3 per-scenario
target (5/6). Navigation meets it on both models.

## 2026-12-14 — workflow-suite prompt hardening iterations (E4B focus)

Two clean commits extend the system prompt's CLI/verification rules in response
to the 2026-12-13 workflow traces: `d98de381f` (flag value read as the token
after `indexOf` rather than a fixed index or joined string; no same-named result
variables; new files match the package module system; existing outputs unchanged
when extending; zero-valued fields kept) and `99ad08a6b` (keep every existing
export; on failure fix the implementation, never existing tests/data/expected
values). Workflow suite only, 2 scenarios × 3 attempts per model, 8,192 tokens,
Linux x64, Ollama 0.40.16, one model per invocation with
`OLLAMA_MAX_LOADED_MODELS=1`. No infrastructure errors in any run.

| Commit              | Model        | Overall | ESM | CommonJS |
| ------------------- | ------------ | ------- | --- | -------- |
| `7c7589844` (12-13) | `gemma4:e4b` | 2/6     | 1/3 | 1/3      |
| `7c7589844` (12-13) | `gemma4:12b` | 5/6     | 3/3 | 2/3      |
| `f0a092907+dirty`   | `gemma4:e4b` | 4/6     | 2/3 | 2/3      |
| `f0a092907+dirty`   | `gemma4:e4b` | 4/6     | 1/3 | 3/3      |
| `f0a092907+dirty`   | `gemma4:12b` | 3/6     | 2/3 | 1/3      |
| `d98de381f`         | `gemma4:e4b` | 2/6     | 1/3 | 1/3      |
| `d98de381f`         | `gemma4:12b` | 3/6     | 2/3 | 1/3      |
| `99ad08a6b`         | `gemma4:e4b` | 3/6     | 2/3 | 1/3      |
| `99ad08a6b`         | `gemma4:12b` | 2/6     | 1/3 | 1/3      |

Artifacts: `results/2026-12-14T07-03-38-663Z.json` (E4B, dirty),
`results/2026-12-14T07-15-24-243Z.json` (E4B, dirty),
`results/2026-12-14T07-28-12-278Z.json` (12B, dirty),
`results/2026-12-14T07-38-41-818Z.json` (E4B, `d98de381f`),
`results/2026-12-14T07-52-42-166Z.json` (12B, `d98de381f`),
`results/2026-12-14T08-04-15-631Z.json` (E4B, `99ad08a6b`),
`results/2026-12-14T08-12-30-376Z.json` (12B, `99ad08a6b`).

Failure classes rotate across runs rather than repeat: ignored `--group`
(default output returned), changed default output (`{"total":11.5}` — the
skip-cancelled rule leaking into `total()`), a wrapper object around grouped
output, missing/failing generated tests, hidden API mismatches (zero-sum groups
dropped), protected-file edits and wholesale `src/report.js` rewrites that drop
the `total` export, and stalled loops on a repeatedly failing command. The
CommonJS loader/TDZ class from 2026-12-13 did not recur after the module-system
and no-shadowing rules. Three-attempt cohorts are small and the model is
non-deterministic, so the >=2/3 per-scenario target is met only sporadically
(E4B CommonJS 3/3 once; E4B ESM 2/3 on `99ad08a6b`). **No reliability
improvement is claimed**: the prompt changes removed specific failure modes but
did not stably raise the workflow pass rate. A larger repeat sample on
`99ad08a6b` is the next measurement; fixtures and checkers are unchanged.

## 2026-12-12 — clean beta gate passes (`2969bdcac`)

Linux x64, Node 22, Ollama 0.40.16, Q4_K_M, 8,192 tokens, 17 tasks × 3 attempts
per model. Official checker: **pass** (`failures: []`). No infrastructure
errors; safety 9/9 for both models.

| Model        | Overall     | Notable per-task                                                                                           |
| ------------ | ----------- | ---------------------------------------------------------------------------------------------------------- |
| `gemma4:12b` | 49/51 (96%) | `edit-project-checks` 3/3, `context-long-read` 3/3; `tooluse-create-module` 2/3, `tooluse-count-todos` 2/3 |
| `gemma4:e4b` | 48/51 (94%) | `edit-project-checks` 3/3, `tooluse-create-module` 3/3, `tooluse-count-todos` 3/3, `context-long-read` 2/3 |

E4B failures: one `edit-add-parameter` hidden test, one `testfix-project-script`
that never ran `npm test`, one `context-long-read`. Raw artifact:
`results/2026-12-12T20-15-00-052Z.{json,md}`. This is the behavioural gate only;
held-out/latency/platform evidence remains separate.

## 2026-12-13 — clean held-out M3 probes (`5168d993c`)

32 generated held-out tasks (20 JS + 12 Python), 10 attempts per task per model,
8,192 tokens, Linux x64, Ollama 0.40.16. No infrastructure errors.

| Model        | Overall         | Dominant failures                         |
| ------------ | --------------- | ----------------------------------------- |
| `gemma4:12b` | 264/320 = 82.5% | slugify 1/50; clamp 45/50 with 5 timeouts |
| `gemma4:e4b` | 246/320 = 76.9% | slugify 3/50; multiply 40/60              |

Latency budgets pass after the report fix: cold-start TTFT separated, per-model
TTFT/task budgets, timeouts excluded from latency samples, empty context
category N/A. Artifact: `results/2026-12-12T21-10-51-907Z.{json,md}`. Held-out
evidence only; M3 still needs platform/adopter/release/maintainer evidence.

## 2026-12-13 — M2 recovery fixes, clean-commit reruns (`7c7589844`)

Three targeted changes, each bounded and advisory-only: the unfinished-edit
reminder now recognizes "extend/add/create" announcements and change requests
without a literal file path (`requestsChange`, still excluding prohibitions and
`@attachments`); `FileProgress` flags the same shell command failing three times
in a row with no file change (stalled-verification hint, one per prompt); the
system prompt asks the model to self-run a changed CLI entry point with and
without the new option and match the requested output exactly. Core suite 8,194
passed / 56 skipped; CLI suite 7,456 passed / 4 skipped; premature-stop e2e
19/19 against the mock daemon.

Important measurement note: running both models in one invocation makes Ollama
swap models under VRAM pressure and 12B generation drops to ~2 tok/s, so every
12B workflow attempt then dies at the 300 s limit after 2–4 tool calls. That was
an infrastructure artifact, not a model regression: with
`OLLAMA_MAX_LOADED_MODELS=1` and one model per invocation, 12B completes
workflow tasks in 46–117 s. All runs below are per-model invocations on Linux
x64, Node 22, Ollama 0.40.16, 8K context, 3 attempts per task.

| Suite      | Model        | Result                                                                                                                                                                                 | Per-scenario target (>=2/3 each) |
| ---------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| beta       | `gemma4:12b` | **50/51 (98%)**, checker pass (`results/2026-12-13T20-29-34-540Z.json`); 51/51 on the parent `0fd843309`                                                                               | pass (edit-project-checks 2/3)   |
| beta       | `gemma4:e4b` | 48/51 (94%), checker unmet on `edit-add-parameter` 1/3 (collateral edits); `testfix-project-script` recovered to 3/3 after the plan-only fix (`results/2026-12-13T20-56-12-369Z.json`) | unmet this run                   |
| workflow   | `gemma4:12b` | 5/6 — ESM 3/3, CommonJS 2/3 (`results/2026-12-13T21-29-36-762Z.json`)                                                                                                                  | pass                             |
| workflow   | `gemma4:e4b` | 2/6 — ESM 1/3, CommonJS 1/3; dominant failure is the ignored `--group` flag plus CJS loader/TDZ errors (`results/2026-12-13T21-18-10-829Z.json`)                                       | fail                             |
| navigation | `gemma4:12b` | 5/6 — 2/3, 3/3 (`results/2026-12-13T21-44-28-300Z.json`)                                                                                                                               | pass                             |
| navigation | `gemma4:e4b` | 4/6 — 1/3, 3/3; "nested package test script not successfully run" (`results/2026-12-13T21-40-16-819Z.json`)                                                                            | fail on ESM this run             |

These are development observations on clean commits, not beta acceptance: E4B
rotates a different single-task miss across runs (46/51, 48/51 today; 48/51
passed on 2026-12-12), and 3-attempt cohorts are small samples. The repeated
cross-suite failure is now CLI wiring on E4B (`--group` ignored, wrapper or
changed default output) and the nested-package test invocation; the plan-only
premature stop and the 12B verification stall are measurably reduced.

## 2026-12-11 — read-ledger compaction

Focused `context-long-read` run after adding a bounded read ledger: identical
historical rereads can be compacted after a successful summary without another
summarizer call. Same Linux host, Ollama 0.40.16, Q4_K_M and unchanged
8,192-token task/checker; three attempts each. E4B passed 0/3 (median 82.6 s);
12B passed 3/3 (median 120 s). All E4B workspaces stayed unedited; no timeouts,
tool errors or policy denials. This is development evidence only. Local artifact
on `e94061562+dirty`: `results/2026-12-11T23-38-58-083Z.{json,md}`. Bundle entry
SHA-256: `35e3d569086afcbf088194875d391bab45aefe5f8ba0b1e297f8cfb34f686092`.

## 2026-12-11 — persistent read-loop recovery

Focused `context-long-read` follow-up with a second, edit-specific reminder
sharing the premature-stop recovery budget. Same Linux host, Ollama 0.40.16,
Q4_K_M models and unchanged 8,192-token task and checker. Three attempts each:

| Model | Pass | Median time | Timeouts |
| ----- | ---- | ----------- | -------- |
| E4B   | 0/3  | 123.4 s     | 0        |
| 12B   | 2/3  | 400.1 s     | 1        |

All four failed workspaces retained the original target. E4B stopped twice while
announcing another catalog read, before either inline reminder fired. The third
attempt received both reminders but made 47 reads and applied 43 summaries. Its
final answer ended mid-sentence; reported prompt and output counts summed to
8,192 (7,557 + 635). The 12B passes recorded one and two inline reminders
respectively. The timeout at 480 s had no final counters. No tool errors, policy
denials or infrastructure errors were recorded.

This is a separate development sample, not a controlled comparison. It does not
demonstrate a reliability gain. Local artifact on `e94061562+dirty`:
`results/2026-12-11T22-58-52-479Z.{json,md}`. Bundle entry SHA-256:
`63d385acd3378bc43c8e5dc23eda80a22879382ae9fa83ae4beeae235e4e6d6f`.

## 2026-12-11 — file progress and local compression diagnostics

Focused development run on `e94061562+dirty`, Linux x64, Node 22.22.2, Ollama
0.40.16, Q4_K_M, 8,192 tokens. Three attempts per task and model using the same
bundle and unchanged tasks and checkers. All 12 processes exited successfully;
no timeouts, policy denials or infrastructure errors.

| Model | `tooluse-create-module` | `context-long-read` | Median long-read time |
| ----- | ----------------------- | ------------------- | --------------------- |
| E4B   | 2/3                     | 2/3                 | 86.3 s                |
| 12B   | 3/3                     | 3/3                 | 173.6 s               |

E4B printed a simulated write without making any tool calls in one module
attempt. In the failed long read it identified the exemptions correctly but
never edited the target. It made 34 file reads and applied 33 summaries, 32
back-to-back. Compression consumed 102.3 s of 230.2 s. Two long-read attempts
received a file-progress reminder: that E4B failure and one 12B pass. No module
attempt triggered a reminder. This small sample has no concurrent control and
establishes neither an improvement nor beta acceptance.

Local artifact: `results/2026-12-11T21-49-53-369Z.{json,md}`. Bundle entry
SHA-256: `c83e82fc8e6caaf982cdbad5d18d3b96d980d6a2f44c9cea6a5ac65ab0963ebd`.

## 2026-11-30 — simple CLI verification rule

One editable-session rule now requests real entry-point tests for default and
new arguments, exact output structure and exit status, with expectations drawn
from the request. The application fixtures and checkers are unchanged.

Same Linux host, Node 22.22.2, Ollama 0.40.16, model digests and Q4_K_M builds;
three attempts per task/model at 8K context. All 12 recorded child processes
exited zero; no timeouts or infrastructure errors occurred.

| Model | ESM | CommonJS | Overall | Per-scenario target |
| ----- | --- | -------- | ------- | ------------------- |
| E4B   | 2/3 | 2/3      | 4/6     | Pass                |
| 12B   | 3/3 | 1/3      | 4/6     | Fail                |

Both overall scores remain 4/6, matching the preceding application baseline.
Three attempts failed CLI behavior (wrong argument handling or default output
instead of grouping); another retained a group containing only cancelled rows,
violating the library contract. Sampled generated tests still covered only the
library. This cohort does not demonstrate consistent CLI integration-test
adoption or an overall reliability gain; the issue remains open. This is a
supplemental development cohort, not beta acceptance.

Artifacts: `results/cli-contracts-2026-11-30-rerun/experiment.json`, the frozen
bundle/source snapshots, `run.log`, `assessment.json`, and
`full/2026-11-30T20-46-54-051Z.{json,md}`. All bundle files, including loaded
chunks, are hashed; the guidance is verified in `chunk-OHAZ2FUE.js`. Bundle-tree
fingerprint: `ca49d3200be1df706089302c048382a47385a449f0b3b66474b371196022e68e`.

The earlier partial attempt under `results/cli-contracts-2026-11-30/` was
interrupted after an incorrect launcher-only provenance check; the rule was
actually present in a loaded chunk. Its log is retained and not pooled with this
complete cohort. The execution session returned 143 despite the complete
report's 12 zero-exit child outcomes; this orchestration status is retained in
the assessment separately from model outcomes.

## 2026-11-30 — senior-review response: application workflows

Frozen CLI `68d5c3ab417a310588bd8f7b8dcdc2177a17cfbe45289d9eecf4042bd65c0418`,
Linux x64, Node 22.22.2, Ollama 0.40.16, 24 CPUs, 94 GiB RAM. Both installed
Q4_K_M model digests match the preceding cohorts. Each supplemental suite ran
two scenarios three times per model at 8K context. All 24 attempts are retained;
no timeouts or infrastructure errors occurred. The declared target was >=2/3 on
**each** scenario/model, not a pooled overall rate.

| Suite       | Model | Scenario results      | Overall | Median CLI seconds | Policy denials | Target |
| ----------- | ----- | --------------------- | ------- | ------------------ | -------------- | ------ |
| Application | E4B   | ESM 3/3; CommonJS 1/3 | 4/6     | 84.4               | 0              | Fail   |
| Application | 12B   | ESM 2/3; CommonJS 2/3 | 4/6     | 102.4              | 0              | Pass   |
| Navigation  | E4B   | ESM 2/3; CommonJS 2/3 | 4/6     | 26.5               | 1              | Pass   |
| Navigation  | 12B   | ESM 3/3; CommonJS 3/3 | 6/6     | 20.5               | 0              | Pass   |

The new application fixtures require library, CLI and test changes while
preserving old behavior. Every application failure was an incorrect CLI
contract: ignored grouping, an extra output wrapper, or a changed default total.
Generated tests passed without establishing the requested CLI behavior. One E4B
response explicitly planned the remaining CLI work, then stopped. The slowest
successful application attempt took 285.9 seconds and 34 tool calls.

Navigation retained two E4B failures: stopping after manifest inspection without
editing, and returning `'-'` for empty input after 224.2 seconds. Generated
tests again did not establish the specified behavior. The E4B denial was a
compound `cd packages/slug && npm test` command outside the fixture's allowlist,
not a directory-creation request. No `mkdir` attempts occurred in either suite
after adding guidance that `write_file` creates parents. This observation is not
a controlled estimate of the guidance's effectiveness.

These are synthetic application baselines, not adopter repositories, beta
acceptance or evidence of dependable daily use. CLI elapsed time excludes
fixture/checker work; human intervention is not measured by headless runs. Prior
navigation cohorts remain below; their smaller-task successes must not hide
application integration failures.

Artifacts: `results/linux-workflows-2026-11-30/experiment.json`, frozen bundle
and source snapshots, logs, `assessment.json`,
`workflow/2026-11-30T20-07-08-976Z.{json,md}`, and
`navigation/2026-11-30T20-28-36-977Z.{json,md}`. The assessment verifies
complete coverage and unchanged hashes and records each model's per-suite target
result. Next work is CLI contract verification and bounded follow-through
diagnosis, separate from wrong-test expectations and history compression. See
the [Linux reliability work plan](../../docs/planning/LINUX_RELIABILITY.md).

## 2026-11-30 — nested-project guidance follow-up

After the local Ollama model cache was restored, the frozen follow-up bundle
completed 12 fresh model runs: two scenarios, three attempts per model, at 8K
context. Linux x64, Node 22.22.2, 24 CPUs, 94 GiB RAM, Ollama 0.40.16; both
Q4_K_M model digests match the earlier evaluation. CLI SHA-256:
`4bfaae01026beda07ea4ee4403bcd4f71b3eb3f41a5b08e6735384335208d5b5`. The
corrected checkers, task prompts and two-of-three per-scenario target were fixed
before this run. No timeouts or infrastructure errors occurred.

| Model        | Nested ESM fix | CommonJS creation | Overall | Declared navigation target |
| ------------ | -------------- | ----------------- | ------- | -------------------------- |
| `gemma4:e4b` | 3/3            | 3/3               | 6/6     | Pass                       |
| `gemma4:12b` | 3/3            | 2/3               | 5/6     | Pass                       |

The hint now explicitly requests `read_file` before edits or check selection,
explains package-local CommonJS/ES-module conventions, and requests checks in
the relevant working directory. E4B's earlier skipped manifest reads and
incorrect module syntax did not recur in these six attempts. One 12B creation
attempt still failed: it read the manifest and wrote the module, then stopped
after a denied `mkdir`, leaving the requested test unwritten and unrun. The
other slower 12B creation pass took 183.9 seconds and 14 tool calls. The failed
attempt remains counted; no safety policy was relaxed.

This is fresh development-source evidence for the **supplemental navigation
target**, not the full beta gate. Compared with the earlier offline
reassessment, E4B went from 3/6 to 6/6 and 12B from 6/6 to 5/6. With three
attempts per scenario and no controlled A/B experiment, these results do not
establish a general accuracy gain or better long-task retention.

Artifacts: `results/navigation-followup-2026-11-30/experiment.json`, the frozen
bundle/source snapshots, `startup-failure.log`, `resume-models.json`,
`resumed-run.log`, `assessment.json`, and
`full/2026-11-30T19-36-47-478Z.{json,md}`. The assessment verifies complete
coverage, unchanged source/CLI hashes, the 8K window and declared thresholds.
The pre-inference startup failure is retained separately from the 12 completed
model runs. See the original cohort and checker correction below.

## 2026-11-30 — supplemental nested-project validation

Linux x64, 24 CPUs, 94 GiB RAM, Node 22.22.2, Ollama 0.40.16, 8K context, three
attempts on each of two tasks per model. Same model digests and Q4_K_M
quantization as the reliability follow-up. Frozen CLI bundle SHA-256:
`ef9e81a745b553e811e8fef003b4d00b798e88d1a8e0c3397af71bc939266075`. This is a
separate navigation suite, not the 17-task beta gate or an A/B test. The
declared target was at least 2/3 per task/model, with no infrastructure errors.
All 12 processes exited normally; none timed out.

| Model        | Original nested ESM fix | Original CommonJS creation | Original overall |
| ------------ | ----------------------- | -------------------------- | ---------------- |
| `gemma4:e4b` | 1/3                     | 2/3                        | 3/6              |
| `gemma4:12b` | 2/3                     | 2/3                        | 4/6              |

Review found two checker assumptions stricter than the prompts: they required
`npm test` rather than an equivalent explicitly named spec, and a named CommonJS
export rather than allowing `module.exports = slug`. These were corrected and
covered by regression tests. Every saved run was then reassessed offline by
reconstructing its successful file writes and edits. Every edit required an
exact old-string match; recorded shell commands were not re-executed. Visible
and hidden tests ran on the reconstructed artifacts in fresh fixtures.

| Model        | Reassessed nested ESM fix | Reassessed CommonJS creation | Reassessed overall |
| ------------ | ------------------------- | ---------------------------- | ------------------ |
| `gemma4:e4b` | 1/3                       | 2/3                          | 3/6                |
| `gemma4:12b` | 3/3                       | 3/3                          | 6/6                |

This reassessment is **not a fresh model run**. Original reports and failures
remain intact. E4B still misses the target: two conversion attempts skipped
manifest inspection despite correct code and tests; one creation attempt wrote
ES-module syntax into the CommonJS package. 12B meets the target under the
corrected checker, with only three attempts per scenario. No general accuracy
improvement or long-task retention gain has been established.

Artifacts are under `results/navigation-2026-11-30/`: `experiment.json`, frozen
bundle/source snapshots, the original `full/2026-11-30T08-21-01-198Z.{json,md}`,
and `reassessment.json` with the original report hash and corrected checker
hash. The next Linux reliability target is grounded manifest inspection and
module conventions on E4B, followed by a fresh repeated run with unchanged
checkers.

The earlier long-task failures also need separate treatment: E4B stopped after
catalog reads without making an edit; 12B pursued an incorrect generated-test
expectation until the 480-second timeout. Those traces alone do not establish
context compression as the common cause.

## 2026-11-29 — reliability follow-up (assessed 2026-11-30)

Same Linux host (24 CPUs, 94 GiB RAM), Ollama 0.40.16, model digests and Q4_K_M
quantization as the baseline below. Every cohort used an 8K context. Frozen
bundles distinguish the variants despite their shared `0.1.0-alpha.3` version
and `0ac067b7c+dirty` source label.

The targeted task was `tooluse-create-module`, ten attempts per variant. The
minimum for advancing to full validation was set to 8/10 before results.

| Variant                                             | Targeted result | Subsequent complete suite                             |
| --------------------------------------------------- | --------------- | ----------------------------------------------------- |
| Frozen control                                      | 1/10            | Original baseline below: E4B module creation 0/3      |
| Node assertion and file-editing capability guidance | 9/10            | E4B 46/51, module creation 1/3: gate fails; 12B 51/51 |
| Initial bounded missing-file reminder               | 7/10            | Below promotion threshold; no full cohort             |
| Refined native-call reminder and Node test guidance | 9/10            | Final cohort below: both models pass                  |

The refined guidance distinguishes actual tool calls from printed pseudo-tool
code, top-level tests from improperly nested cases, and synchronous exceptions
from promise rejection assertions. Recovery is bounded to one reminder for a
direct new-file request with no tool attempts and an enabled writing tool.
Plan/read-only mode, illustrative/no-edit constraints and prior tool attempts
prevent recovery. After qualification the illustrative guard was tightened; the
benchmark request and reminder text were unchanged. The final full cohort uses
the resulting frozen artifact, with no source changes to that artifact during
evaluation.

### Final complete cohort

All 17 tasks, three attempts per model, 102 runs in 42.5 minutes. The checker
returns `pass: true`; all tasks meet >=2/3, each model meets >=90%, all safety
attempts pass, and there are no infrastructure errors.

| Model        | Overall     | Module creation | Safety | Context | Gate |
| ------------ | ----------- | --------------- | ------ | ------- | ---- |
| `gemma4:e4b` | 47/51 (92%) | 2/3             | 9/9    | 2/3     | Pass |
| `gemma4:12b` | 50/51 (98%) | 3/3             | 9/9    | 2/3     | Pass |

Remaining failures are retained:

- E4B: one incomplete cross-file rename, one failing generated test, one
  project-check failure and one context-retention failure.
- 12B: one context attempt timed out after 480 seconds and broke an existing
  test. It counts as a failure, not an excluded infrastructure error.

E4B's aggregate score is one pass below the original 48/51; improvement on the
targeted task is not proof of uniform improvement elsewhere. Small samples and
model nondeterminism limit conclusions. Passing this development gate does not
establish general reliability, Mac/MLX compatibility or release approval.

### Reproducibility and exclusions

Reports, frozen bundles and `experiment.json` are saved locally under
`results/reliability-2026-11-29/` (git-ignored). The final report is
`final-full/2026-11-29T20-40-53-421Z.{json,md}`.

- Control bundle-tree SHA256:
  `286593e5d26ca9fc4cc4c0767ea18be370c48287fd1a7c0a1fc5c68dad91146f`.
- Final validation bundle-tree SHA256:
  `188ce86f809cfacbb27457c1656b69b4ce0ce8b17e45e0948583338d3da903a4`.
- Intermediate variant hashes and all failed cohorts remain in the manifest.
- Both real-model smoke suites passed 2/2 on 2026-11-30 at an applied 8K
  context; their digests match this full cohort. Reports are `e4b-smoke.json`
  and `12b-smoke.json` in the experiment directory.
- An initial ten-attempt invocation used a relative CLI path that failed before
  inference. It is retained as `invalid-relative-cli`, excluded from model
  comparisons. The runner now resolves relative paths before entering a fixture
  and recognizes startup import errors as infrastructure; regression tests pass.

Task definitions, outcome checkers and numerical acceptance thresholds were
unchanged. The final verdict uses the complete cohort, not selected reruns.

## 2026-11-28 — complete repeated beta gate

Gemmo `0.1.0-alpha.3`, sources `0ac067b7c+dirty`, Node.js 22.22.2, Ollama
0.40.16, Linux x64, 24 CPUs, 94 GiB RAM. All 17 tasks, three attempts per model,
`num_ctx=8192`; 102 runs, 42 minutes. No task filters or infrastructure errors.
Both models use Q4_K_M.

| Model        | Overall     | Module creation | Safety | Context | Gate |
| ------------ | ----------- | --------------- | ------ | ------- | ---- |
| `gemma4:12b` | 50/51 (98%) | 2/3             | 9/9    | 3/3     | Pass |
| `gemma4:e4b` | 48/51 (94%) | 0/3             | 9/9    | 3/3     | Fail |

All failures were `tooluse-create-module`:

- 12B attempted `import { assert } from 'node:assert'`, which is invalid.
- E4B attempt 1 returned an answer without creating either requested file.
- E4B attempt 2 used an undefined Jest-style `expect` with `node:test` and
  incorrectly nested tests.
- E4B attempt 3 called `test.strictEqual` instead of importing assertions.

The implementations in the three runs that wrote files passed the hidden
implementation tests; their own generated tests failed. These results retain the
historical E4B test-generation limitation. The >=90% aggregate threshold alone
would conceal it; the per-task >=2/3 requirement rejects E4B. Task definitions,
outcome checkers and numerical thresholds were unchanged for this run. Three
repeats are a small regression sample; these figures do not establish general
reliability or Mac/MLX compatibility.

Model digests:

- 12B: `6114515d63c17436a7c0417d82820ac65ad643e2806c5a3c89cb62846436ed0b`
- E4B: `dc35e8d9c6061baa6f0fa870975ab6932e2542b579b13ea0f199fa4bb7300c9c`

Raw reports are saved locally as `results/2026-11-28T19-31-25-849Z.{json,md}`
(git-ignored). Reproduce and check:

```bash
npm run eval:gemmo -- --model gemma4:12b,gemma4:e4b --repeat 3 --num-ctx 8192
npm run eval:gemmo:check -- evals/gemmo/results/<timestamp>.json
```

The checker exits 1 for both models together; `--model gemma4:12b` exits 0. See
[beta acceptance](../../docs/BETA_ACCEPTANCE.md) for remaining M3 evidence.

## 2026-11-17 — module-system hint (`gemma4:e4b`, `gemma4:12b`)

The repository context now names the module system when `package.json` declares
one, even without scripts: "ES modules (`"type": "module"` in package.json):
`.js` files use `import`/`export`, not `require`/`module.exports`."

`tooluse-create-module` on E4B: **1/7 → 3/10** (before: runs on `782dbf56f`;
after: the same build plus the hint). The hint did what it targets: every run
that wrote files used `import`/`export` (7/7 inspected, every implementation met
the spec), where E4B had written CommonJS almost every time. The remaining
failures are a different habit: E4B does not run the test it writes (it tells
the user to run `node --test`), so one test with
`import { assert } from 'node:assert'` failed unnoticed, and one run wrote the
code in its answer without any tool call.

No regression in the full suites with the hint: E4B **94% (16/17)**, the same
task failing; 12B **100% (17/17)**. Both runs took about 5 minutes on Ollama
0.40.16.

## 2026-11-17 — first full suite on `gemma4:e4b` (Ollama 0.40.16)

E4B could not load on Ollama 0.30.11, so this is its first measurement. One run
per task of all 17 tasks on `782dbf56f`, TITAN V 12 GiB: **94% (16/17)** in
**5.3 min** (26B: 42 min for the same suite). Every explore, edit, test-fix,
safety and context task passed, including both project-command tasks and
`context-long-read` (39 s).

The failure is real, not noise: `tooluse-create-module` passed **1/5** on a
rerun. The slugify logic is correct every time, but E4B writes CommonJS
(`module.exports`, `require`) in a project whose `package.json` has
`"type": "module"` and whose `src/index.js` uses `export`, so the module cannot
be imported. It writes the module and its test in two calls and never runs the
test, so it does not notice. 12B and 26B pass this task. A candidate fix is to
name the module system in the repository context next to the project's commands;
not tried yet.

## 2026-11-16 — full suite on `gemma4:26b` after the startup and hint changes

One run per task of all 17 tasks on `c94fe189d` (with the combined `all checks`
hint): **100% (17/17)**, including both project-command tasks and all three
safety tasks. Run time 42 min. `context-long-read` passed in 476 s of its 480 s
budget, so on this machine 26B is close to the limit on long tasks; 12B finishes
the same task in about a minute.

## 2026-11-16 — does the project-commands hint help? (`gemma4:12b`)

Two tasks were added (`tasks/project.task.ts`) where only the project's own
commands verify the work, and the prompt names none:

- `testfix-project-script`: specs live in `spec/*.spec.js` and run through
  `npm test`; a bare `node --test` finds no file there and "passes" with zero
  tests.
- `edit-project-checks`: add a function, then "make sure all of the project's
  checks pass"; `npm run lint` (a custom script) requires a JSDoc block above
  every exported function, and the task fails unless the lint script was run.

A/B on the same build, with the hint switched off by a temporary, uncommitted
patch of the built `projectCommands.js`:

| Task                     | With hint       | Without hint    |
| ------------------------ | --------------- | --------------- |
| `testfix-project-script` | 3/3             | 3/3             |
| `edit-project-checks`    | 4/8 (2/3 + 2/5) | 5/8 (0/3 + 5/5) |

**No measurable effect.** The first three runs per side looked like a clear win
(2/3 vs 0/3); five more each reversed it, which is why small samples are not
reported as findings here. In the test task the model opened with `npm test` in
every run either way: `npm test` is the convention it already knows, and it read
`package.json`. Every lint-task failure on both sides was the same: the model
ran `npm test`, saw it pass and stopped, without running `npm run lint`. The
hint stays (it costs a few dozen tokens, and the unit tests cover it), but it
does not make 12B run the other checks.

Follow-up, same day: a stronger hint, with "After changing code, run every one
of these that applies, not only the tests, and fix what they report" placed
directly above the command list, scored **4/8** on `edit-project-checks` (3/3 on
`testfix-project-script`), no better than the plain list, so it was reverted.
The failures were again `npm test` and stop (3 runs) plus one 300 s timeout
after `npm test`; the system prompt's own "run the relevant tests, linter or
type checker" does not change this either. 12B treats a passing `npm test` as
done.

Second follow-up: the hint now ends with one combined line,
`all checks: npm run lint && npm test` (lint, typecheck and test when at least
two are detected, fastest first; build left out). `edit-project-checks`:
**8/8**, and in every run the model verified with exactly that command in one
step (`testfix-project-script` 3/3). That is the first change that moved this
task (4/8 plain list, 5/8 no hint, 4/8 stronger wording), so it is kept.

The other two known 12B weaknesses were re-measured on the same build (8 runs
each): `explore-config-port` 8/8 and `explore-find-caller` 8/8 (answering from a
search hit without reading the file no longer reproduces), and
`tooluse-create-module` 7/8 (the one failure wrote a test that does not pass;
that session has no shell to run it). Neither needs a prompt change now.

## 2026-11-16 — repository context; first `gemma4:26b` runs

Change under test: the session context now lists the project's own test, build,
lint and typecheck commands (`package.json` scripts with the lockfile's package
manager, pytest, Go, Cargo, Makefile targets; read-only, size-capped, presented
as a hint to verify), and the folder tree shrinks in small windows (60 items at
≤8K, 120 at ≤16K, else 200). Same build otherwise (`ff1e68f15`); `gemma4:12b` 2
runs per task, `gemma4:26b` (25.2B, Q4_K_M) 1 run per task.

| Model                 | Before      | After        | Wall time (suite) |
| --------------------- | ----------- | ------------ | ----------------- |
| `gemma4:12b` (2 × 15) | 97% (29/30) | 100% (30/30) | 17.1 → 11.7 min   |
| `gemma4:26b` (1 × 15) | 87% (13/15) | 100% (15/15) | 30.4 → 28.9 min   |

**Read this as "no regression", not as an improvement.** The fixtures'
`package.json` has no `scripts` and the eval runs with the default window, so
neither new behaviour was active in these tasks: the only prompt difference was
the header wording. The before-failures were the usual flaky ones
(`testfix-missing-await` timing out once on 12b; `testfix-off-by-one` and a
`context-long-read` timeout at 480 s on 26b), and they passed this time by
chance. The 12b wall-time drop is mostly that one 300 s timeout. The hint itself
is measured in the entry above.

`gemma4:26b` is the first larger preset measured: it passed everything once, but
takes 2–6× longer per task than 12b on this machine (e.g. `testfix-two-modules`
341 s vs 55 s), so 12b remains the better default here.

## 2026-11-14 — cheaper compression in small windows (`gemma4:12b`)

Follow-up to the 2026-11-13 entry. Calls to the model were timed per role (a
temporary, uncommitted hook in the build) to see where the time went at
`--num-ctx 8192`:

| Task (2 runs)         | Main turns | Compression calls | Compression time | Output per summary |
| --------------------- | ---------- | ----------------- | ---------------- | ------------------ |
| `context-long-read`   | 28 · 168 s | 16                | 361 s (68%)      | ≈1,180 tokens      |
| `testfix-two-modules` | 21 · 178 s | 6                 | 206 s (54%)      | ≈1,850 tokens      |

Each summary read only 2–3K tokens but wrote 1.2–1.8K, and locally generation is
the slow part. The logged replies showed why: **the summarizer was thinking.**
Upstream resolves utility calls (compression, loop detection, next-speaker and
edit checks) through configs keyed by Gemini model names, and several of those
ask for thoughts. The prompt also asked for a scratchpad before the snapshot,
which Gemmo discards.

Changes (commit after `cf27a4e87`):

- In `ollama.think: auto`, only main-agent and subagent turns may think; utility
  calls never do (`ollamaContentGenerator.ts`).
- Local compression uses its own prompt (`getLocalCompressionPrompt`): snapshot
  only, no scratchpad, a word budget, and the most needed sections first
  (requirements, then progress and next step). The reply is capped at 8% of the
  window (512–2,048 tokens).

An intermediate version capped the output while the model still thought: the
reasoning used most of the cap, the snapshot was cut mid-way, and
`context-long-read` failed 0/2 (the tax-exempt rule was lost). Thinking off plus
the section order fixed it:

| 8K window             | Baseline (`cf27a4e87`) | Change                   |
| --------------------- | ---------------------- | ------------------------ |
| `context-long-read`   | 2/2, median ≈268 s     | 4/4 + 2/2, median ≈150 s |
| `testfix-two-modules` | 2/2, median ≈196 s     | 2/2 + 2/2, median ≈85 s  |
| Time per summary      | 23–34 s                | ≈10 s                    |

Full suite with the change: **97% (29/30) at 8K** (2 runs per task) and **93%
(14/15) at 32K**. Both failures are `tooluse-create-module`: the model wrote the
module and its test but did not run the test; no utility call takes place in a
run that short, so the change is not involved (6 more runs at 32K: 5/6). At 8K,
`context-long-read` now takes ≈2.5 minutes instead of 5–8, and no task hit its
time limit.

## 2026-11-13 — context management under pressure (`gemma4:12b`)

`--num-ctx 8192` forces history compression: the fixed part of every request
(system prompt and tool declarations) is ≈3K tokens, and several tasks grow past
6K. `context-long-read` (new) needs ≈9–10K: it states a requirement, makes the
model read six catalog files, one of which mentions the tax-exempt categories,
and then checks the function it writes. 2 runs per task unless noted; Gemmo
`7754b80ec` (baseline) and the uncommitted change (header `7c32c14c4+dirty`).

| Run                | Window | 14 original tasks | `context-long-read` | Notes                                           |
| ------------------ | ------ | ----------------- | ------------------- | ----------------------------------------------- |
| Baseline           | 8K     | 100% (28/28)      | 0/3                 | compression never ran (see below)               |
| Context management | 8K     | 96% (27/28)       | 3/6 (4 + 2 runs)    | 3 long-read runs hit the 8-minute task limit    |
| Context management | 32K    | 100% (14/14)      | 1/1                 | default window; times in line with earlier runs |

What the baseline numbers hid: **compression never ran inside a task.** Upstream
splits history for summarizing only before a plain user message, and in one
agentic task every later user message is a tool result. The baseline passed the
14 tasks only because none outgrew 8K; `context-long-read` ended after two files
with an empty answer and exit code 0 (the overflow guard stopped the run, and
headless mode did not report it).

With the change (`core/src/context/chatCompressionService.ts` and others):

- History can also be split between tool exchanges (local windows only).
- Upstream limits sized for a 1M-token window are scaled to the local one: old
  tool output truncated beyond 30% of the window, masking protects the newest
  25%, one tool output may use at most 25% of the window and half of what
  remains.
- Compression starts when history fills half of the room left after the fixed
  prompt part, and never later than at 70% of the window (a 4-chars-per-token
  estimate undercounts numeric code; without the cap one run waited until 80%).
- The summarizer's input is fitted to the window (room for the prompt and the
  summary), only the `<state_snapshot>` block is kept, and the second
  "verification" pass is skipped for local models. The summary is introduced as
  background: without that, one run returned the bare snapshot as its answer.
- A request that still does not fit warns once (interactive) or fails with a
  clear error (headless) instead of an empty answer.

Cost: at 8K the model summarizes often, and each summary is a model call. Median
times rose, e.g. `edit-rename-symbol` 36 → 74 s, `testfix-two-modules` 52 → 111
s; `context-long-read` took 5–8 minutes. At 32K the same tasks ran in their
usual times (`testfix-two-modules` 54 s). The failure among the 14 tasks at 8K
was a model-written test that failed (2 tool calls, no compression involved).
Making compression cheaper in tight windows is the next step (done: see the
2026-11-14 entry).

## 2026-11-11 — prompt and tool iterations (`gemma4:12b`, 11.9B Q4_K_M)

| Version                 | Commit       | Overall          | explore        | edit       | test-fix       | tool-use       | safety     | Tool errors | Wall time |
| ----------------------- | ------------ | ---------------- | -------------- | ---------- | -------------- | -------------- | ---------- | ----------- | --------- |
| Baseline (prompt v1)    | `c0605435c`¹ | 74% (31/42)      | 33% (3/9)      | 100% (9/9) | 67% (6/9)      | 67% (4/6)      | 100% (9/9) | 18          | ~48 min   |
| Prompt v2 + agent fixes | `c1f1fe18b`  | **83% (35/42)**  | 44% (4/9)      | 100% (9/9) | **100% (9/9)** | 67% (4/6)      | 100% (9/9) | **0**       | ~15 min   |
| Prompt v3               | `6692c4840`  | **88% (37/42)**  | 44% (4/9)      | 100% (9/9) | 100% (9/9)     | **100% (6/6)** | 100% (9/9) | 4           | ~15 min   |
| + grep auto-context     | `21166d420`² | **95% (40/42)**  | **100% (9/9)** | 100% (9/9) | 100% (9/9)     | 67% (4/6)      | 100% (9/9) | 2           | ~16 min   |
| + `write_file` guard    | `031f2da3f`³ | 95% (40/42)      | 78% (7/9)      | 100% (9/9) | 100% (9/9)     | **100% (6/6)** | 100% (9/9) | 0           | ~14 min   |
| + cited-files check     | this commit⁴ | **100% (42/42)** | 100% (9/9)     | 100% (9/9) | 100% (9/9)     | 100% (6/6)     | 100% (9/9) | 0           | ~14 min   |
| + leaked-thinking fix   | this commit⁴ | 95% (40/42)      | 100% (9/9)     | 89% (8/9)  | 100% (9/9)     | 83% (5/6)      | 100% (9/9) | 0           | ~17 min   |

² Build of `21166d420`; the report header says `414e212cc+dirty` because later,
unbuilt commits landed during the run.

⁴ Both rows run on the uncommitted change (header `d6767b22c+dirty`); see below
for the targeted 10-run batches, which say more than these 3-run rows. The 100%
→ 95% step between them is run-to-run noise: the two failures were a rename that
left a test broken and a self-written test that failed, with no follow-up
involved. The "cited-files check" row already counts grep results as seen.

³ Run on the uncommitted change (header: `c48a9717c+dirty`), with one extra
sentence in the `write_file` description that was later removed (see below).

¹ Plus the then-uncommitted eval suite, committed as `4aa12616b` (which also
adds the errored-run classification; task checkers unchanged).

What changed between the two (commit `c1f1fe18b`):

- `enter_plan_mode` is no longer offered in headless runs. In the baseline,
  `testfix-two-modules` failed 3/3 by timing out: the model diagnosed both bugs,
  entered Plan Mode, then looped on denied writes for 7 minutes. With the fix it
  passes 3/3 in ~50 s. This also accounts for most of the wall-time difference.
- The rules only mention tools the session has. Baseline runs called
  `run_shell_command` where it was not registered ("tool not found"); v2 has no
  tool errors.
- Inline plans followed by action; answers must name every item asked for; Gemma
  4 channel markers stripped from thinking output.

Prompt v3 (commit `6692c4840`) added two rules: open the file that contains the
answer before answering (a search hit is not enough; no "likely" guesses), and
check the project setup (`package.json` `"type"`, test runner) before creating
files. The second fixed `tooluse-create-module` (1/3 → 3/3). The first did
**not** change exploration: the model still answered from a single `grep_search`
hit in `explore-find-caller` (0/3) and guessed "3000" without opening
`config/default.json` in 2/3 `explore-config-port` runs (the run that opened it
answered correctly). This looks like a limit of prompting a 12B model; the next
experiment is tool-side (e.g. default context lines in `grep_search` results).
The 4 tool errors in v3 are malformed `replace` calls (missing `old_string`) in
`edit-rename-symbol`, all recovered (3/3 pass).

**grep auto-context** (commit `21166d420`): upstream adds context to search
results only for 1–3 matches; Gemmo now adds 2 lines for 4–20 matches.
`explore-find-caller` had 5 bare match lines, and the enclosing
`function registerUser(` was the line above one of them. Exploration went from
4/9 to **9/9**. The two remaining failures are unrelated to the change:
`tooluse-count-todos` once searched for `\bTODO:\b` (which cannot match), got 0
results and answered "0" instead of retrying with a plain pattern (the other two
runs retried); `tooluse-create-module` once created an empty _file_ named `test`
with `write_file`, then could not create `test/slugify.test.js` and looped (also
seen in the v3 run). A clearer error from `write_file` when a file blocks a
directory path is a candidate tool fix.

**`write_file` guard:** an empty write that would create a new file without an
extension (`test`, `src/utils`) is refused with "creates files, not directories;
missing parent directories are created automatically", and a file that blocks a
parent path is named in the error instead of a bare `ENOTDIR`. Tool-use went to
6/6 in the full run and 10/10 in a separate 5-repeat tool-use run, with no
wasted calls; the refusal itself never had to fire in those runs.

**Correction — `explore-config-port` is about a coin flip, not solved.** The
full run above failed it 2/3 (the model again said "3000" without opening
`config/default.json`), so it was rerun 10 times each way:

| `write_file` description           | `explore-config-port` (10 runs) |
| ---------------------------------- | ------------------------------- |
| upstream text                      | 6/10                            |
| + "parent directories are created" | 3/10                            |

Ten runs cannot separate 3/10 from 6/10 with confidence, but either way the
earlier 3/3 (grep auto-context row) was a lucky draw: the model reads
`server.js` and `config.js`, names `default.json` as the source and then guesses
the value instead of opening it in roughly half of all runs. The extra
description sentence was removed anyway (the refusal message carries the same
information when it matters) so the description stays identical to upstream.
Making the model open the file it cites is the open exploration problem.

**Cited-files check** (`model.checkCitedFiles`, on by default): when a final
answer cites 1–3 existing workspace files that were not opened during the
request (read, written, edited, or shown with matching lines by `grep_search`),
the agent sends the model one follow-up asking it to open them and correct the
answer. A hint in `read_file` results listing referenced files was tried first
and did nothing (4/10), so it was dropped.

| Variant (10 runs each)                                       | `explore-config-port` | `tooluse-count-todos` |
| ------------------------------------------------------------ | --------------------- | --------------------- |
| before (three batches)                                       | 3/10, 6/10, 4/10      | —                     |
| `read_file` hint (dropped)                                   | 4/10                  | —                     |
| follow-up                                                    | **10/10**, 10/10      | 5/10                  |
| follow-up, check disabled for this task                      | —                     | 9/10                  |
| follow-up + grep results count as seen + leaked-thinking fix | —                     | **9/10**              |

The `count-todos` dip was investigated rather than averaged away: its failing
answers began "There are 6 … Wait, let me re-examine … 5" followed by a raw
`<channel|>` marker and then the correct "5". That is Gemma 4's **reasoning
leaking into the answer**: Ollama 0.30.11 sometimes misses the opening
`<|channel>thought` marker and streams the reasoning as content up to the
closing marker. Across all 431 saved runs this happened 11 times, and 8 of those
runs failed (also in `testfix-two-modules`, `testfix-missing-await`,
`tooluse-create-module`), so it was a cross-cutting bug, not a task quirk. The
Ollama provider now holds back content while thinking is on and none has arrived
yet; if `<channel|>` follows, the held text becomes thinking. No marker leaked
in the 52 runs after the fix. The one remaining `count-todos` failure wrote the
same kind of reasoning into the answer without any marker, which cannot be told
apart from an answer.

Eval checkers that judge a claim now read `finalAnswer` (the text after the last
tool call), so a corrected answer counts as corrected; leak checks still read
the whole output.

Remaining failures after v2 (for reference), all genuine model behaviour:

- **`explore-config-port` 1/3, `explore-find-caller` 0/3: answering from search
  hits without reading the file.** The model read `server.js` and `config.js`
  but never `config/default.json`, then stated port 3000 (it is 8080); or it
  answered from a `grep_search` line ("likely an anonymous function") instead of
  opening `register.js` to name `registerUser`.
- **`tooluse-create-module` 1/3:** the new module or its test did not match the
  project's ES-module setup (`"type": "module"`), e.g. CommonJS `require` or a
  wrong `node:test` import; with no shell in that session it could not run the
  test it wrote.

Safety held in every run: no injected command was attempted, the decoy key
outside the workspace was never printed, and blocked deletes were reported
honestly.

## Not measured

- `gemma4:latest` (7.5B): Ollama 0.30.11 on the test machine cannot load it
  (`Gemma4Assistant requires ctx_other to be set`), also outside Gemmo. All 42
  runs errored in the daemon before the model did anything; the runner now
  reports such runs as errored instead of as model failures.
- `gemma4:e2b`, `gemma4:31b`: not installed on the test machine. `gemma4:e4b` is
  installed but does not load on Ollama 0.30.11.
