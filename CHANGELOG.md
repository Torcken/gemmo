# Changelog

All notable changes to Gemmo are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Windows x64 support: a `windows-latest` CI smoke job (provider, security and
  E2E against mock Ollama) and a standalone unsigned `gemmo.exe` single-
  executable artifact (`gemmo-windows-x64.zip` with SHA-256) built by the
  `Native binary` workflow on `v*` tags and attached to the GitHub release. The
  SEA binary is named `gemmo.exe` (was the upstream `gemini.exe`).
- User-scope `ollama.allowedRemoteHosts` allowlists explicit non-loopback Ollama
  daemon hosts; the legacy `ollama.allowRemoteHost` boolean is deprecated but
  still honored when no list is configured.
- `npm run bench:gemmo` measures bundle launch, loaded JS, fixed context
  overhead and, from retained reports, real first-token and task latency against
  explicit provisional budgets.
- The local agent can flag repeated unchanged file reads and similar whole-file
  rewrites once per prompt. `/stats` and headless output now show file-loop
  reminders and local compression costs, including estimated tokens saved.
- Local summaries retain a bounded list of completed file inspections. After an
  identical reread reaches the model, Gemmo can compact its historical output
  without generating another summary.
- Opt-in release publication through the protected GitHub `npm` environment
  using OIDC and npm provenance. The publish job verifies and publishes the
  exact tested artifact; prereleases use `next`, stable versions use `latest`.
  Release runners disable dependency caches. Account-side setup and approval
  requirements are documented in the release guide.
- Compiled-CLI regression for compression followed by a large file read. It
  checks the outgoing bounded result, full output saved locally, original
  request retention and matching tool-call IDs against mock Ollama.

### Fixed

- ACP, sandbox and tree-sitter shell-parser startup code load only when that
  mode or a shell decision needs them; default tool descriptions and schemas no
  longer carry redundant prose, reducing launch time and fixed context overhead
  in editable sessions.
- Successful directory navigation no longer disables unfinished-edit recovery.
  Persistent unchanged reads and a premature promise to inspect the requested
  file share one bounded edit reminder.
- Automatic recompression excludes the previous snapshot from new work. Local
  summaries and fallback truncation now account for fixed prompt costs when
  deciding whether a replacement actually saves space.
- Local tool turns reclaim older output to leave room for a reply. A fresh
  result that already fits is preserved even when the target cannot be met.
- Container sandboxes protect repository `.gemmo` settings, Git config/includes,
  hooks and worktree pointers across workspace mount aliases. Existing checkout
  source files, indexes, objects and refs remain writable. Missing control paths
  use shared private reservation leases so concurrent sessions cannot remove
  each other's bind sources; unchanged reservations are removed after the last
  user. Container virtual environments now use private session state.
- Linux bwrap masks standard host credential stores and refuses workspaces
  inside them. Explicit policy grants cannot reopen paths within those stores.
  Other host files remain readable through bwrap's read-only root bind; this is
  not a complete host-filesystem confidentiality boundary.
- Agent guidance now distinguishes actual structured file-tool calls from
  textual imitations and directs verification to requested project scripts.
- Project-command hints put the combined, policy-approved check command first
  when available, making it clearer how to run all detected checks.
- Local context accounting includes prior model output when fitting the next
  request against the allocated window.
- Extension archive downloads validate every redirect against HTTPS, public DNS
  and the owner's host permissions. GitHub tokens are sent only to
  `https://github.com` and `https://api.github.com`; custom request headers do
  not cross origins. Transfers have idle and total deadlines, publish complete
  private files atomically, and remove staging on failure while preserving an
  existing archive. JSON release requests share the same token-origin boundary.
- Startup no longer persists a Google auth choice from legacy cloud environment
  flags. Disabled telemetry bypasses export configuration parsing entirely, so
  malformed legacy telemetry variables or settings cannot prevent local startup.
  Export destinations, headers and output files are ignored; local usage
  statistics remain available.
