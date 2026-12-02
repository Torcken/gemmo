# Review remediation

Execution record for `REVIEW_byCLAUDE.MD`, 2026-12-01. The review was
source-only. The source snapshot also includes the earlier uncommitted alpha
work. This pass implements the next-alpha hardening tranche and prepares
`0.1.0-alpha.4`. It does **not** close the production/beta review. No prompt
tuning or broad real-model evaluation was performed; historical dirty-tree
cohorts remain development evidence.

## Implemented for alpha.4

| Review area           | Delivered                                                                                                                                                                        | Verification                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 4.1 bridge            | Verify and pin the session model; strict JSON validation; pin context, cap generation, drop keep-alive; 8 MiB bodies, four requests, idle/absolute deadlines                     | Mock bridge regression suite, including malformed bodies, alternate models, concurrency and socket modes |
| 4.1 container         | Separate writable state from read-only settings/socket mounts; remove automatic Google credentials                                                                               | Sandbox command/mount tests; live Docker/Podman rerun still needed                                       |
| 4.2 environment       | Project dotenv files, including `.gemmo/.env`, cannot set Gemmo/Ollama/sandbox/Node controls or loader/search-path variables                                                     | Real-file and existing settings regressions; user shell values preserved                                 |
| 4.3 state             | Directories `0700`, transcripts `0600`, tighten legacy permissions; optional `GEMMO_REDACT_TRANSCRIPTS=1`; recursive secret-leaf redaction; doctor checks all group/other access | Recording, config and diagnostics tests; plaintext/retention limits documented                           |
| 4.4 policy            | Persist reviewed shell command prefixes instead of root executables; display approval scope; user-only web-fetch writes; bounded blocked-connection history; strict pull names   | Shell, policy, egress, command and download-name tests                                                   |
| 4.4 dead paths        | Delete shared temporary warning-file ingestion; remove production test-environment trust bypass                                                                                  | Compiled-CLI planted-warning/trust checks and config tests                                               |
| 7.2 telemetry         | Disabled telemetry drops callbacks instead of retaining an unbounded queue                                                                                                       | SDK regressions; local UI stats remain available                                                         |
| 7.1 contract          | Option-aware `run`; bounded exit codes; failed streams fail the process; versioned JSON/JSONL, shipped schema; startup/trust/usage envelopes                                     | Formatter/schema, CLI unit and compiled/installed CLI tests                                              |
| 5.1 measurements      | Bounded local per-request TTFT, generation throughput, load/prompt/generation durations, token counts and estimated system/tool overhead; `/stats`, debug and eval JSON          | Provider regression checks units, content exclusion and record bounds                                    |
| 5.5 / 5.7 correctness | Use `read_file` in edit errors; anchor internal aliases; bounded HTTP error reads; pull idle watchdog; retry-listener cleanup; conservative token calibration                    | Provider/edit/agent-loop regressions                                                                     |
| 7.2 test state        | Private temporary `GEMMO_HOME` per suite; fixtures use the primary home override; locale/timezone fixed                                                                          | Core and CLI suites; explicit negative Git fixtures tolerate host temp-root metadata                     |
| 9 supply chain        | Remove Google registry override and native PTY compilation fallback; patched cross-spawn 7.1.0; Node 22 baseline and 22/24 CI                                                    | Build, type/lint/format, launcher/script tests, lock check, full and production audits                   |
| 3 / 9 packaging       | Fresh core before bundle; normal prepack lifecycle; installed tarball integration; clean tree/tag/workspace/lock/changelog guard; retained tarball/checksum/SBOM workflow        | Package smoke installs and runs all offline integration tests against the exact artifact                 |
| 10 docs               | Separate current status from dated journal; correct stale version/ZIP/platform wording, broken blockquotes and justified Markdown paragraphs                                     | Formatting checks and source review                                                                      |

## Verification record

