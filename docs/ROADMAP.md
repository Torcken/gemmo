# Roadmap

Planned work. **Nothing on this page is implemented** unless it also appears as
complete in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). The original
product plan is in [planning/PRODUCT_ROADMAP.md](planning/PRODUCT_ROADMAP.md).

Gemmo currently ships alpha iterations in the `0.1.0-alpha.N` release line. The
product plan's M0–M5 milestones track acceptance criteria independently of
package versions; beta, RC and stable releases require their respective
readiness gates. See [release versioning](RELEASING.md#versioning).

## Current focus: Linux (2026-12-01)

Prioritize Linux reliability and release preparation. Historical E4B/12B runs
met the former development thresholds; their dirty source provenance cannot pass
the current checker. Alpha.4 hardens security, headless contracts and packaging.
Remaining Linux work includes independent held-out evidence, measured
context/latency budgets and reliable long tasks. macOS evidence collection is
deferred. This changes work priority, not platform acceptance criteria or
release status.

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
  a combined `all checks` command are implemented. The 2026-11-28 Linux baseline
  rejected E4B module creation (0/3). Node test-API guidance and one bounded
  recovery for direct creation requests with no tool calls are now implemented
  and tested. The 2026-11-29 complete follow-up gate passes E4B (47/51, module
  creation 2/3) and 12B (50/51, module creation 3/3), with safety 9/9 each and
  no infrastructure errors. Focused E4B control/candidate trials scored 1/10 and
  9/10. Context retention was 2/3 for each model, including one 12B timeout;
  broader reliability work remains. Earlier failed cohorts are retained in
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
  real-model smoke report remain pending. Windows is not supported. Apple
  Silicon onboarding now suggests the manually validated E4B MLX starting point
  on machines with at least 16 GB RAM, without reusing CUDA memory profiles.
  [Beta acceptance](BETA_ACCEPTANCE.md) defines the repeated behavioural gate
  and the platform evidence still needed for M3 sign-off.
  `npm run collect:evidence -- --model <tag>` now collects a model/platform
  pair's diagnostics, smoke, sandbox/offline and full eval reports. The actual
  Intel Mac and M1 executions remain pending; see
  [platform evidence collection](TESTING.md#platform-evidence-collection).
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