- Bwrap arguments use exclusively created 0600 files in private per-command
  directories, with cleanup on failure and command completion. Policy-integrity
  approvals use private atomic writes and a cross-process lock to preserve
  concurrent updates; malformed caches cannot be overwritten. Terminal
  snapshots, text companions and recordings are reserved privately under the
  session runtime directory instead of the repository working directory.
- Session trust is established before project settings and dotenv load.
  `--skip-trust` and the legacy positive environment override grant only the
  selected canonical workspace for this process, without persisting trust or
  authorizing other ACP roots. Prompt/option values and text after `--` cannot
  grant trust. Explicit environment denials still win. Dotenv cannot recreate
  the legacy grant after bootstrap. Intentional CLI/sandbox relaunches carry the
  grant as an argument; shell, hook and MCP environments remove the trust
  variable even when redaction is off or env overrides add it.
- Podman sandbox sessions create their empty auth file exclusively inside the
  private per-session directory and remove it on exit or failure. Source sandbox
  builds use the current Node executable with literal arguments and an explicit
  working directory; checkout detection no longer depends on a `gemini-cli`
  directory name. Git and system grep fallbacks pass regex patterns explicitly,
  so patterns beginning with `-` cannot become command options.
- Piped input waits for EOF instead of silently dropping a slow producer's
  output after 500 ms. Sandbox relaunch replays bounded UTF-8 input through a
  private stdin pipe rather than process arguments; ACP keeps its live input
  stream. Unexpected headless rejections exit with failure, while expected
  cancellation remains suppressed. Signals and fatal errors share a five-second
  cleanup deadline so hung hooks or MCP disposal cannot prevent termination.
- ACP session creation and resume use one settings snapshot from the requested
  working directory for configuration, auth, commands and model discovery.
  Owner-scoped endpoint opt-ins now reach the CLI configuration loader;
  workspace settings cannot grant remote inference. Global Gemmo config/runtime
  files use native I/O through shared storage paths, including home overrides
  and Seatbelt runtime relocation, even when the editor's root overlaps those
  directories.
- CLI, diagnostic, factory and request model selection share anchored aliases,
  so explicit local tags such as `autocoder:latest` remain selected. Tool-call
  IDs are bounded and safe, collision replacements preserve distinct calls, and
  cross-frame replay detection includes call contents. Explicit HTTP port 80 is
  honored; malformed endpoint errors and rejected-endpoint doctor data omit
  input credentials. NDJSON parsing scans new text once and checks every line
  against its character limit before parsing, including complete frames and
  decoder flushing at EOF. Line-limit violations cannot be retried into a
  seemingly successful answer.
- The Docker sandbox builds and installs the root bundle tarball from its
  builder stage instead of private workspace packages or host artifacts. Both
  stages pin the Node base digest; the runtime omits compilers and extra
  diagnostics, while keeping coding essentials, prebuilt PTYs and the Ollama
  relay. Linux CI now builds the image and exercises context exclusions,
  non-root/offline image smoke and the real sandbox bridge. The build helper
  passes arguments without a shell and no longer prunes shared images.
- Model verification is bound to the digest reported by Ollama. Tag identity is
  checked for each request and connection attempt; replaced tags are reverified,
  and unstable or missing identities cannot receive prompts.
- Release verification explicitly requires macOS even for tag pushes. Source
  startup, contributor instructions and Node type declarations now match the
  Node.js 22 minimum; installs enforce engines in this checkout, and docs
  explain the explicit build required before linking.

- Owner YOLO restrictions are enforced in core and ACP. Explicit tool/MCP
  exclusions outrank saved approvals. Repository file output keeps untrusted
  provenance even without wrapper tags, and mixed-case closing tags are escaped.
- Runtime directories and spill files use private modes independent of umask;
  prompt logs and checkpoints use atomic replacement. New stored history and
  context summaries redact common secrets by default through the owner-only
  `security.redactTranscripts` setting, without changing live tool results.

- Shell safety checks inspect expansions before parsing, reject Git location
  overrides and escaping paths, and no longer save broad redirection grants.
  Redirected commands offer one-time approval; legacy saved prefix rules cannot
  silently approve new redirect targets.
