# Changelog

All notable changes to Gemmo are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0-alpha.1] - Unreleased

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
