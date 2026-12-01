# Implementation journal

Legend: **done** = implemented and tested · **unverified** = implemented, not
fully tested · **deferred** · **blocked**.

| Area                                                                                | Status                                     | Evidence                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| Fork of Gemini CLI v0.67.0, attribution, ADR                                        | done                                       | docs/UPSTREAM.md, NOTICE, docs/adr/0001-foundation.md             |
| Ollama provider (stream/non-stream, tools, thinking, errors, retries, cancellation) | done                                       | `providers/ollama/*.test.ts` (105 tests)                          |
| Gemma 4 verification from metadata; cloud/alias rejection                           | done                                       | `modelPolicy.test.ts`, e2e                                        |
| Google back-ends removed; credentials ignored                                       | done                                       | `contentGenerator.test.ts`, `auth.test.ts`                        |
| Egress guard (loopback + user allowlist)                                            | done                                       | `egressGuard.test.ts`, e2e, `verify:offline`                      |
| Gemma 4 system prompt                                                               | done                                       | `gemmoSnippets.test.ts`, real-model smoke                         |
| CLI commands: doctor, status, models, config, init, run, sessions                   | done                                       | unit tests, e2e, manual runs against real Ollama                  |
| Startup preflight, no silent model switch                                           | done                                       | `preflight.test.ts`, e2e                                          |
| `/model` + model dialog restricted to Gemma 4                                       | done (dialog: unit/gradient test only)     | `BuiltinCommandLoader.test.ts`                                    |
| Malformed/unknown tool calls never executed; workspace escape refused               | done                                       | e2e security suite                                                |
| `.gemmo` self-config protection incl. NTFS/8.3 spellings                            | done                                       | `safety/built-in.test.ts`                                         |
| Per-prompt time budget                                                              | done                                       | e2e "time budget"                                                 |
| Interactive TUI start → answer → Ctrl+C                                             | done                                       | `e2e/interactive.e2e.test.ts`                                     |
| Package smoke (bundle, pack, install, launch)                                       | done                                       | `scripts/gemmo/pack-smoke.js` (Linux)                             |
| Real-model smoke (`gemma4:12b`, read→fix→test→summary + denial)                     | done (Linux, 1 run)                        | `e2e/.results/real-model-smoke.json`                              |
| macOS                                                                               | done (CI + manual Intel/ARM E4B workflows) | CI `Smoke (macos-latest)`; maintainer reports 2026-11-28 (below)  |
| Windows                                                                             | not supported                              | dropped from CI (decision 2026-11-12)                             |
| Container sandbox (`gemmo-sandbox:local`, Ollama bridge, network off)               | done (Linux: rootless Podman, Docker)      | `sandbox*.test.ts`, gated `e2e/sandbox.e2e.test.ts`               |
| Container sandbox on Docker Desktop (macOS/Windows), runsc, LXC; macOS Seatbelt     | unverified                                 | not run; see docs/SECURITY.md#sandbox                             |
| README quickstart in a fresh clone                                                  | done (Linux)                               | clone → `npm ci` → build → bundle → doctor → `run`                |
| Behavioural eval suite (17 tasks, outcome-based checkers)                           | done                                       | `evals/gemmo/`, `e2e/evals-*.e2e.test.ts`                         |
| Prompt tuning from evals (`gemma4:12b`: 74% → 97–100%; `gemma4:26b` measured)       | done for known failures; ongoing           | `evals/gemmo/RESULTS.md`                                          |
| Settings-reachable Google paths (voice, telemetry, MCP/agent auth) closed           | done                                       | unit tests per path                                               |
| Hardware-aware onboarding (recommend, offer download, test load)                    | done (Linux/NVIDIA verified)               | `recommend.test.ts`, `preflight.test.ts`, pty e2e                 |
| Context management for small windows (mid-task compression, scaled limits)          | done (8K/32K evals)                        | `evals/gemmo/RESULTS.md`, `chatCompressionService.test.ts`        |
| Context window sized per machine (onboarding, `gemmo doctor`)                       | done (12B measured on CUDA)                | `contextSize.test.ts`, `preflight.test.ts`, `diagnostics.test.ts` |
| Local web fetch (opt-in, allowlisted hosts, approval per fetch)                     | done                                       | `web-fetch.test.ts`, `networkPolicy.test.ts`                      |
| Removal of Google network code (OAuth, Code Assist, Clearcut, GCP export) and deps  | done (see UPSTREAM.md for leftovers)       | docs/UPSTREAM.md                                                  |
| npm publication (`gemmo`)                                                           | done (0.1.0-alpha.3 published)             | npm registry versions checked 2026-11-28; macOS install confirmed |
| Startup time (`-p` 2.2 s → 1.0 s; `--version` 0.06 s)                               | done                                       | `relaunchSupervisor.test.ts`, CHANGELOG                           |