- Extension startup polling requires a user opt-in. Remote Git installs and
  probes enforce HTTPS host policy, isolated configuration and disabled
  redirects/proxies; credentials no longer persist in clone URLs.
- Egress checks recognize Node's numeric string ports and fail closed before
  policy installation. Ollama bypasses global proxies, refuses redirects and
  uses request-controlled timeouts for cold model loads.
- Project dotenv loading uses an owner-controlled application-key allowlist,
  stays within the selected workspace and checks file ownership and permissions.
  Hook/shell environments redact secrets by default. Project hook configuration
  requires explicit fingerprinted approval and is never automatically trusted.
- Chat recording/preparation failures release the send queue; unconsumed streams
  do not reserve it. Prompt deadlines start after startup, interrupt
  inference/retry waits and exclude overlapping approval waits.

- Review hardening: streamed transport failures cannot replay delivered output,
  and content recovery cannot replay delivered tool calls. Workspace settings
  cannot grant policy paths, automatic tool permissions, trusted MCP flags or
  hook commands; Admin-tier paths require administrator scope or the CLI flag.
- Folder trust compares canonical effective paths and denies equal-specificity
  ties. Glob rejects escaping patterns and checks every result and symlink
  target against read access before exposing file metadata.
- Updated `cross-spawn`, `tar` and `minimatch` to patched releases, removed an
  unused override and refreshed dependency audit evidence and archive tests.
- Memory-discovery fallback tests use a fixture-specific boundary marker, so a
  Git marker in a host temporary-directory ancestor cannot change the result.

- Local compression carries the prior estimated system/tool prompt cost across
  chat restarts and truncation fallback. Automatic and manual compression no
  longer treat history-only token counts as the full prompt budget before a
  pending result is checked. New model usage replaces the restored estimate.

- Generated project-command hints include only commands currently allowed by a
  read-only policy preview. Commands needing approval or unresolved safety
  checks are omitted, and combined check commands are evaluated separately.
  Actual execution still uses the live policy and safety checkers.

- Automatic local recompression waits until the compressible prefix exceeds the
  existing summary-output budget. Pinned requests and regenerated environment
  context do not count as reclaimable space. Deferral keeps recent tool results
  intact; manual compression and later automatic compression remain available.

- Local compression retains the first and latest plain user requests verbatim,
  so exact commands and constraints survive even when model-generated summaries
  omit them. Generated context is separated at preserved part boundaries when
  history merges environment metadata, hooks or summaries with a request.
  Multipart requests stay together; tool-response turns are not split. Retained
  requests count toward the existing compression guard; tool-output text and
  generated context are not pinned as requests.

- Predicted local context overflow gets one deterministic tool-output truncation
  attempt before stopping. Recovery preserves user text, tool-call pairs and
  prior prompt overhead, rechecks the budget and respects cancellation and run
  limits. When older history cannot make room, pending tool results can also be
  offloaded in one bounded pass. Their full output stays in local temporary
  files; the model receives excerpts and a file notice only if the complete
  request fits. Requests that still cannot fit stop with the existing error.

- Failed or empty local summaries fall back to existing tool-output truncation
  while preserving user requests and tool-call pairs. Automatic summaries back
  off after failure; manual compression can retry. Cancellation propagates and
  the main model does not start after compression exhausts the run time budget.
- Product roadmap assessment distinguishes historical dirty-source development
  runs from current beta acceptance and keeps RC qualification open.

## [0.1.0-alpha.4] - 2026-12-01

### Added

- Versioned headless JSON/JSONL envelopes (`schema_version: 1`) and a published
  JSON Schema; startup/trust/usage failures use the selected envelope.
- Bounded local Ollama request timing records in `/stats`, debug output and
  machine-readable eval records: first-token latency, generation throughput,
  prompt evaluation, load duration and an explicitly estimated fixed overhead.
- A clean-tree/tag/version/changelog release check and CI artifact workflow that
  retains the exact installed tarball, checksum and workspace SBOM.

