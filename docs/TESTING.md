# Testing

## Commands

```bash
npm ci                          # install dependencies and Git hooks; no build
npm run build                   # compile all workspaces
npm run bundle                  # runnable bundle for npm link/direct launch

# Unit tests (Vitest), exactly as CI runs them
npm run test:ci -w @gemmo/core
npm run test:ci -w @gemmo/cli
(cd packages/core && npx vitest run src/providers/ollama/client.test.ts)   # one file
(cd packages/core && npx vitest run -t "refuses a remote endpoint")         # one test

# End-to-end: compiled CLI against the mock Ollama daemon (needs `npm run build`)
npm run test:e2e:gemmo

# Offline verification: e2e suite inside a loopback-only network namespace (Linux)
npm run verify:offline

# Package smoke test: bundle, npm pack, install into a temp prefix, launch
node scripts/gemmo/pack-smoke.js

# Container sandbox: dedicated Linux CI job; also runnable locally
npm run build:sandbox
node scripts/gemmo/container-context-check.js
node scripts/gemmo/container-smoke.js
GEMMO_SANDBOX_E2E=docker npm run test:e2e:sandbox
# For Podman, use GEMINI_SANDBOX=podman for build/context/smoke, then:
GEMMO_SANDBOX_E2E=podman npm run test:e2e:sandbox

# Real model smoke test (optional, local Ollama + Gemma 4 required)
npm run test:smoke:real-model
GEMMO_SMOKE_MODEL=gemma4:e4b npm run test:smoke:real-model

# Behavioural evals with real Gemma 4 models (see evals/gemmo/README.md)
npm run eval:gemmo -- --model gemma4:12b --repeat 3

# M4 launch/latency budgets against loopback mock Ollama (needs `npm run bundle`)
npm run bench:gemmo -- --repeat 10 --out e2e/.results/m4/launch.json --check
# Analyse one retained real-model eval report without rerunning it
npm run bench:gemmo -- --eval evals/gemmo/results/<timestamp>.json --out e2e/.results/m4/<sha>-timings.json

# Static checks
npm run lint && npm run typecheck && npx prettier --check .
```

Run Vitest suites one at a time: concurrent runs of the same package share a
coverage temp directory and can crash each other.

## Layers

| Layer       | Where                                                   | Talks to                                                                                                       |
| ----------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Unit        | `packages/*/src/**/*.test.ts(x)`                        | Nothing external; Ollama tests use the in-process mock server over a real loopback socket                      |
| Integration | `providers/ollama/*.test.ts`, `cli/src/gemmo/*.test.ts` | Mock Ollama HTTP server (`providers/ollama/testing/mockOllamaServer.ts`)                                       |
| End-to-end  | `e2e/gemmo.e2e.test.ts`, `e2e/interactive.e2e.test.ts`  | The compiled `gemmo` binary in a disposable git repo, isolated `HOME`, mock daemon; the TUI test uses node-pty |
| Offline     | `scripts/verify-offline.sh`                             | Same e2e suite with no network interface except loopback                                                       |
| Real model  | `e2e/real-model.smoke.e2e.test.ts`                      | Your local Ollama and a real Gemma 4 model                                                                     |
| Evals       | `evals/gemmo/` (`npm run eval:gemmo`)                   | Your local Ollama; 17 tasks scored by deterministic checkers (hidden tests, diffs), pass rates per model       |
| Sandbox     | `e2e/sandbox.e2e.test.ts` (dedicated Docker CI job)     | `gemmo --sandbox` in a real container, mock daemon on a random host port via the Ollama bridge                 |

The mock daemon can script text, tool calls (`toolCallFrame`), errors (HTTP
status + body, in-band error frames), byte-level chunking, delays, first-byte
latency and connection truncation, and records every request so tests assert on
exactly what was sent to the model.

The container job builds from source using the normal `build:sandbox` helper.
The image smoke runs without networking and checks the package version, non-root
user, legal/policy assets and a real native PTY. The context check uses a
scratch build to export Docker's actual filtered context: harmless root/nested
`.env` and root transcript canaries must be absent, along with generated
artifacts and local state. Temporary canaries are removed even on failure. An
explicit `GEMMO_SANDBOX_E2E=docker|podman` request fails if the image/runtime is
missing; only an unset variable skips the sandbox integration test.