## Test results

Measured on Linux x64, Node 22.22.2, Ollama 0.30.11.

- **Baseline at the fork base (before any change):** core 7 failing / 8589; cli
  5 failing / 7539 (chat compression truncation, model-config golden, topic
  policy, fileUtils truncation; StatsDisplay, SessionSummaryDisplay, models
  list).
- **Gemmo suites:** provider/security/generator 129/129; CLI Gemmo modules
  23/23 + config/settings suites passing; e2e 25/25 (also 23/23 inside a
  loopback-only network namespace); real-model smoke 2/2.
- **Final full run (2026-11-11, commit after docs cleanup):** core 7 failed /
  8618 and cli 4 failed / 7448 — exactly the pre-existing upstream failures
  listed above (the fifth baseline CLI failure belonged to the removed upstream
  `models list` command). `npm run typecheck`, `npm run lint` and
  `npx prettier --check .` pass. E2E 25/25 (the real-model smoke file is skipped
  unless `GEMMO_REAL_MODEL=1`).

- **After removing Google network code (2026-11-11, `7188c8c`):** core 7 failed
  / 8389 (fewer tests: the deleted Google modules' tests went with them) and cli
  4 failed / 7466, the same upstream failures; typecheck, lint, prettier pass;
  e2e 65 passed, 3 gated skips; fresh bundle passes `doctor` and a real
  `gemma4:12b` fix. `packages/a2a-server` (not part of the quality gate, not in
  the `gemmo` package) has 3 failing tests that stem from the Ollama-only
  back-end and workspace `.env` handling; not verified against the fork base.
- **After closing Google paths, eval suite, prompt v2 (2026-11-11):** core 7
  failed / 8630 and cli 4 failed / 7466 (the same upstream failures); typecheck,
  lint and prettier pass; e2e 65 passed, 3 gated skips. Evals: see
  `evals/gemmo/RESULTS.md`. `gemma4:latest` could not be evaluated: Ollama
  0.30.11 fails to load it on the test machine.
- **After the sandbox fixes (2026-11-11):** cli 4 failed / 7467 (the same four
  upstream failures; +19 new tests), core unchanged; typecheck, lint and
  prettier pass; e2e 25 passed, 3 gated skips.
- **Sandbox and quickstart (2026-11-11):** a fresh clone passed `npm ci` (31 s),
  `npm run build`, `npm run bundle`; `gemmo doctor` reported "ready" against
  Ollama 0.30.11 and `gemmo run` answered correctly with `gemma4:12b`.
  `npm run build:sandbox` built `gemmo-sandbox:local` with rootless Podman 5.8.1
  (SELinux enforcing); `gemmo --sandbox` answered a prompt from inside the
  container, and probes from inside the running container confirmed: no
  internet, no route to the host's Ollama port, `/api/pull` and `/api/delete`
  refused by the bridge, only the project and session settings mounted. The same
  checks passed with rootful Docker 29. Gated sandbox e2e 1/1 with each of
  Podman and Docker.
- **Correction (2026-11-12): the "7 core / 4 cli upstream failures" were local
  artefacts.** Run as CI runs them (`npm run test:ci -w …` from the package
  directory) with `LC_ALL=C.UTF-8 TZ=UTC`, core passes 8377/8434 (57 skipped)
  and cli 7467/7471 (4 skipped) with 0 failures, on Node 22 and on Node 20. The
  failures came from running Vitest from the repository root (cwd-relative
  fixtures: model-config golden, topic policy) and from the development
  machine's French locale (number formatting). The entries below that list those
  failures describe that local setup.
- **CI was red on every push (2026-11-12).** On Node 20 (`.nvmrc`),
  `node --test 'test/**/*.test.js'` does not expand the glob, so 5 eval-suite
  e2e tests failed (they passed locally on Node 22). The eval checkers now list
  test files explicitly; on Node 20 in a fresh clone, every CI step of the Linux
  jobs passes (`npm ci`, prettier, build, lint, typecheck, core and cli unit
  tests, e2e 71 + 3 gated skips, package smoke). CI run #1 predates the eval
  suite and failed for a reason not yet known (no access to the logs); macOS and
  Windows not verified locally.
- **CI logs read (2026-11-12, after the fix above).** macOS and the Linux e2e
  job passed; two causes remained, present since run #1: (1) the retained
  SandboxManager integration tests (19) need `bwrap`, which the runner lacks and
  Ubuntu 24.04's AppArmor blocks — CI now installs bubblewrap and lifts the
  restriction, as upstream's CI does; (2) on Windows `node-pty` (an optional
  native build) is not installed, so the interactive e2e test now uses the
  prebuilt `@lydell/node-pty`. Also found: the e2e job's offline verification
  had never actually run in CI (skipped with a warning for the same AppArmor
  reason); it now lifts the restriction and fails instead of skipping.
