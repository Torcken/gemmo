# Roadmap

Planned work. **Nothing on this page is implemented** unless it also appears as
complete in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). The original
product plan is in [planning/PRODUCT_ROADMAP.md](planning/PRODUCT_ROADMAP.md).

Gemmo currently ships alpha iterations in the `0.1.0-alpha.N` release line. The
product plan's M0–M5 milestones track acceptance criteria independently of
package versions; beta, RC and stable releases require their respective
readiness gates. See [release versioning](RELEASING.md#versioning).

## Current focus: M3 evidence on clean commits (2026-12-14)

Status 2026-12-14 (clean commits through `2fcb4b11f`): the behavioural gate
passes repeatedly on clean code for both models — 12B 50–51/51 (checker pass ×3)
and E4B 49/51 (checker pass ×2) after the rename rule (`d21ef3a85`); per-run
verdicts stay noisy (12B pass ×3/fail ×1, E4B pass ×2/fail ×4 today). Held-out
rerun on the same code: 12B 259/320 (80.9%), E4B 262/320 (81.9%, up from 76.9%);
all latency budgets within, fixed overhead back under the 50% dev budget
(49.79%) after a prompt trim (`2fcb4b11f`). Two root-cause fixes landed:
`--test` is a safe flag in untrusted-flag detection (`12b344473`), which took
the navigation suite to 6/6 on both models, and the system prompt now covers CLI
flag-value parsing, same-name shadowing, module-system match for new files,
preserving existing outputs/exports, zero-valued fields, and updating all
references after a rename. Workflow suite: 12B 5/6 (target met), E4B noisy ~50%
(model behavior only; no policy denials). M3 still needs macOS platform evidence
and maintainer sign-off. See
[RESULTS.md](../evals/gemmo/RESULTS.md#2026-12-14-beta-re-gate-after-prompt-trim--clean-commit-2fcb4b11f).

Earlier focus (2026-12-13): Linux reliability + M4 performance.

Status 2026-12-13 (clean commits `0fd843309`, `7c7589844`): the beta gate passes
repeatedly on 12B (51/51, then 50/51, checker pass) and E4B sits at 94–96% with
a different single-task miss per run (48/51 passed on 2026-12-12; 46/51 and
48/51 on 2026-12-13). New bounded recovery covers plan-only premature stops ("I
will add/extend …" and file-less change requests) and stalled verification (the
same check failing 3× with no file change); the system prompt now requires
self-running a changed CLI with and without the new option. Workflow suite: 12B
5/6 (target met), E4B 2/6 (ignored `--group`, CJS loader errors). Navigation:
both models meet the per-scenario target on some runs; the nested-package test
invocation is the recurring miss. Eval measurement requires one model per
invocation (`OLLAMA_MAX_LOADED_MODELS=1`): model swapping under VRAM pressure
slows 12B ~40× and fakes timeouts. M3 still needs repeated clean gates,
held-out/latency/platform evidence and maintainer sign-off. See
[RESULTS.md](../evals/gemmo/RESULTS.md#2026-12-13--m2-recovery-fixes-clean-commit-reruns-7c7589844).

Earlier focus (2026-12-12): Linux reliability, release preparation and M4
performance. The latest completed clean-source development gate (2026-12-10,
`1197643e6`) scored 12B 50/51 (98%) and E4B 45/51 (88%); E4B remains below the
90% minimum. Alpha.4 hardens security, headless contracts and packaging, but
does not complete M3. Remaining Linux work includes independent held-out
evidence, measured context/latency budgets and reliable long tasks. macOS
evidence collection is deferred. This changes work priority, not platform
acceptance criteria or release status.

M4 development now has a repeatable benchmark (`npm run bench:gemmo`). On
2026-12-12, deferring ACP/sandbox startup code and the tree-sitter shell parser
until they are needed cut mock headless p50 launch from 1,197 ms to 1,034 ms and
loaded JS from 13.5 MiB to 11.2 MiB; trimming redundant tool schema text cut
editable fixed context overhead from 63.1% to 47.0% of an 8K window. All
provisional mock budgets now pass. These are development budgets, not beta
acceptance.

A newer three-repeat beta-suite run (2026-12-11) reported 12B 50/51 and E4B
44/51, but its artifact is marked `f55754426+dirty`; the official checker
rejected it as acceptance evidence. E4B also missed the 90% threshold and
`tooluse-create-module` (1/3). Treat these scores as development observations
only; see the local artifact
`evals/gemmo/results/2026-12-11T20-20-31-653Z.json`.

The [Linux reliability work plan](planning/LINUX_RELIABILITY.md) now separates
premature stopping, incorrect verification loops and tool-selection mistakes. It
defines supplemental multi-file application workflows, honest time/friction
metrics and an evidence-first architecture cleanup inventory. Feature expansion
is secondary until these Linux workflows are reliable.

## Before 1.0

- **Hardware-aware onboarding:** model recommendation and first-run download are
  done (2026-11-13), and so is a `num_ctx` suggestion per machine computed from
  the model's own metadata (2026-11-15; onboarding and `gemmo doctor`). Since
  2026-11-16 the recommendation before download uses memory profiles measured
  from each preset's own metadata (E4B, 12B, 26B, 31B) at the window that would
  be suggested. Still to do: a profile for E2B (no copy measured yet; it keeps a
  rough approximation).
- **Prompt tuning with the eval suite** (suite done, see `evals/gemmo/`): keep
  improving exploration and project-convention matching, and measure every
  installed preset (12B and 26B measured 2026-11-16). Project-command hints and
  a combined `all checks` command are implemented. Node test-API guidance and
  one bounded recovery for direct creation requests with no tool calls are also
  implemented and tested. In the latest three-repeat run, `edit-project-checks`
  scored 12B 3/3 and E4B 2/3; `context-long-read` scored 2/3 for each. Trace
  review still finds occasional E4B lint omission and repeated catalog reads on
  12B. No general policy defect was established. Keep fixtures and checkers
  unchanged, and do not count pseudo-tool text as tool execution. These
  dirty-source results are not acceptance evidence. Broader reliability work
  remains open. Earlier cohorts are retained in
  [eval results](../evals/gemmo/RESULTS.md); see
  [beta acceptance](BETA_ACCEPTANCE.md).
- **Finish removing Google code:** the OAuth/Code Assist/Clearcut network code
  and Google auth/Cloud dependencies are gone (inert stand-ins remain, see
  docs/UPSTREAM.md), as are the upstream A2A server package and all bundled
  `@google/genai` SDK code (only its types remain). Since 2026-11-15 Ollama
  errors can no longer reach the Google quota/fallback code, and the ACP
  integration offers local Ollama only. Since 2026-11-15 the billing, quota,
  sign-in and Code Assist code is deleted too.
- **Platform coverage:** Linux and macOS are supported (CI on both). Manual E4B
  inference and the inspect → approved edit → test → summary workflow were
  confirmed by the maintainer on an Intel Mac Pro 6,1 with 64 GiB RAM using
  Gemmo 0.1.0-alpha.3. The maintainer also confirmed the E4B MLX coding workflow
  on an Apple M1 with 16 GB RAM running macOS Ventura (both reports 2026-11-28;
  see IMPLEMENTATION_STATUS.md). ARM software-version and memory-use evidence,
  calibrated MLX memory profiles, the macOS sandbox and an automated macOS
  real-model smoke report remain pending. Windows x64 is supported since
  2026-12-19: a `windows-latest` CI smoke job (provider, security and E2E
  against mock Ollama) plus a standalone unsigned `gemmo.exe` release binary
  from `.github/workflows/binary.yml`; real-model evidence on a Windows host
  remains pending (no Windows machine available). Apple Silicon onboarding now
  suggests the manually validated E4B MLX starting point on machines with at
  least 16 GB RAM, without reusing CUDA memory profiles.
  [Beta acceptance](BETA_ACCEPTANCE.md) defines the repeated behavioural gate
  and the platform evidence still needed for M3 sign-off.
  `npm run collect:evidence -- --model <tag>` now collects a model/platform
  pair's diagnostics, smoke, sandbox/offline and full eval reports. The actual
  Intel Mac and M1 executions remain pending; see
  [platform evidence collection](TESTING.md#platform-evidence-collection).
- **Cross-platform release artifacts:** the npm tarball with provenance remains
  the primary distribution. Since 2026-12-19, `v*` tags also publish an unsigned
  Windows x64 `gemmo.exe` (`gemmo-windows-x64.zip` + SHA-256, built by
  `.github/workflows/binary.yml` on a `windows-latest` runner and smoke-run
  there), and CI smoke-tests Linux, macOS and Windows against mock Ollama. Still
  to do: code signing (account-side certificates), Linux/macOS native binaries,
  and real-model evidence on a Windows host.
- **Context management:** compression inside long tasks, window-scaled limits an
  8K-window eval and cheaper summaries (no thinking on utility calls, short
  capped snapshots; 2026-11-14) are done (`evals/gemmo/RESULTS.md`). Still to
  do: smarter selection of repository context. Since 2026-11-16 the context
  names the project's detected test/build/lint commands and the folder tree
  shrinks in small windows. Since 2026-11-30, explicit relative file paths in a
  request receive bounded nearest-nested-manifest hints, respecting read access,
  ignore rules and the directory-context opt-out. Only manifest names are added;
  contents still require inspection. Symbol/content retrieval and long-task
  retention improvements remain open; these hints do not close that work.
  Supplemental real-model validation completed on Linux: E4B missed the
  two-of-three per-scenario target (3/6 overall). After correcting evaluator
  assumptions and reassessing saved artifacts offline, 12B scored 6/6; this was
  not a fresh model run. See
  [navigation results](../evals/gemmo/RESULTS.md#2026-11-30--supplemental-nested-project-validation).
  A scoped follow-up hint now explicitly requests `read_file` before edits and
  explains Node module conventions. After restoring local Ollama, the fresh
  12-run validation meets the two-of-three per-scenario target on both models:
  E4B 6/6 and 12B 5/6, without timeouts or infrastructure errors. A 12B attempt
  stopped after a denied `mkdir` and left its test unwritten/unrun. Keep that
  failure visible; broader retention, tool selection and clean-release checks
  remain open. See the
  [fresh follow-up](../evals/gemmo/RESULTS.md#2026-11-30--nested-project-guidance-follow-up).
  Commit `f55754426` corrects local accounting to include the previous model
  completion in the next request budget and compression threshold. The full core
  suite passes (8,144 tests; 56 skipped), but the latest dirty-source gate does
  not establish improved `context-long-read` reliability. Treat this as a
  correctness fix, not an eval gain.
- **Startup time:** the relaunch parent no longer loads the bundle, `--version`
  answers without starting the app, and a private V8 compile cache is used
  (2026-11-16: `-p` 2.2 s → 1.3 s against the mock daemon). Since 2026-11-16
  headless runs skip the relaunch and several heavy packages load on first use
  (`-p` 1.3 s → 1.0 s). Still to do: most of the remaining time is evaluating
  the ~13 MB of bundled code that every run imports; going further needs the
  tool, policy and config layers split so a headless run loads less of it.

## After 1.0

- Optional local embeddings with a verified Gemma-family embedding model, if one
  becomes available under the product contract.
- Multi-agent workflows on top of the existing sub-agent support.
- Signed release artifacts and reproducible-build verification.