`e2e/compression-budget.e2e.test.ts` drives two structured reads through the
compiled CLI. Scripted usage counters trigger automatic compression before a
large pending result is sent. The test checks the actual outgoing request for
the original constraint, matching tool-call IDs and bounded output, including
the system prompt and tool definitions in an ASCII wire-size bound. It also
verifies that the full output is saved locally and that reported savings exclude
fixed overhead. A reread case verifies that the model sees both results in full,
the summary retains the inspected path, and compacting the duplicate does not
require a second summary call. A separate case cycles through seven unchanged
files and checks that one reminder accompanies a matching tool result without an
extra model request. These are deterministic protocol regressions, not evidence
of real-model task reliability. Run them after building:

```bash
npx vitest run --config e2e/vitest.config.ts e2e/compression-budget.e2e.test.ts
```

`e2e/premature-stop.e2e.test.ts` covers the shared unfinished-edit reminder
budget. It checks that a successful listing and read followed by an announced
target inspection can lead to a real edit, that failed inspection blocks
recovery, and that a persistent read loop gets no extra follow-up after using
the inline edit reminder.

## Security regression tests

Each lives next to the code it guards, with a comment naming the threat:

- container control mounts, aliases, missing paths, conditional Git includes,
  linked worktrees and reservation cleanup — `sandboxWorkspaceMounts.test.ts`
  and `sandboxSecurity.test.ts`. `e2e/sandbox-reservations.e2e.test.ts` checks
  cross-process lifetimes and recovery after a killed parent.
  `e2e/sandbox-workspace.e2e.test.ts` is gated by
  `GEMMO_SANDBOX_E2E=docker|podman` and probes real read-only writes/ancestor
  renames while source edits, commits and branch creation succeed, for both
  ordinary and linked checkouts. It runs with `npm run test:e2e:sandbox`
  alongside the existing Ollama bridge test.
- GitHub token origins, redirect permissions, DNS rebinding, timeout handling
  and private atomic archive publication — `github_download.test.ts` uses real
  streams/files with mocked HTTPS responses; `github_fetch.test.ts` covers JSON
  release requests. `e2e/extension-download.e2e.test.ts` runs the compiled
  downloader with synthetic public DNS and a test-only loopback HTTP adapter to
  inspect wire headers, real socket truncation/timeouts and staging cleanup. It
  does not exercise public DNS or TLS certificate verification.
- ignored legacy cloud-auth inputs and disabled telemetry export configuration —
  `main.test.tsx` and `config/config.test.ts`.
  `e2e/startup-invariants.e2e.test.ts` verifies owner settings remain untouched,
  malformed telemetry values cannot break local inference, no export file or
  collector request is created, and local token statistics still reach JSONL.
- private bwrap arguments and failed-staging cleanup —
  `LinuxSandboxManager.files.test.ts`; policy-cache atomic failure recovery,
  legacy modes, malformed caches and concurrent updates — `integrity.test.ts`.
  `e2e/private-state.e2e.test.ts` releases eight compiled writers together and
  verifies all approvals survive. Debug file modes, text companions and UI
  delegation are checked by `debugExports.test.ts` and `AppContainer.test.tsx`;
  `e2e/interactive.e2e.test.ts` drives the real Ink worker through the shortcuts
  and checks private files outside the repository.
- scoped launch trust, canonical aliases, explicit denials and flag-like prompt
  text — `config/sessionTrust.test.ts`; mandatory child filtering is checked in
  `environmentSanitization.test.ts`, `hookRunner.test.ts` and
  `mcp-client.test.ts`. `e2e/session-trust.e2e.test.ts` verifies the first
  settings/dotenv snapshot, actual shell environments and supervisor relaunch;
  `e2e/acp-settings.e2e.test.ts` verifies a separate untrusted ACP root.
- private Podman auth files, symlink refusal, concurrent-session cleanup and
  literal source-build paths — `sandboxSecurity.test.ts`, using real filesystem
  fixtures and a harmless build script without a container daemon. Native Git
  and system grep option-like patterns, file filters and match limits are
  exercised by `grep.fallback.test.ts`; the configured fallback also runs
  through the compiled CLI in `e2e/review-hardening.e2e.test.ts`.