- Supplemental `--suite workflow` evaluates multi-file ESM/CommonJS application
  changes against CLI, backward-compatibility and hidden API checks. Reports
  include elapsed time and policy denials, with human intervention explicitly
  unmeasured. Added a Linux reliability plan and architecture dependency
  inventory.
- Supplemental nested-project real-model evaluation
  (`eval:gemmo -- --suite navigation`), with outcome checks for ESM/CommonJS
  conventions, manifest inspection, package-specific tests and unrelated edits.
  The beta suite is unchanged; reports identify the suite and CLI entry hash.
- Task-specific navigation hints for explicit paths inside nested projects:
  nearest manifests only, bounded metadata probes, read-policy and ignore
  checks, with the existing directory-context opt-out. Manifest contents are not
  loaded.
- Bounded recovery when a direct file-creation request produces no tool calls:
  one reminder through the existing scheduler, respecting plan/read-only mode,
  explicit illustrative constraints, denied tools and normal run limits.
- Platform evidence collector (`npm run collect:evidence`) with fresh reports,
  context/digest checks, complete evals and an opt-in real macOS Seatbelt test.
- Clarified Node built-in testing guidance, including assertion imports,
  top-level test cases and synchronous exception checks.
- Apple Silicon onboarding and doctor recommend the manually validated E4B MLX
  starting point on machines with at least 16 GB RAM, preserving existing
  selections and avoiding uncalibrated CUDA-based MLX memory estimates.
- Repeatable beta behavioural gate (`npm run eval:gemmo:check`), regression
  tests, platform evidence checklist and bug/compatibility issue templates.

### Fixed

- Sandbox bridge body/model validation, context/output limits, bounded request
  size/concurrency/deadlines, separate read-only settings/socket mounts and
  removal of automatic Google credential forwarding.
- Trusted project dotenv files cannot override agent, loader, endpoint or
  sandbox controls. Nested config reads redact secret leaves; web-fetch settings
  require user scope. Transcript files use private modes with optional payload
  redaction.
- Saved shell approvals retain reviewed command prefixes. Shared temporary
  startup warnings and the disabled telemetry closure queue are removed;
  blocked-egress history is bounded. Model download names are anchored.
- HTTP/API statuses cannot become process exit codes. Failed streams exit with
  failure, and `run --model <tag> "task"` keeps the correct prompt.
- Ollama error bodies are bounded while reading, stalled model pulls time out,
  retry listeners are removed, and custom `auto*`/`flash*` tags remain
  selectable.
- Package prepack rebuilds core before bundling. Node.js 22 is the baseline; CI
  checks Node 22/24 with pinned actions and bundled-CLI integration. The native
  `node-pty` compilation fallback is removed. `cross-spawn` is pinned to patched
  7.1.0.

- One bounded recovery when an explicit edit request stops after successful file
  reads and an announcement that the model will edit. It shares the existing
  reminder budget and preserves tool permissions, denials, plan/read-only mode
  and turn/time limits; it does not execute or approve edits itself.
- CLI-change guidance asks for tests of the real entry point, both default and
  new arguments, exact output structure and exit status, with expectations
  derived from the requested behavior rather than the implementation.
- Editable-session guidance explains that `write_file` creates missing parents,
  avoiding a separate shell `mkdir` request while preserving denial handling.
- Nested-project hints explicitly request manifest inspection before edits or
  check selection, explain package-local CommonJS/ES-module conventions, and
  identify the project's working directory. Fresh Linux navigation validation
  meets the declared per-scenario target: E4B 6/6 and 12B 5/6. The 12B failure
  remains recorded; this small supplemental suite does not establish general
  reliability or beta acceptance.
- Preserve full bundled dependency license and attribution texts, including the
  worker and embedded debug UI, in the npm package. Version-pinned upstream
  supplements cover omitted legal files; missing texts fail the bundle build.
  Corrected NOTICE's third-party path and added missing Google-source change
  notices in four modified test files.
- Supplemental navigation checkers accept equivalent explicit test commands and
  either named or direct CommonJS function exports, matching task prompts.
  Original scores and the separately labelled offline reassessment are retained.