Linux x64, Node.js 22.22.2. The full core suite passes 7,924 tests with 56
existing skips. The full CLI suite passes 7,312 tests with four existing skips.
Build, type checks, formatting, lint and lockfile validation pass. Script tests
pass 32; launcher tests pass 17. The alpha.4 installed package passes 159
offline integration tests with four opt-in skips. Full and production dependency
audits report zero known vulnerabilities on 2026-12-01. These checks do not
replace new real-model or live container validation.

## Remaining work before beta

- **Release (3):** retain historical alpha.2/alpha.3 provenance gaps; validate
  the clean local tag's final artifact. npm provenance needs a trusted
  publishing identity; the artifact workflow deliberately leaves publication to
  the maintainer. Do not invent historical source tags or mirror backup refs.
- **Security (4):** replace remote-host boolean opt-in with a user host list;
  propagate the guard into forked Node processes. UDP/direct DNS and approved
  children remain outside its current TCP boundary. Test real container mounts.
- **Measurement/context (5.1–5.4):** measure actual fixed overhead in doctor;
  validate Ollama cache-hit counters, count probable cache misses, establish
  overhead/latency budgets and hash the complete eval artifact. Then budget
  tools/rules, move language guidance into project profiles, stabilize the
  system prefix, defer auxiliary calls, preserve original/latest requests across
  all context paths and scale read/grep/output reserves. Local summarizer errors
  and empty summaries now fall back to tool-output truncation with
  automatic-summary backoff; cancellation and run time limits still apply.
  Predicted overflow in the default local-history path now gets one
  deterministic tool-output truncation attempt, preserving prior prompt overhead
  and pending requests. If it cannot fit, it still stops. Local summaries now
  retain the first/latest plain user requests verbatim to preserve exact
  commands and constraints across repeated compression; intermediate requests
  still depend on the summary. Automatic local recompression now defers when the
  compressible prefix is no larger than the existing summary-output budget,
  excluding pinned requests and regenerated environment context. Raw tool
  results then remain available instead of being rewritten for little gain;
  manual compression still works. Managed-history rendering and
  provider-reported overflow are unchanged. The displayed fixed-overhead value
  is an estimate, not the requested measured benchmark.
- **Task reliability (5.5–5.7):** lean todos, structural multilingual recovery,
  unique fuzzy edits/candidate lines, per-prompt tool budgets, sampling/seed
  controls, verified explicit-port handling and one aggregate retry deadline.
- **Independent evidence (6):** at least 30 frozen held-out tasks across
  languages and pinned real repositories, ten repeats, meaningful safety tool
  attempts, known-bad checker tests, complete sampling/hardware/artifact
  metadata and latency budgets. The current 17 development tasks are not
  independent evidence. The checker now refuses dirty/unknown source provenance.
- **Operability (7):** complete error-kind/early-failure coverage and missing
  kill/resume/concurrent-session/approval/large-output/non-UTF-8 tests; block
  unintended unit-test sockets; local redacted doctor bundle; per-session locks,
  global retention sweep, measured CPU spill and model-specific tested daemon
  minimums.
- **Architecture/supply chain (8–9):** measure test time and bundle footprint
  before deleting telemetry/routing/auth/voice/IDE/ACP/SEA paths; centralize
  model profiles. Finish Docker digest/locked-dependency cleanup,
  vendored-ripgrep checksum/removal and override ownership review. macOS push
  coverage remains deferred under the Linux priority; configured CI is not a
  completed hosted run.

The existing `AGENTS.md` is preserved as previously requested; its Node 20 and
prepare-hook notes predate this migration. Current runtime/build commands are in
`package.json`, `.nvmrc` and `CONTRIBUTING.md`.

## Source history

The alpha.4 snapshot records the previous uncommitted alpha work together with
these changes. The repository placeholder (`origin/main`, cached commit
`d7b65718c605af7dac5143ce2e9fc49d88ed5138`) can be retained as a merge parent
using the current Apache-2.0 tree, preserving both histories for a normal push.
No remote history replacement is required. The stale `capricorn` remote is
removed locally; upstream attribution and private backup refs are retained. The
local `v0.1.0-alpha.4` tag and clean-source tarball check identify this
snapshot. npm publication and pushing remain maintainer actions.