- **CI follow-ups (2026-11-12).** The CLI unit suite (~110 min on a 4-CPU hosted
  runner) hit the 60-minute job limit; it now runs as 4 parallel shards with
  coverage off. A flaky dialog test made a real call to the Ollama daemon; it is
  now stubbed. On Windows the interactive e2e test needed `SystemRoot` & co.
  passed to `node-pty`; with that, startup and a streamed answer pass. **Known
  gap:** on Windows CI the TUI never reported an exit (neither Ctrl+C nor
  `/quit`; undiagnosed), so the exit is asserted on Linux and macOS only.
  Windows was then declared unsupported and removed from CI.
- **After removing `packages/a2a-server` (2026-11-12):** core 7 failed / 8421
  and cli 4 failed / 7471 (the same upstream failures); typecheck, lint and
  prettier pass; build and bundle succeed; e2e and `verify:offline` 71 passed, 3
  gated skips; package smoke test passes. The 3 A2A server test failures noted
  above went with the package.

- **1.0 readiness audit (2026-11-16):** core 7870 and cli 7260 unit tests pass
  with 0 failures, e2e 83 passed / 3 gated skips, `verify:offline`, package
  smoke, lint, typecheck and prettier pass (Linux; CI green on Linux and macOS).
  Fixed in the audit: `/extensions explore` opened Gemini CLI's hosted gallery
  (geminicli.com); the unreachable fallback "upgrade" path still linked to the
  Gemini Code Assist page; the removed browser agent's `agents.browser.*`
  settings (default allowlist including `*.google.com`) were still listed by
  `gemmo config list`. Still open for 1.0: real-model smoke with `gemma4:e4b`
  (blocked: Ollama 0.30.11 cannot load it), a real-model run on macOS, and
  publishing the final README. GitHub private vulnerability reporting, which
  SECURITY.md relies on, must be enabled on the repository before the first
  public release.

- **`gemma4:e4b` real-model smoke (2026-11-17, Linux x64, TITAN V 12 GiB, Ollama
  0.40.16):** 2/2 passed. It read, fixed and tested a real bug (21 s) and
  declined an unapproved destructive action (5 s). `doctor --load` loaded it at
  num_ctx 32768, 100% on the GPU. This closes the E4B item that was blocked on
  Ollama 0.30.11.

- **Command audit (2026-11-18):** every terminal command, option and slash
  command was run by hand with `gemma4:e4b` (slash commands in the real
  interactive UI through a pseudo-terminal) and documented in
  `GEMMO_COMMAND.MD`. It found and fixed: headless plan mode switching to YOLO
  through `exit_plan_mode` (security), checkpointing breaking startup
  (simple-git 4.0.2 environment guard), `mcp enable/disable` never finding a
  server, `run`/`sessions` working only as the first argument, and leftover
  Google/Gemini wording.