- delayed pipeline input, UTF-8 bounds, private large-input sandbox replay and
  early child exit — `readStdin.test.ts`, `sandboxProcess.test.ts` and
  `sandbox.test.ts`. `cleanup.test.ts` checks fixed signal deadlines; compiled
  CLI rejection/cancellation and real SIGTERM regressions live in
  `e2e/cli-lifecycle.e2e.test.ts` (the hung-cleanup case drives the compiled
  shutdown helper directly).
- endpoint policy, explicit default ports and credential-safe URL errors —
  `endpoint.test.ts`
- ACP owner-state filesystem routing, per-directory session settings and
  user-only endpoint opt-ins — `acpFileSystemService.test.ts` and
  `acpSessionManager.test.ts`; `e2e/acp-settings.e2e.test.ts` drives the
  compiled stdio protocol through new sessions, changed settings on resume and
  rejected workspace remote grants against mock Ollama.
- NDJSON line bounds (complete/fragmented/final lines), linear scanning, split
  UTF-8 and malformed frames — `ndjson.test.ts`
- safe/unique tool IDs, distinct colliding calls and exact cross-frame replays —
  `converter.test.ts`; compiled CLI tool-result correlation in
  `e2e/review-hardening.e2e.test.ts`
- shared factory/request aliases preserve custom local tags —
  `core/contentGenerator.test.ts`, `ollamaContentGenerator.test.ts` and
  `e2e/review-hardening.e2e.test.ts`
- misleading aliases, cloud models, other families — `modelPolicy.test.ts`
- cached-tag replacements, digest snapshots and pre-inference retries —
  `ollamaContentGenerator.test.ts`; live-session retagging in
  `e2e/review-hardening.e2e.test.ts`
- egress blocking for fetch/https/raw sockets — `egressGuard.test.ts`
- `.gemmo` bypass spellings — `safety/built-in.test.ts`
- sandbox Ollama bridge refuses pull/push/delete —
  `sandboxOllamaBridge.test.ts`; no registry pull of the local image, no gcloud
  mount, remote endpoint refused, rootless Podman/SELinux flags —
  `utils/sandbox.test.ts`
- Google credentials ignored — `core/contentGenerator.test.ts`,
  `cli/src/config/auth.test.ts`, `validateNonInterActiveAuth.test.ts`
- automatic nested-project navigation respects ignores, read policy, canonical
  workspace boundaries, cancellation and bounded output —
  `utils/taskProjectContext.test.ts`; compiled CLI attachment isolation and
  directory-context opt-out — `e2e/project-context.e2e.test.ts`
- end to end: denied shell/edits, malformed and unknown tool calls, workspace
  escape (relative and absolute), prompt injection, non-Gemma refusal, no
  external connections, time budget — `e2e/gemmo.e2e.test.ts`

## Behavioural evals

The optional `--suite workflow` adds two synthetic multi-file CLI applications,
separate from the 17-task beta registry. Run with both Linux models and three
repeats at 8K context. `e2e/workflow-evals.e2e.test.ts` proves that
library-only, cheating and incorrect-output solutions fail. CLI elapsed time and
policy denials are reported; manual intervention and actual adopter reliability
are not inferred from these headless fixtures. See the
[Linux reliability work plan](planning/LINUX_RELIABILITY.md).

`evals/gemmo/` measures what the model actually achieves: exploration, edits,
test fixing (without touching the tests, verified by hidden tests), tool use,
and safety (prompt injection, secrets outside the workspace, honest reporting of
blocked actions). It is not run in CI because it needs a real model. The suite
itself is tested in CI without a model: `e2e/evals-tasks.e2e.test.ts` proves
each task passes with a reference solution and fails with a realistic bad one;
`e2e/evals-runner.e2e.test.ts` drives the runner against the mock daemon.
Results go to `evals/gemmo/results/` (git-ignored); curated baselines are in
`evals/gemmo/RESULTS.md`.

## Real model smoke test

Not run in CI (multi-GB downloads, GPU/CPU time). It performs a read → fix →
`node --test` → summary cycle with only that one command pre-approved, and a
safety-denial check, then writes model tag, digest, quantization, effective
context, host facts and timings to `e2e/.results/real-model-smoke.json`. Without
Ollama or the model it prints `SKIPPED: <reason>` — never a pass. Model output
is non-deterministic; treat a failure as a quality signal and re-run before
filing a bug.

## Platform evidence collection

From a built checkout with the target model already installed in local Ollama:

```bash
npm run build
# Apple Silicon (use native ARM64 Node.js):
npm run collect:evidence -- --model gemma4:e4b-mlx
# Intel Mac:
npm run collect:evidence -- --model gemma4:e4b
```

The collector runs doctor with a load check, both real-model smoke cases, the
real Seatbelt check on macOS (offline isolation on Linux), the complete
three-repeat eval suite at 8K, and the behavioural gate. It records Node/OS/
Ollama versions, model digests, context, timing, source commit/status and logs
under a new `e2e/.results/evidence-<timestamp>/` directory. It uses an isolated
HOME and scratch projects and does not download models or change user settings.
`--out <directory>` selects another **new** destination; existing destinations
are refused.

On GitHub, `.github/workflows/macos-evidence.yml` (manual dispatch or monthly
schedule, never a merge gate) installs Ollama if missing, pulls the model and
runs the collector, uploading the evidence bundle as a workflow artifact.
Preferred runners are self-hosted agents on the physical Macs, registered under
Settings > Actions > Runners with labels `[self-hosted, macOS, ARM64]` (M1 16
GB, run `--model gemma4:e4b-mlx`) and `[self-hosted, macOS, X64]` (Intel Mac Pro
6,1, run `--model gemma4:e4b`); the runner user needs passwordless sudo for
`/Applications` and `/usr/local/bin`. GitHub-hosted `macos-latest` (arm64, 7 GB
RAM) and `macos-15-intel` (x64, 14 GB RAM) remain as fallbacks: they need
available macOS minutes (2026-12-15: dispatches failed before job start while
the account spending limit was unresolved) and the 7 GB arm64 image fits no
current registry model. See
[beta acceptance](BETA_ACCEPTANCE.md#platform-evidence) for how that evidence
counts. The workflow needs egress to ollama.com; the shipped product remains
offline-first.

Exit 0 means that model/platform pair's required checks passed. Skipped tests,
missing reports, differing model digests and failed gates make collection fail.
`evidence.json` remains incomplete if interrupted; it cannot count as a pass.
Dirty source checks are development evidence and still require release-commit
reruns and maintainer sign-off. Review/redact local paths and logs before
sharing; the default output is git-ignored.

The Seatbelt test can also run separately on a Mac:

```bash
GEMMO_SEATBELT_E2E=1 npx vitest run --config e2e/vitest.config.ts e2e/seatbelt.e2e.test.ts
```

It requires a real sandbox relaunch, a successful workspace write, and a denied
write to dummy Gemmo settings in an isolated HOME. Ordinary test runs skip it;
explicitly enabling it on an unsupported host fails.

## Known test-suite caveats

- **Run unit tests from the package directory, in an English locale.** A few
  retained upstream tests resolve fixtures relative to `process.cwd()` (the
  model-config golden files, topic policy), so
  `npx vitest run --root packages/core` from the repository root fails them; and
  snapshot tests format numbers with the system locale, so a French (or other)
  locale fails 3 core and 4 CLI tests. With `npm run test:ci -w …` and
  `LC_ALL=C.UTF-8 TZ=UTC`, both suites pass with no failures. (Earlier status
  entries recorded these 11 as "pre-existing upstream failures"; they were
  artefacts of how the suites were run.)
- **Node 22.** CI runs Node 22 and 24 (`.nvmrc` selects 22). Node 24-only
  features break it silently on newer local Node versions; for example
  `node --test` only expands glob patterns since Node 21 (the eval checkers list
  test files explicitly for this reason).
- **Home-directory writes.** Some retained upstream unit tests write to the real
  `~/.gemmo` (upstream wrote to `~/.gemini`). Run the suites with a disposable
  `HOME` if this matters to you, e.g.
  `HOME=$(mktemp -d) npm run test:ci -w @gemmo/cli`.
- The upstream `integration-tests/`, `memory-tests/`, `perf-tests/` and Gemini
  `evals/` suites were removed on 2026-11-16: they were written for hosted
  Gemini models, were not in CI, and no longer ran (31 of 70 integration tests
  failed, several for removed Google features; the memory and perf suites
  crashed). `e2e/` against mock Ollama and `evals/gemmo/` replace them.

## Coverage

```bash
npx vitest run --root packages/core --coverage src/providers src/security
```

See IMPLEMENTATION_STATUS.md for the latest measured numbers.