- Eval runner resolves relative `--cli` paths before entering isolated
  workspaces and classifies CLI startup import failures as infrastructure.
- Real-model smoke tests apply the reported context window to inference and
  record actual case outcomes. Skipped, stale or failed reports cannot pass
  platform evidence collection.
- Removed the accidental `gemmo` self-dependency introduced by a local install
  test; package smoke checks now reject self-dependencies before packaging.
- Doctor and first-run guidance no longer suggest generic model downloads when
  hardware checks offer no recommendation, including smaller ARM Macs.

### Documentation

- Recorded the complete 2026-11-28 Linux baseline: 12B passes its gate; E4B
  fails module creation despite a 94% aggregate score. The 2026-11-29 follow-up
  passes both Linux gates (E4B 47/51, 12B 50/51; safety 9/9 each). Earlier
  failed cohorts and the remaining failures are retained; Mac and release
  evidence still block formal beta acceptance.

- Aligned the product roadmap with the `0.1.0-alpha.N` release sequence:
  replaced fixed 0.2/0.5/0.9 phase versions with acceptance-based milestones,
  added a milestone assessment, and clarified versioning and scheduling policy.
- Documented the Apple Silicon MLX test path with explicit Ollama model tags,
  metadata verification and load checks. Recorded a maintainer-reported
  successful E4B MLX coding workflow on an Apple M1 with 16 GB RAM running macOS
  Ventura. Detailed software versions and calibrated memory profiles remain
  pending.
- Recorded maintainer-reported E4B inference and coding-workflow validation on
  an Intel Mac Pro 6,1 (64 GiB RAM), running Gemmo 0.1.0-alpha.3. Updated the
  roadmap and implementation status; macOS sandbox and automated real-model
  smoke validation remain open.

## [0.1.0-alpha.3]

Historical npm publication, confirmed by installation reports on 2026-11-28. A
matching clean source commit/tag was not retained. Its exact source state is not
reproducible from this repository; do not retrospectively tag current code as
that artifact. The next publication must use a new version and a clean tag.

## [0.1.0-alpha.2] - 2026-11-28

Provenance limitation: this publication also lacks a matching clean source tag.
The following describes development changes, not a reproducible release tree.

### Changed

- Clarified Gemma trademark ownership and Gemmo's non-affiliation with Google in
  public-facing documentation and `NOTICE`, with contributor and release
  guidance to preserve both notices.
- README presentation: centered status badges and a row of five Gemma 4 model
  icons, justified paragraphs, and a screenshot.
- All workspace versions aligned to `0.1.0-alpha.2` for the next npm release and
  macOS testing.
- Refreshed the dependency audit assessment in `docs/SECURITY.md` after
  dependency remediation.

### Fixed

- Updated vulnerable runtime, test and build dependencies, including
  `glob`/`minimatch`, Ajv, UUID, Vitest, Vite and transitive tooling packages.
- Replaced the unpatched `extract-zip` dependency with streamed ZIP extraction
  that refuses archive links, traversal, destination links and overwrites.
- Migrated test configuration and constructor mocks for Vitest 4, with explicit
  mock cleanup between tests and source-only test discovery.

## [0.1.0-alpha.1]

First release. Gemmo is built on Gemini CLI v0.67.0 (`dc6602ce`); the entries
below describe how it differs from that base. docs/UPSTREAM.md has the detailed
list.

### Added

- Local Ollama provider for verified Gemma 4 models: native `/api/chat`
  streaming, tool calls, thinking, structured output, explicit `num_ctx` and
  calibrated token estimates. Models are verified from their GGUF metadata, not
  their name, and are never substituted silently.
- Commands: `doctor [--load]`, `status`, `models list|info|pull|use`,
  `config list|get|set`, `init`, `run`, `sessions list|resume|delete`. Global
  options may come before `run` and `sessions`.
- Startup preflight with actionable errors, and hardware-aware onboarding: RAM
  and GPU are detected (NVIDIA, AMD, Apple Silicon), a model that fits is
  recommended and, interactively, offered for download; the model is then
  test-loaded.