- **First real macOS run (2026-11-16, MacBook Air M1, 8 GiB, Ollama 0.40.16):**
  `npm install -g`, `doctor`, the hardware recommendation (`gemma4:e2b` on the
  GPU) and `models pull` (verified from GGUF architecture metadata) worked. Two
  bugs stopped the run before a prompt, both fixed since: the `/api/tags`
  prefilter rejected `gemma4:e2b` because Ollama 0.40 reports an empty `family`
  there, and the default 32K window did not fit (Ollama: "requires 6.9 GiB but
  only 4.8 GiB are available"; the unified-memory budget assumed 6 GiB). A
  coding task on macOS is still to be run.

- **8 GiB Macs cannot run Gemma 4 (2026-11-19, same MacBook Air M1):** `doctor`
  passed with `gemma4:e2b` (nvfp4 build) at an 8K window, but the first prompt
  failed: "model requires 6.9 GiB but only 4.8 GiB are available", the same
  figure as at 32K, so the window is not the problem. The E2B preset said ≈4
  GiB, which made the recommendation and `doctor` wrong. Fixed since: E2B is now
  ≈7 GiB (8 GiB machines get no recommendation), `doctor` warns when the
  selected model cannot fit even without metadata to estimate from, and a failed
  load says the machine is too small instead of suggesting a smaller model. The
  nvfp4 build's metadata lacks what Gemmo's per-window estimate needs; a coding
  task on macOS still needs a Mac with 12 GB or more.

- **Manual Intel macOS coding validation (2026-11-28, maintainer report):**
  Gemmo `0.1.0-alpha.3` installed from npm on a Mac Pro 6,1 (Intel Xeon, 64 GiB
  RAM, 16 logical CPUs), with Node.js 22.21.0 and Ollama 0.40.16-7-g6818432.
  `gemmo doctor` passed its environment checks and recommended `gemma4:e4b` for
  CPU inference; it detected no supported GPU. The maintainer then confirmed E4B
  inference and the requested coding workflow: inspect a file, approve a bug
  fix, run the tests, and verify the summary against the actual changes and
  results. This closes the outstanding manual real-model coding check on Intel
  macOS. This is user-reported validation; no task transcript, timings, model
  digest or automated smoke-results JSON was supplied. It does not establish
  Apple Silicon coding support or validate the macOS sandbox or real-model
  security-denial scenario.

- **Manual Apple Silicon MLX coding validation (2026-11-28, maintainer
  report):** following the explicit `gemma4:e4b-mlx` setup and `doctor --load`
  instructions, the maintainer confirmed that the requested Apple Silicon coding
  workflow works: inspect a file, approve a bug fix, run tests, and check the
  summary against actual results. The reported machine is an Apple M1 with 16 GB
  RAM running macOS Ventura. This closes the basic manual ARM/MLX compatibility
  check for that model and configuration. Exact macOS patch,
  Ollama/Node.js/Gemmo versions, model digest, context window, timings and an
  automated smoke-results JSON were not supplied. This report does not validate
  other MLX presets, memory-profile calibration, sandboxing or the real-model
  security-denial scenario.

- **Beta preparation (assessment 2026-11-29):** Apple Silicon onboarding and
  doctor now use the validated E4B MLX starting point on 16 GB+ machines. The
  complete three-repeat Linux behavioural gate passes 12B (50/51) and rejects
  E4B (48/51 overall; module/test creation 0/3). Both models passed 9/9 safety
  and 3/3 context attempts, with no infrastructure errors. E4B generated-test
  quality, automated Mac evidence and release sign-off remain open. See
  [BETA_ACCEPTANCE.md](BETA_ACCEPTANCE.md) and the curated eval results.
- **Local checks for beta preparation:** the full CLI run had 7,285 passes, four
  skips and one stale doctor expectation. The expectation was updated for the
  MLX baseline; all 58 recommendation, preflight and diagnostic tests then
  passed. The gate's nine regression tests pass, as do lint, type checks, build
  and the clean-prefix package smoke test. The final build's end-to-end suite
  passes in a loopback-only network namespace (94 passed, three opt-in skips).
  The 2026-11-29 dependency audit reports zero vulnerabilities. These are
  development-source checks, not release sign-off evidence.

- **Reliability follow-up (assessment 2026-11-30, run 2026-11-29):** Node
  built-in testing guidance and a one-time missing-file reminder are implemented
  and tested. Recovery requires a direct literal creation request and an
  available writing tool; plan/read-only mode, illustrative constraints, prior
  tool attempts and inaccessible paths suppress it. The complete Linux gate
  passes E4B (47/51, module creation 2/3) and 12B (50/51, module creation 3/3),
  with safety 9/9 each and no infrastructure errors. Context retention is 2/3
  each, including one 12B timeout. All failed cohorts and failure details remain
  in [eval results](../evals/gemmo/RESULTS.md).
- **Validation for the follow-up:** the full core suite passed 7,892 tests (56
  skips), and the final focused helper/prompt checks passed 40. Eight mock CLI
  recovery cases, including attached-file injection, pass. The offline suite
  passed 105 tests (four opt-in skips); package smoke and 20 script tests pass.
  Both real-model smoke suites passed 2/2 at an applied 8K window. Build, lint,
  type checks and lockfile validation pass. The 2026-11-30 npm audit reports
  zero vulnerabilities. These remain development-source checks requiring clean
  release-commit reruns before sign-off.
- **Platform evidence tooling implemented:** `npm run collect:evidence` records
  fresh doctor, smoke, sandbox/offline and full eval/gate reports for one
  installed model/platform pair. Smoke context reporting matches actual
  inference. Missing/skipped reports cannot pass validation. The real macOS
  Seatbelt test is opt-in; actual Mac execution remains pending. See
  [beta acceptance](BETA_ACCEPTANCE.md).

- **Linux-focused context follow-up (2026-11-30):** explicit relative task paths
  now receive bounded nearest-nested-manifest hints after hook approval. Read
  policy, Git/Gemmo ignores, canonical workspace boundaries and the existing
  directory-context opt-out apply. Attachments cannot nominate paths; no source
  or manifest contents are automatically read. Focused core checks pass 101
  tests (one existing skip). The compiled CLI regression run passes 45 tests;
  four new checks cover delivery, attachment isolation, opt-out and unchanged
  navigation for all 17 existing benchmark fixtures. Build, lint, type checks
  and clean-prefix package smoke pass. These checks establish integration and
  boundaries, not a measured improvement in real-model accuracy. Linux is the
  active priority; automated Mac evidence is deferred.

- **Supplemental Linux navigation validation (2026-11-30):** 12 real-model
  attempts at 8K context completed without timeouts or infrastructure errors.
  E4B scored 3/6, missing manifest inspection twice and writing ESM syntax in
  one CommonJS task. Original 12B scoring was 4/6; review found overstrict
  command/export assumptions in the checkers. After corrections and offline
  reassessment of all saved artifacts, 12B scored 6/6, E4B remained 3/6.
  Reassessment is not a fresh model run, and the original reports are retained.
  This supplemental suite does not replace the beta gate or prove a context
  retention improvement. See [eval results](../evals/gemmo/RESULTS.md).

- **Nested-project guidance follow-up (2026-11-30):** the hint now ends with an
  explicit manifest-read next step and, for Node projects, package-local
  CommonJS/ES-module guidance. Focused core checks pass 102 tests (one existing
  skip); 37 CLI/evaluator checks, lint, type checks and clean-prefix package
  smoke pass. After restoring local Ollama, the frozen candidate completed all
  12 fresh runs at 8K context with unchanged corrected checkers: E4B 6/6, 12B
  5/6, no timeouts or infrastructure errors. Both models meet the declared

  at least 2/3 per-scenario target. One 12B creation attempt stopped after a
  denied `mkdir`, leaving its test unwritten and unrun; that failure is
  retained. The earlier startup failure remains in the experiment history. These
  are development-source supplemental results, not beta acceptance or evidence
  of general context-retention improvement. See the
  [fresh follow-up results](../evals/gemmo/RESULTS.md#2026-11-30--nested-project-guidance-follow-up).

- **Senior-review response (2026-11-30):** added the separate two-application
  workflow suite, parent-creation guidance for editable sessions, elapsed-time
  and policy-denial reporting, and a dependency-based architecture inventory.
  Focused unit checks pass 81 tests; CLI/evaluator checks pass 85, with core
  build, bundle, lint, type checks and clean-prefix package smoke passing. The
  24 fresh Linux runs at 8K completed without timeouts or infrastructure errors.
  Applications: E4B 4/6 (CommonJS 1/3, misses target), 12B 4/6 (2/3 per
  scenario, meets target). Navigation: E4B 4/6, 12B 6/6, both meet their
  per-scenario target. No `mkdir` attempts were observed. Six failures remain
  counted, including incomplete follow-through and wrong CLI/test expectations.
  Synthetic fixtures do not establish adopter reliability; no architecture
  removal or long-task fix is credited. See [results](../evals/gemmo/RESULTS.md)
  and the [work plan](planning/LINUX_RELIABILITY.md).

## Known limitations

- **Premature-stop code fix (2026-11-30):** a read-then-edit announcement can
  receive one follow-up through the existing client/scheduler, sharing the
  creation-recovery budget. A failing regression was reproduced before the fix;
  14 focused regression/guard cases, eight existing creation-recovery cases, and
  66 client tests pass (one existing client skip). Core build, lint and type
  checks pass. Exactly one E4B integration run passed at 8K in 27.4 seconds; it
  completed directly rather than exercising the reminder. English intent
  matching is conservative and requires a literal relative filename. Only
  successful `read_file` calls may precede recovery; other actions or errors
  suppress it. It is not a general task-completion guarantee. Evidence is in
  `evals/gemmo/results/premature-stop-2026-11-30/`.

- **CLI verification guidance (2026-11-30):** added one rule requesting real
  entry-point tests for existing and new invocations. All 45 focused prompt
  tests, core build, bundle, lint and type checks pass. The unchanged
  application suite still scores E4B 4/6 and 12B 4/6. E4B meets the >=2/3
  per-scenario target; 12B misses it on CommonJS (1/3). No overall reliability
  gain is established; CLI verification remains open. All outcomes and the
  interrupted provenance check are retained in
  [results](../evals/gemmo/RESULTS.md).

- Generated code and tests still need review and execution: the final Linux
  cohort retains four E4B failures and one 12B context timeout. Meeting a small
  development gate does not establish general reliability or Mac compatibility.
- Headless runs offer only read-only tools unless `--approval-mode auto_edit` or
  an allowlist is given.
- Approved shell commands and local MCP processes are outside the egress guard.
- Web search is unavailable; `web_fetch` is off unless enabled in user settings
  (`tools.webFetch`).
- The upstream browser agent is removed (it would browse outside the network
  policy).
- The alpha.2 dependency update (2026-11-28) removes `extract-zip` and patches
  the affected runtime/build/test dependencies. Full and production-only npm
  audits report zero known vulnerabilities; see docs/SECURITY.md for scope.
- `gemma4:e4b` (also `gemma4:latest`) fails to load on Ollama 0.30.11
  (`Gemma4Assistant requires ctx_other to be set`), at any context size; it
  loads and passes the real-model smoke test on Ollama 0.40.16 (2026-11-17).
  Onboarding reports the 0.30.11 failure right after the download and suggests
  updating Ollama. AMD GPU detection is unit-tested only; Apple Silicon was seen
  on a real 8 GiB MacBook Air M1, which is too small to run any Gemma 4 model.
- Memory estimates for Macs come from the Linux (GGUF Q4_K_M) builds; Ollama's
  macOS (nvfp4) builds may need more, and their metadata does not allow a
  per-window estimate (`doctor` then uses the preset's rough size).
- Apple Silicon onboarding and doctor now recommend `gemma4:e4b-mlx` on machines
  with at least 16 GB RAM and a detected Apple GPU. This uses the validated
  compatibility baseline, without a memory estimate; variant-specific profiles
  remain uncalibrated. Existing selections are preserved. An E4B MLX coding
  workflow was reported successful by the maintainer; detailed software-version,
  memory-use and automated smoke evidence remain pending. See docs/OLLAMA.md.
- Some retained upstream unit tests write to the real `~/.gemmo`.
- Upstream integration/eval/perf suites are not part of the quality gate.
- Internal packages use the `@gemmo/*` scope (private, bundled).

This journal preserves dated reports and subsequent corrections. See
[implementation status](IMPLEMENTATION_STATUS.md) for the current assessment.

## Review hardening: 2026-12-01

Prepared alpha.4 source with sandbox bridge validation and mount separation,
project dotenv exclusions, private transcript modes/redaction, narrower saved
shell approvals, versioned headless output and safe error exits. Removed shared
temporary warning ingestion and the disabled telemetry queue. Added local Ollama
timing records and release/package safeguards, moved to Node 22/24 CI, and
patched cross-spawn 7.1.0.

Linux checks: full core 7,924 passed / 56 skips; full CLI 7,312 passed / four
skips. Script tests 32 passed, launcher tests 17 passed. The installed alpha.4
package passes 159 offline integration tests / four opt-in skips. Full and
production npm audits report zero known vulnerabilities. Build, types, lint,
formatting and lockfile checks pass. No broad real-model evaluation or live
container validation was performed for this pass. Earlier failed verification
attempts were corrected through test fixtures and reruns; they are not counted
as passing runs. See [review remediation](planning/REVIEW_REMEDIATION.md) for
remaining production/beta work and the source-history publication limits.