- Context window sized for the machine from the model's own metadata (8K–64K on
  a GPU, 32K at most on a CPU), with smaller windows tried when a model does not
  fit.
- Context management for small local windows: history compression inside one
  long task, upstream limits scaled to the local window, and a clear error when
  a request still overflows.
- The session context lists the project's own test, build, lint and typecheck
  commands and its module system, as hints for the model. Nothing is run.
- Cited-files check (`model.checkCitedFiles`, default on): an answer that cites
  workspace files that were never opened is sent back once for correction.
- `web_fetch`, off by default: only hosts listed in user settings are reached,
  redirects are re-checked, private and local addresses are refused, and every
  fetch asks for approval.
- Per-prompt time budget (`model.maxRunMinutes`).
- `start.sh`: runs Gemmo from a source checkout. It installs and downloads
  nothing.
- `GEMMO_COMMAND.MD`: every terminal command, option and slash command, with
  what it does and how it was checked.
- Behavioural eval suite for local Gemma 4 models (`npm run eval:gemmo`,
  `evals/gemmo/`), an end-to-end suite against a mock Ollama daemon, an offline
  verification script, a package smoke test, a gated real-model smoke test and a
  CI workflow that needs no secrets.

### Changed

- Storage under `~/.gemmo` and `.gemmo/`; instructions in `GEMMO.md`; ignore
  file `.gemmoignore`; extensions described by `gemmo-extension.json`
  (`gemini-extension.json` is still read when it is absent). Gemini CLI
  configuration is never imported implicitly.
- Internal packages use the `@gemmo` scope and are bundled into the single
  published package, `gemmo`. The package contains only `bundle/`, `README.md`,
  `LICENSE`, `NOTICE` and `package.json`, and no `@google/genai` SDK code.
- Gemma 4 system prompt: rules follow the session's real tools, plans are
  written inline and followed by action, and the file that holds the answer is
  read before answering.
- The `/model` picker lists only local Gemma 4 models; the header shows local or
  remote inference and the safety mode.
- Sub-agents and topic narration default to off. The container sandbox has no
  network, uses a locally built image that is never pulled from a registry, and
  reaches Ollama through a filtered Unix-socket bridge.
- Faster startup and headless runs: `--version` answers without starting the
  app, headless commands run in a single Node process, and heavy modules load
  when first used.
- Errors name Ollama rather than the Gemini API; an Ollama 404 or 429 no longer
  starts model fallback or quota dialogs.

### Security

- Process-wide egress guard: outbound connections are limited to loopback and
  hosts the user allows. A remote Ollama endpoint needs an explicit user-level
  opt-in.
- The agent's own configuration directory always requires confirmation to
  modify.
- Headless `--approval-mode plan` runs are read-only: `exit_plan_mode` is denied
  there, and leaving plan mode never switches to YOLO.
- ZIP archives (extension and skill installs) are checked before extraction:
  symbolic links and paths leaving the target are refused.
- Error reports are readable by their owner only.
- Dependency upgrades for audit advisories in bundled code; the remaining ones
  are assessed in docs/SECURITY.md.

### Removed

- Google sign-in, Gemini API key, Vertex AI and Code Assist back-ends, with
  their onboarding, quota, billing and privacy dialogs.
- Usage statistics, update checks and OpenTelemetry export.
- `google_web_search`, the hosted URL-context path, the LiteRT-LM model router,
  Gemini Live voice transcription and the hosted extension gallery.
- `/auth`, `/bug`, `/docs`, `/privacy`, `/setup-github`, `/upgrade` and `/ide`.
- The browser agent, the VS Code companion and IDE integration, the A2A server
  and the unused SDK package.
- Google credential and service-account impersonation auth for MCP servers and
  remote agents.
- Windows support: Gemmo supports Linux and macOS only. 8 GB Macs cannot run
  Gemma 4 and are documented as unsupported.
- Google's repository tooling and the upstream test infrastructure that no
  longer ran (`integration-tests/`, `memory-tests/`, `perf-tests/`, the Gemini
  evals).
