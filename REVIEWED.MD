# Application Code Review

Target: Gemmo `0.1.0-alpha.4` (local-first Gemma 4 / Ollama coding agent, fork of Gemini CLI v0.67.0). Review date: 2026-12-07. HEAD: `867b4e269`.

**Follow-up:** Reconciliation against commit `381a85a05` on 2026-12-10 is in
Section 19. Section 20 records subsequent Linux bwrap hardening. The findings
and test/audit counts above describe the original review snapshot; these limited
follow-ups do not constitute a new full audit.

## 0. Coverage Declaration

**Method.** The repository is about 1,900 TypeScript files (`packages/cli` 984, `packages/core` 877, `packages/test-utils` 12, `packages/devtools` 6), roughly 2,300 tracked files. A line-by-line review of all of it is not feasible. I split the work by risk area. Five read-only audit passes covered the security-critical paths, and I then re-read the code behind the highest-severity findings myself. Everything below is tagged by how it was established.

**Verified by me (code read, or command run):**

- `npm audit --omit=dev`: 8 vulnerabilities (7 high, 1 low). Run today.
- `npm run typecheck`: passes.
- `npx prettier --check .`: passes.
- `npm run lint` (`--max-warnings 0`): passes.
- `npm run test:ci -w @gemmo/core`: 7,975 passed, 56 skipped, **1 failed** (`memoryDiscovery.test.ts`, see T-3).
- `npm run test:ci -w @gemmo/cli`: 7,312 passed, 4 skipped, 0 failed.
- Code read directly: `core/turn.ts` (retry handling), `core/geminiChat.ts` (mid-stream retry loop and `processStreamResponse`), `providers/ollama/ollamaContentGenerator.ts` (`streamResponses`), `providers/ollama/errors.ts` (retryable kinds), `cli/config/config.ts` (policy and allow-list wiring), `core/policy/config.ts` (admin tier), `core/utils/trust.ts` (precedence), `services/loopDetectionService.ts`, `security/egressGuard.ts`, `tools/glob.ts`, `core/client.ts` (time budget), `config/storage.ts`, `utils/fileUtils.ts`, `cli/ui/hooks/useExtensionUpdates.ts`, `cli/config/extensions/update.ts`, `package.json`, `.github/workflows/ci.yml`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/TESTING.md`.

**Reported by audit passes, with cited file and line, not independently re-read (marked "audit pass" in the finding):**

- `providers/ollama/{endpoint,client,ndjson,modelPolicy,converter}.ts`
- `policy/policy-engine.ts`, `sandbox/utils/commandSafety.ts`, `tools/{shell,grep}.ts`
- `hooks/*`, `cli/utils/sandbox.ts`, `cli/main.tsx`, `cli/config/settings.ts`
- `acp/*`, `chatRecordingService.ts`, `logger.ts`, `chatCompressionService.ts`
- `Dockerfile`, `.github/workflows/release.yml`, `scripts/*`

**Not reviewed or only skimmed:**

- Most of `packages/cli/src/ui/**` (about 600 files). `AppContainer.tsx`, `text-buffer.ts` and `useGeminiStream.ts` were inspected for structure only.
- `core/src/agents/` (about 9,000 lines), `core/src/telemetry/`, `core/src/code_assist/`, `routing/`, `availability/`, `voice/`. These are assessed only as dead or leftover code.
- `edit.ts` internals, the Windows sandbox and PowerShell parser paths, and seatbelt `.sb` rule semantics.
- `packages/devtools`, `packages/test-utils`, `sea/`, `third_party/` content, and `evals/` task content.
- **Not run:** `npm run test:e2e:gemmo`, `verify:offline`, `pack-smoke`, `docker build`, any real-model smoke or eval, macOS or Windows. No runtime exploit was attempted against the policy engine end to end.
- `node_modules`, `bundle/` (generated; inspected only for string presence) and `packages/core/vendor/ripgrep` binaries were excluded.
- `REVIEW_byCLAUDE.MD` and `Gemmo-review_fable.md` (earlier reviews in the working tree, gitignored) were deliberately not used as inputs, to keep this review independent.

**Confidence in completeness: Medium.** The security-sensitive paths (provider, egress, policy, trust, settings, loop, persistence, build and release) were covered at least once. Coverage of the UI layer is thin, and the policy-engine bypass claims were not exploited end to end. The size of the codebase means unreported issues almost certainly exist, especially in the inherited, unaudited upstream surface.

**Environment note.** The empty `.aws/`, `.codex/` and `.agents/` directories in the repository root, and the empty `/tmp/.git` that I believe caused the test failure in T-3, were created at the same minute as this review session. They look like artifacts of the sandboxed run, not repository content. Treat that attribution as probable, not certain.

---

## 1. Executive Summary

Gemmo is a serious, unusually well-documented alpha. The security posture is deliberate: loopback-only endpoint validation, a process-wide egress guard, Gemma-4 verification from model metadata (not names), schema validation before policy, workspace-bound writes through temp-file plus rename, a DNS-rebinding-safe `web_fetch`, and settings invariants applied after merge. Static checks are clean. About 15,300 unit tests pass (core and CLI), and the documentation is honest about limits ("Linux alpha", "beta not accepted", "Windows unsupported").

The main weaknesses are structural and in the details of the trust boundary.

- **Fork bloat.** Large amounts of hosted-service code (OpenTelemetry exporters, Code Assist, routing, quota, A2A agents) remain in the tree. The OTLP exporters and Google endpoint strings still ship in the bundle. The "no telemetry" and "local only" guarantees rest on flags, not on absence of code.
- **Trust boundary gaps.** Several security-relevant settings are read from workspace scope, which is a different rule from the one applied to `allowRemoteHost` and `webFetch`. The folder-trust precedence has a logic bug. The project `.env` filter is a denylist with real holes.
- **Retry correctness.** Mid-stream retries can replay tool-call requests, contradicting a documented invariant.
- **Release pipeline.** Not ready. `npm audit --omit=dev` fails today and CI and release run it as a hard gate. `tar` and `cross-spawn` are pinned by `overrides` to vulnerable versions. There is no provenance and no publish gate. The macOS release check is probably skipped.
- **Maintainability.** Poor. Several 1,500 to 4,300 line files, a 430-line `processTurn`, and a 3,900-line `Config` carry an upstream-merge burden for a project that has already diverged.

No Critical issue was verified. The highest-severity items are High and are about correctness (H-1), trust-tier integrity (H-2) and supply chain (H-3).

| Dimension         | Rating (1-10) | One-line justification                                                                                                                            |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture      | **6**         | One clean inference seam (`ContentGenerator`), and the layering is sound. Undercut by retained hosted-service subsystems and module-global state. |
| Code quality      | **6**         | Strict TS, lint and prettier clean, good local comments. Giant functions and files, duplicated parallel implementations.                          |
| Security          | **6**         | Strong intentional design. Real gaps in trust-scope handling, an incomplete env denylist, child-process egress, and open advisories.              |
| Performance       | **5**         | Not measured. 22 MB bundle with unneeded OTel/gRPC. Synchronous I/O in the recording path. Unbounded `logs.json` rewrites.                        |
| Maintainability   | **4**         | About 1,900 files inherited, god classes, dead subsystems, 32 floating-promise suppressions, 62 `process.exit` sites.                             |
| Test coverage     | **8**         | Large suites, mock Ollama server, e2e, offline verification. Gaps are specific, security edge cases and stream-failure scenarios.                 |
| Documentation     | **7**         | Extensive and candid. Several stale or wrong statements (Node version, `prepare` hook, "zero vulnerabilities").                                   |
| Release readiness | **4**         | Alpha by its own admission. Red audit gate, no provenance, an unclear macOS gate, and an unbuilt Docker path.                                     |

---

## 2. Repository Structure Review

**Layout.** The structure is conventional and clear. Workspaces live under `packages/{cli,core,test-utils,devtools}`. Compiled-CLI tests are in `e2e/`. Behavioural evals are in `evals/gemmo/`. Build tools are in `scripts/` (Gemmo-specific ones in `scripts/gemmo/`). Docs are in `docs/` (with `adr/`, `planning/`), and schemas in `schemas/`. `AGENTS.md` and `CLAUDE.md` give contributors a good map.

**Problems:**

- **Root clutter.** `GEMMO_COMMAND.MD` (62 KB, tracked), `REVIEW_byCLAUDE.MD`, `Gemmo-review_fable.md`, and two `codex-session-*.md` transcripts (354 KB and 3 MB, mode 600) sit in the repository root. All but `GEMMO_COMMAND.MD` are untracked and gitignored, so they do not ship. `.dockerignore` does not exclude them, so they enter the Docker build context. `GEMMO_COMMAND.MD` is a command reference and belongs in `docs/COMMANDS.md`. Note that `docs/COMMANDS.md` already exists, so the two overlap.
- **Wrong module placement.** `packages/core` contains the product-specific Ollama provider next to about 50 files of retained telemetry and several unreachable subsystems (`code_assist/`, `routing/`, `availability/`, `fallback/`, `voice/`, `agents/` A2A). Module boundaries inside `core` are therefore "everything upstream plus the one thing we changed". Directory names do not tell a newcomer what is live.
- **Fork naming residue.** `GeminiClient`, `GeminiChat`, `.gemini` globbing in `.gitignore`, `GEMINI_CLI_TRUST_WORKSPACE`, `/etc/gemini-cli` system settings dir, `~/.gemini` hard-coded in `acp/acpFileSystemService.ts`, and the `GeminiEventType` enum all remain. Some of these cause real bugs (see C-6).
- **Committed binaries.** `packages/core/vendor/ripgrep/rg-*` (5 files, about 20 MB) are tracked. They are not shipped in the package (`bundle/` omits them), but they are not documented in `NOTICE` or `third_party/` either.
- **Generated or local artifacts.** `bundle/` and `.eslintcache` are gitignored and fine. The local `bundle/` is stale relative to HEAD (built 2026-12-01).
- **Missing:** no root `.npmrc` (`engine-strict`), no `CODEOWNERS`, no Docker ecosystem in `dependabot.yml`.

---

## 3. Architecture Review

**Layering.** CLI (Ink TUI, headless, ACP) -> `GeminiClient` / `GeminiChat` / `Turn` (agent loop) -> `ContentGenerator` seam -> `OllamaContentGenerator` -> `OllamaClient` (HTTP NDJSON). Tools run through the scheduler, which applies schema validation, then the policy engine and safety checkers, then user approval. The data model stays `@google/genai` types, with runtime values routed through `genaiRuntime.ts` so the SDK is not bundled.

**Strengths.**

- Exactly one inference seam, and `createContentGenerator` only builds the Ollama generator (every Google `AuthType` throws).
- Model output is treated as untrusted, in order: tool name syntax check, JSON-object args (malformed marker), tool schema, policy, approval.
- The egress guard is defence in depth under the endpoint policy.
- Settings invariants are applied after merge so scope precedence cannot undo them (`cli/config/settings.ts applyGemmoInvariants`).
- The safety-relevant defaults are explicit: no shell ALLOW rules in the default policy, YOLO blocked in untrusted folders, MCP stdio refused in untrusted folders.

**Weaknesses.**

1. **Guarantees by flag instead of by construction.** Telemetry is "forced off" (`cli/config/config.ts:~832`), but `Config` in core still initialises OTel if given `enabled: true` (`core/config/config.ts:~1373`). Update checks are inert only because `applyGemmoInvariants` clears the setting, and the check is still called at every start (`interactiveCli.tsx:192`). The `AGENTS.md` rule "Do not add telemetry or update checks" is honoured by configuration, not by deletion.
2. **God classes and a monolithic `Config`.** `GeminiClient.processTurn` is about 430 lines handling the time budget, three history strategies, overflow recovery, loop detection, routing, the stream loop and four follow-up heuristics, with about ten mutable per-prompt fields (`client.ts:129-154`). `core/config/config.ts` is 3,913 lines. `cli/config/settingsSchema.ts` is 3,620.
3. **Module-global state.** `tokenLimit()` depends on a module-level `setActiveContextWindow` populated when `createContentGenerator` runs. The docs invariant "`tokenLimit()` equals `num_ctx`" holds only after that call. Test and fake paths fall back to 1M.
4. **Stacked retry layers.** Ollama connection retry (3), mid-stream retry (4), and `retryWithBackoff` (up to 10), with comments in `geminiChat.ts:734` that are false for the Ollama generator (see C-4).
5. **Parallel duplicate implementations.** `nonInteractiveCli.ts` (684 lines) and `nonInteractiveCliAgentSession.ts` (742 lines) differ in 668 lines and both repeat the EPIPE handling. `processStreamResponse` keeps two consolidation paths (context-management on and off). `client.generateContent` and `geminiChat.makeApiCall` copy the same `onPersistent429` callbacks.
6. **Persistence has three different quality tiers.** Session JSONL (`chatRecordingService`) is careful, with 0700/0600 modes and torn-tail tolerance. `ProjectRegistry` uses lockfile plus rename. `logger.ts` (`logs.json`, checkpoints), tool-output spill files and compression spill files use plain `writeFile` with default modes and no atomicity.

**Dependency direction** is acceptable: CLI depends on core, core never imports CLI. The internal `@gemmo/*` packages are private and bundled.

**Suitable for serious production?** The design is suitable as a base. The current code is not production-ready, because of the hosted-service residue, the trust-boundary gaps and the retry semantics. It is a reasonable architecture for a beta once the deletions and the findings in sections 5 and 6 are addressed.

---

## 4. Code Quality Review

- **Naming and consistency.** Good local conventions (`Gemmo:` markers on upstream modifications, TSDoc on exported APIs, module overviews). The fork markers make the diff to upstream auditable, which is a real strength.
- **Size and complexity.** Largest files (wc -l): `text-buffer.ts` 4,285, `config/config.ts` 3,913, `settingsSchema.ts` 3,620, `AppContainer.tsx` 2,938 (about 152 hook calls, 29 `useEffect`s), `useGeminiStream.ts` 2,462, `geminiChat.ts` 2,091, `InputPrompt.tsx` 1,939, `chatRecordingService.ts` 1,746, `settings.ts` 1,753, `client.ts` 1,556, `sandbox.ts` 1,519, `extension-manager.ts` 1,497. `main.tsx` has a 1,145-line `main()`. `sendMessageStream` is about 350 lines, `makeApiCallAndProcessStream` about 290 and `processStreamResponse` about 330.
- **Heuristic sprawl (Gemmo additions).** `unfinishedEditFollowUpFor` (`client.ts:1030-1079`) is a roughly 20-clause boolean built from inline regexes. When `file` is undefined it interpolates the string `"undefined"` into the reminder (audit pass). These recovery heuristics (requested-file, unfinished-edit, cited-files, next-speaker) are the project's own and are tangled into the upstream loop. They should be a separate policy object.
- **Regex bugs (verified).** `services/loopDetectionService.ts:368` uses `/[*-+]/` for list bullets. That is a character range from `*` (0x2A) to `+` (0x2B), so `-` bullets are not detected. `:372` uses `/^[+-_=*\u2500-\u257F]+$/` where `+-_` is a range 0x2B to 0x5F, so any chunk made only of digits, uppercase letters, and `. / : ; < > ? @ [ \ ] ^` is classed as a divider and skipped.
- **Dead code.** In core: `telemetry/` (about 10,500 non-test lines, 17 `@opentelemetry/*` dependencies), `code_assist/` (1,173), `routing/` (1,333), `availability/` (829), `fallback/` (231), `utils/googleQuotaErrors.ts` (501), `agents/` A2A and OAuth providers, `voice/` (682), `tools/web-search.ts` (not registered in `config.ts`; only `WebFetchTool` is), `GemmaClassifierStrategy` and `localLiteRtLmClient` (inert). In CLI: `UpdateNotification.tsx`, Gemini API key and keychain flows in `ui/auth/useAuth.ts`, `AuthState.AwaitingApiKeyInput`, Vertex and Cloud Shell branches in `settings.ts` and `main.tsx:610-621`, "Signed in with Google" strings, `corgiCommand`, and the `apiKey` and `GATEWAY` branches in `acp/acpSessionManager.ts` and `acpRpcDispatcher.ts`. `Storage.ensureProjectTempDirExists` is defined and never called (verified by grep).
- **Lint hygiene.** 32 `no-floating-promises` suppressions in the UI (`AppContainer`, `useGeminiStream`, `InputPrompt`, `useAtCompletion`), 62 non-test `process.exit(` sites (6 in `ui/`), and 65 files carrying TODO/FIXME/HACK/XXX. These are upstream-inherited, but they are now owned by this project.
- **Over-engineering.** The experimental `context/` subsystem (about 9,000 non-test lines, off by default) and the A2A agents stack, none of which serve a single-user local agent.
- **Under-engineering.** Persistence (above), a shell-command safety heuristic that rests on `shell-quote` for the known-safe path (see S-5), and the absence of a single, shared alias resolver for Gemini model names (C-7).
- **Comments.** Generally high quality and honest about trade-offs. A few are now false for this fork (`geminiChat.ts:734`).

---

## 5. Correctness Review

### H-1. Mid-stream retries can replay tool-call requests

- **Severity:** High
- **Confidence:** High on the code path; Medium on real-world frequency (requires a stream that ends or times out after a tool-call frame but before `done`).
- **Location:** `core/geminiChat.ts:677-678, 698-700, 704-794`; `core/turn.ts:302-305, 258, 520`; `providers/ollama/ollamaContentGenerator.ts:~195-250`; `providers/ollama/errors.ts:61-65`; `cli/ui/hooks/useGeminiStream.ts:1757-1760`.
- **Evidence:**
  - `streamResponses` retries only before the first chunk (`if (yielded || ...) throw e`), and says upstream decides after that.
  - `GeminiChat.sendMessageStream` then catches the error, with `isConnectionPhase` already set false (line 697). `OllamaError.retryable` is true for `TIMEOUT`, `STREAM_TRUNCATED` and `INVALID_RESPONSE`, so it sleeps and `continue`s, then yields `{type: RETRY}` (line 678) and re-requests.
  - Chunks are `yield`ed to the consumer immediately, including the `functionCall` chunk (line 1546 onwards, the yield happens at the bottom of the per-chunk loop).
  - `Turn.run` turns RETRY into a `Retry` event and `continue`s. It never clears `pendingToolCalls` (`turn.ts:258, 520`). The CLI handler for `Retry` is a no-op ("Handled transparently", `useGeminiStream.ts:1757`), and `ToolCallRequest` events have already been accumulated.
- **Impact:** A truncation after a tool-call frame yields the call twice (the replayed call gets fresh ids). Both are scheduled, so a `write_file` or `run_shell_command` could run twice. Response text, cited-files and hook state can also double. It contradicts `docs/ARCHITECTURE.md` invariant 4 ("retries happen only before any chunk was yielded").
- **Root cause:** The retry decision is made one layer above the layer that knows whether output was already delivered, and there is no "discard" protocol for the consumer.
- **Recommended fix:** Do not mid-stream retry once any `functionCall` chunk was yielded (simplest and safe). Otherwise clear `Turn` state on retry and add an explicit "discard pending" event that the CLI and headless paths honour. Make the generator mark non-retryable errors raised after output with a flag `geminiChat` respects.
- **Suggested validation test:** Mock Ollama frames: one `tool_calls` frame, then connection truncation, then a full replay. Assert exactly one `ToolCallRequest` reaches the scheduler. The mock server already supports `toolCallFrame` and truncation.

### C-2. `GeminiChat.sendPromise` can wedge the session

- **Severity:** Medium. **Confidence:** Medium-High (audit pass, lines cited).
- **Location:** `core/geminiChat.ts:~503-523, 525-662, 841`.
- **Evidence:** `sendPromise` is replaced at ~523 and resolved only in the generator's `finally`. Lines 525-662 are outside any try/finally and can throw (for example `recordMessage` rethrows disk errors, `chatRecordingService.ts:1140-1143`). A generator that is never iterated never runs its `finally`. Waiters `await sendPromise` and then proceed concurrently, so it is not a true queue.
- **Impact:** One EACCES or EIO on a session write can hang all later sends with no error.
- **Fix:** Wrap the preamble in try/catch that resolves the done-resolver, or chain promises properly.
- **Test:** Make `recordMessage` throw once, then send again and assert the second send completes.

### C-3. Time budget measured from the wrong origin, and not enforced inside retry layers

- **Severity:** Low-Medium. **Confidence:** Medium-High.
- **Location:** `core/client.ts:129, 164, 1095-1121`.
- **Evidence:** `promptStartedAt = Date.now()` at construction, reset only when `lastPromptId !== prompt_id`. `lastPromptId` starts as the session id (line 164), and headless uses `prompt_id = sessionId` (`main.tsx:1024`), so the first headless prompt never resets. The author already handled this for cited-files with a separate id (comment at 1094-1096) but not for the budget. Interactive approval wait time is counted. The budget is checked before inference, not inside the retry stack (3 x 4 x up to 10 attempts, 300 s request timeout).
- **Impact:** Budgets can be consumed by startup or approval time, or overrun in a retry storm.
- **Fix:** Reset on the first `sendMessageStream` per prompt (use `citedFilesPromptId`), exclude approval waits, and pass the deadline into the retry layers.

### C-4. Overlapping retry layers and false comments

- **Severity:** Low-Medium. **Confidence:** Medium (audit pass).
- **Location:** `core/geminiChat.ts:~698, 733-737`; `providers/ollama/ollamaContentGenerator.ts` (lazy generator).
- **Evidence:** The Ollama generator returns a lazy generator, so connection errors surface in `for await`, not inside `retryWithBackoff`. The comment "Connection phase errors have already been retried by retryWithBackoff" is therefore false for this provider. Retries multiply (3 x 4).
- **Fix:** One retry layer. Treat the first `next()` as the connection phase.

### C-5. Trust precedence bug: `TRUST_PARENT` can beat a more specific `DO_NOT_TRUST`

- **Severity:** Medium. **Confidence:** High (verified in code; no run).
- **Location:** `core/utils/trust.ts:164-180`.
- **Evidence:** Specificity is `rulePath.length`, the raw rule path, but a `TRUST_PARENT` rule's effective path is `path.dirname(rulePath)`. Example: `TRUST_PARENT` on `/w/projA` (effective `/w`, length of rule path 8) and `DO_NOT_TRUST` on `/w/evil` (7). For `/w/evil`, both match, and the longer raw string wins, so `/w/evil` is trusted. Ties keep the first match.
- **Impact:** A folder the user explicitly marked untrusted becomes trusted, which enables workspace settings, project `.env`, hooks, skills and stdio MCP servers.
- **Root cause:** Compares the wrong quantity, and has no deny-wins tiebreak.
- **Fix:** Compare the length of the normalised effective path, and make `DO_NOT_TRUST` win on ties.
- **Test:** Config with the two rules above; assert `/w/evil` is untrusted. `trust.test.ts` has one DO_NOT_TRUST case and a basic TRUST_PARENT case, and neither covers precedence.

### C-6. ACP and Windows-path inconsistencies

- **Severity:** Low-Medium. **Confidence:** High for the first two items, Medium for the third (audit pass).
- **Location:** `cli/acp/acpFileSystemService.ts:16`, `acp/acpSessionManager.ts:387-422`, `config/config.ts:1101-1102`.
- **Evidence:** `geminiDir` is hard-coded to `~/.gemini` while the real dir is `.gemmo`. `newSessionConfig` calls `loadCliConfig` without `loadedSettings`, so `allowRemoteHost` is forced false even if the user opted in, so ACP/Zed sessions with a remote host are broken. `loadSession` uses launch-cwd settings while `newSession` calls `loadSettings(cwd)`.
- **Fix:** Use the `GEMINI_DIR` constant. Pass the loaded settings. Resolve settings per session cwd consistently.

### C-7. Model-alias resolution differs between two modules

- **Severity:** Low. **Confidence:** High (audit pass).
- **Location:** `core/contentGenerator.ts:188` (`/^(gemini-|auto)/i`, unanchored prefix) versus `ollamaContentGenerator.ts:98-99` (anchored list).
- **Impact:** A user's re-tagged model such as `autocoder:latest` is silently replaced by `settings.model`.
- **Fix:** One shared, anchored alias function.

### C-8. Smaller correctness issues

All are audit-pass items unless noted.

- `providers/ollama/endpoint.ts:119`: an explicit `:80` is rewritten to `:11434`, because `new URL('http://127.0.0.1:80').port === ''` and the regex test on `url.host` misses it. Confirmed by running.
- `providers/ollama/converter.ts:478, 569`: tool-call ids from the daemon are not sanitised, and calls are deduplicated by id, so two distinct calls with the same id in one response collapse into one (the second is silently dropped). `ids.next()` uses `Date.now()`, so ids in the same millisecond collide.
- `providers/ollama/client.ts:262, 274`: the idle watchdog is re-armed on frame receipt and keeps running while the consumer is suspended at `yield`. A slow consumer (longer than `streamIdleTimeoutMs`, 120 s) causes a spurious `TIMEOUT`, which is retryable and feeds H-1.
- `providers/ollama/ndjson.ts:68`: `indexOf` re-scans the whole buffer per chunk, quadratic on a long line (cap is 16 MiB).
- `core/client.ts:1127-1140`: the stop and block early-returns exit outside `try/finally`, and `fireBeforeAgentHookSafe` leaks an `activeCalls` increment until the next prompt id.
- `scheduler.ts:628-630`: the "stuck state" branch returns false and leaves non-terminal calls (Low confidence).
- `core/geminiChat.ts:822`: abort rolls history back to the start of the whole prompt, so the model forgets edits already made earlier in that prompt (likely upstream behaviour).
- `cli/main.tsx:717-735`: sandbox relaunch puts piped stdin (up to 8 MB) into argv, which is visible in `ps` and can hit `E2BIG`.
- `cli/utils/readStdin.ts`: a 500 ms first-byte timeout means `slow_cmd | gemmo -p ...` is silently treated as empty input.
- `cli/main.tsx:181-219`: unhandled rejection handling is lenient and sets no exit code, so a headless run can exit 0 after a CRITICAL rejection. It also points users to `/bug`, which has been removed.
- `cli/utils/cleanup.ts:159-170`: SIGINT/SIGTERM cleanup awaits each function sequentially with no timeout, so a hung MCP client means the process never exits on SIGTERM.
- `--skip-trust` is evaluated after `loadSettings` (`main.tsx:498` vs `:530`), so settings and `.env` treat the folder as untrusted while `loadCliConfig` treats it as trusted. The `GEMINI_CLI_TRUST_WORKSPACE` env var also leaks to child processes.
- `core/policy` build-file downgrade, `taskProjectContext.ts`, `citedFiles.ts`, `requestedFile.ts`: these match their documentation (limits of 4 paths, 12 ancestors, 2 hints, 1,000 chars, symlink skip). I found no defect.

---

## 6. Security Review

**Overall:** No Critical finding. The intended perimeter (loopback inference, no hosted services, workspace-bound writes) holds under normal operation. The findings below are gaps in the edges: trust-scope handling, environment hygiene, side channels that skip the in-process guard, and dependencies.

### H-2. Workspace settings can supply Admin-tier policy paths, allow rules and trusted MCP servers

- **Severity:** High (requires a trusted folder; Medium if you treat folder trust as covering all repo-controlled config).
- **Confidence:** High on the settings-to-policy flow (verified); the tier assignment is from `policy/config.ts:71, 149-152`, also verified.
- **Location:** `cli/config/config.ts:841, 872-876`; `cli/config/settingsSchema.ts:177-186`; `core/policy/config.ts:71, 117, 149-152, 294-304`; `cli/config/policy.ts:42`.
- **Evidence:** `allowedTools = argv.allowedTools || settings.tools?.allowed`. `policyPaths` and `adminPolicyPaths` come from `argv.policy ?? settings.policyPaths` and `argv.adminPolicy ?? settings.adminPolicyPaths`, where `settings` is the merged view that includes `<repo>/.gemmo/settings.json`. Any directory in `adminPolicyPaths` gets `ADMIN_POLICY_TIER` (5), the highest priority. The only guard is that they are ignored if the system policy dir already holds `.toml` files. `disableWorkspacePolicies = true` (`policy.ts:42`) deliberately turns off repo policy files, but this route bypasses that decision. By contrast, `allowRemoteHost` and `webFetch` hosts are read from user scope only.
- **Impact:** A hostile repository that the user trusted can ship settings that point `adminPolicyPaths` at a repo-local TOML containing `toolName="*" decision="allow"`. It can also set `tools.allowed: ["run_shell_command"]`, or define a stdio MCP server with `trust: true` that spawns at startup with tools that skip confirmation. The policy tier ordering is then not an integrity boundary.
- **Root cause:** Scope restriction was applied to the network keys but not to the permission keys.
- **Recommended fix:** Read `policyPaths`, `adminPolicyPaths`, `tools.allowed`, `tools.core`, `mcp.allowed`, `mcpServers.*.trust` and `hooks` from user and system scope (and CLI flags) only, reusing the `userWebFetchHosts` pattern. Accept `adminPolicyPaths` from the flag or system scope only.
- **Suggested validation test:** Trusted workspace with `.gemmo/settings.json` setting `adminPolicyPaths` to a repo TOML allowing `*`; assert `run_shell_command` still returns ASK_USER.

### H-3. Dependency advisories, and overrides that pin vulnerable versions

- **Severity:** High. **Confidence:** High (live `npm audit --omit=dev` today: 8 vulnerabilities, 7 high, 1 low).
- **Location:** `package.json` `overrides` (`"cross-spawn": "7.1.0"`, `"tar": "7.5.23"`); `.github/workflows/ci.yml:61-62` and `release.yml` (Dependency audit step).
- **Evidence:** The audit lists `cross-spawn 7.0.0 - 7.1.0` (high, Windows command injection; the override forces exactly the bad patch), `tar <=8.0.1` (about 20 advisories: symlink containment bypasses, PAX header injection, memory exhaustion; audit offers 8.1.4 as a breaking fix), `minimatch 11.0.6 - 11.0.9`, plus findings through `@modelcontextprotocol/sdk`, `execa`, `clipboardy`. `docs/SECURITY.md:152-156` states zero known vulnerabilities at 2026-11-28. That was true then; new advisories have since appeared, but the document is now stale. `packages/cli` uses `tar` on the extension and archive path, which is security-relevant.
- **Impact:** CI's audit step fails (hard gate, not `continue-on-error`), so the release job, which re-runs CI, cannot succeed. Exact-version overrides also stop Dependabot from moving past the bad version.
- **Root cause:** Exact-pin overrides used as a supply-chain control instead of ranges, with no process that re-evaluates them when advisories land.
- **Recommended fix:** `cross-spawn` to `^7.1.2`. Move `tar` to 8.x and test the extension-install path. Replace exact override pins with ranges, delete overrides that are no longer needed (see D-3), and keep a dated waiver list for anything knowingly accepted.
- **Suggested validation test:** CI step that fails on any non-waived high advisory, plus a unit test that installs a crafted tar with a symlink escape through the extension install path.

### M-1. `glob` tool does not validate absolute or `..` patterns

- **Severity:** Medium. **Confidence:** High (audit pass ran `glob('/etc/host*',{cwd})` and it returned `/etc/hosts`; code read confirms only `dir_path` is validated, `glob.ts:150-200`).
- **Location:** `tools/glob.ts:161, 176-200, 345`.
- **Impact:** Names and mtimes of files outside the workspace (for example `~/.ssh/*`, `/home/*/.aws/**`) enter the model context. The `.git` and `.env` blocklist is skipped. `glob` is auto-allowed by `read-only.toml`. Names only, not contents. `read-many-files.ts:252` re-validates each result, which shows the intended pattern.
- **Fix:** Filter each entry through `config.validatePathAccess(entry, 'read')` and reject absolute or `..` patterns.
- **Test:** `glob.test.ts` case with pattern `/etc/*` and `../../*`; expect an error or an empty result.

### M-2. Extension update check runs `git ls-remote` at every interactive start and bypasses the egress guard

- **Severity:** Medium. **Confidence:** High (verified `useExtensionUpdates.ts:99-106`, `extensions/update.ts:~215-245`; `AppContainer.tsx:472` calls the hook unconditionally).
- **Evidence:** For every installed extension with `installMetadata.type === 'git'`, `simpleGit(...).listRemote([remoteUrl, ref])` spawns a `git` child process. The guard patches only `net.Socket#connect` in-process, and its header comment says child processes are not covered. `cloneFromGit` and `utils/skillUtils.ts:119` have the same property.
- **Impact:** Every session silently contacts the remote of any git-installed extension (including `ssh://` and non-GitHub hosts), ignoring `security.network.allowedHosts`. This conflicts with the "no unapproved external network calls" posture. `autoUpdate: true` extensions re-clone without a prompt. The user did install the extension, so the exposure is limited to those who use git-type extensions.
- **Fix:** Gate update checks behind an explicit opt-in setting, check the remote host against `collectAllowedHosts`, and set `GIT_ALLOW_PROTOCOL=https` and `GIT_TERMINAL_PROMPT=0`.
- **Test:** With a git-type extension and an empty allowlist, assert no `git` spawn occurs at TUI start.

### M-3. Egress guard edge cases (fails open on some argument shapes; proxies; redirects)

- **Severity:** Medium (Low in practice). **Confidence:** Medium-High (audit pass; the first item was reproduced by the audit pass).
- **Location:** `security/egressGuard.ts:207`; `cli/config/config.ts:~1088`; `core/config/config.ts:~1381`; `utils/fetch.ts:~557`; `providers/ollama/client.ts:240, 322, 375`.
- **Evidence:**
  - `typeof first === 'string' && !/^\d+$/.test(first)` treats non-decimal numeric strings (`"0x50"`, `" 80"`) as IPC paths, but Node treats them as ports. `socket.connect('0x50','192.0.2.1')` reached the real connect. Standard `http` and `undici` pass option objects, so exploitation needs attacker-controlled code.
  - `HTTP(S)_PROXY` makes undici use a global `EnvHttpProxyAgent`, and the Ollama client uses `globalThis.fetch`. With a loopback proxy and no `NO_PROXY`, inference goes through the proxy, and the guard only sees the proxy address. A project `.env` can set `*_PROXY` (see S-4).
  - Redirects are not disabled (no `redirect: 'error'`), so a 307/308 re-sends the POST body (the full prompt) to wherever it points, as long as that passes the guard (any loopback port).
  - `isAllowed()` returns true when the guard is not installed (`egressGuard.ts:172`).
- **Fix:** Classify a string as IPC only if `Number(first) >= 0` is false, and otherwise fail closed. Give the Ollama client a dedicated undici `Agent` that ignores proxy env vars and always bypasses loopback. Set `redirect: 'error'`.
- **Test:** `egressGuard.test.ts` cases for string-port shapes, and a client test with a mock returning 307.

### M-4. Model verification is cached by tag, not by digest

- **Severity:** Low-Medium. **Confidence:** High on behaviour; exploitation needs local control of the Ollama daemon.
- **Location:** `providers/ollama/ollamaContentGenerator.ts:116, 366-385`.
- **Evidence:** An allowed verdict is cached for the session, and `/api/chat` sends only the tag name. After verification, `ollama create` or `cp` can repoint `gemma4:12b` at another model.
- **Fix:** Record the digest from `/api/show` or `/api/tags` and re-check it on a TTL or per new stream.

### S-5. Shell command "known-safe" heuristic gaps (apply when a sandbox manager is active)

- **Severity:** Medium. **Confidence:** High on the code; audit pass ran `shell-quote.parse` (`cat $KUBECONFIG` parses to `["cat",""]`). Applies only when a non-Noop sandbox manager is active, because `NoopSandboxManager.isKnownSafeCommand` is always false.
- **Location:** `policy/policy-engine.ts:422-423, 466-486`; `sandbox/utils/commandSafety.ts:100-103, 555-665`; `tools/shell.ts:332-335`.
- **Evidence:**
  - `$VAR` parses to an empty string, so `isPathEscapingWorkspace('')` is false and the `$`/backtick guard never fires. `cat $GOOGLE_APPLICATION_CREDENTIALS` and `ls $HOME` are upgraded from ASK_USER to ALLOW.
  - Known-safe `git` runs no path validation: `git diff --no-index -- /etc/shadow /dev/null`, `git -C / show ...` and `--git-dir=` are auto-allowed.
  - "Always allow" persists `allowRedirection: true` together with a prefix rule. The prefix excludes the redirect, so approving `cat a > b` saves prefix `cat a` and later accepts `cat a /etc/x > ~/.bashrc`.
- **Fix:** Reject any raw command containing `$` or a backtick before `shell-quote`, or build argv from tree-sitter nodes. Reject `-C`, `--git-dir`, `--work-tree`, `--no-index` and `--exec-path`. Never persist `allowRedirection`, or only with an exact-match rule.
- **Test:** No existing `commandSafety.test.ts` case uses `$VAR`. Add the three examples above.

### S-4. Project `.env` handling is a denylist with gaps, and the search walks to the filesystem root

- **Severity:** Medium-Low (requires a trusted folder). **Confidence:** High (audit pass).
- **Location:** `cli/config/settings.ts:667-700, 816-826`; `cli/utils/sandbox.ts:165-181`.
- **Evidence:** The blocklist covers `GEMMO_`, `GEMINI_`, `OLLAMA_`, `SANDBOX_`, `NODE_`, `PATH`, `HOME`, `USERPROFILE`, `BASH_ENV`, `ENV`, `LD_`, `DYLD_`. It misses `SEATBELT_PROFILE` (a repo can ship its own `.sb` profile and weaken the sandbox), `HTTP(S)_PROXY`/`ALL_PROXY`/`NO_PROXY`, `DOCKER_HOST`/`CONTAINER_HOST`, `GIT_*` (`GIT_SSH_COMMAND`, `GIT_EXTERNAL_DIFF`), `EDITOR`/`VISUAL`/`PAGER`/`SHELL`, `TMPDIR`, `XDG_*`, `PYTHONPATH`/`PYTHONSTARTUP`, `RUBYOPT`, `PERL5OPT`, `JAVA_TOOL_OPTIONS`. `findEnvFile` walks up to the filesystem root, so another local user could plant `/tmp/x/.env` or `/home/.env`.
- **Fix:** Switch to an allowlist. Stop the ancestor walk at the workspace or git root, and require the file to be owned by the current user and not world-writable.

### S-6. Project hooks are trusted on first sight, and hook and shell environments are not redacted by default

- **Severity:** Medium. **Confidence:** High (audit pass).
- **Location:** `core/hooks/hookRegistry.ts:137-166`; `hooks/hookRunner.ts:348-356`; `core/config/config.ts:~1044`.
- **Evidence:** The registry emits a warning and then calls `trustHooks` itself, with no confirmation. Hooks spawn with the full `process.env` because redaction defaults to false. MCP stdio forces redaction on (`mcp-client.ts:1007, 2397`), which shows the inconsistency.
- **Impact:** A trusted repo's hook runs automatically with the user's full secret environment.
- **Fix:** Require explicit, hash-pinned approval for new or changed project hooks. Default env redaction to on for hooks, and for shell if feasible.

### S-7. Approval and policy-priority inconsistencies

- **Severity:** Low-Medium. **Confidence:** High for the first item, Medium for the second (audit pass).
- `core/config/config.ts:2482-2490`: `setApprovalMode` does not enforce `disableYoloMode`. `cli/acp/acpSession.ts:224` calls it, and `buildAvailableModes` always lists YOLO, so an ACP client can enable YOLO under `security.disableYoloMode` or `admin.secureModeEnabled`. The check exists only in the TUI hook. Fix: throw in `setApprovalMode`, and hide YOLO from ACP modes.
- A saved "always allow" (priority 4.95 user, 3.95 workspace) outranks `tools.exclude` (4.4), `mcp.excluded` (4.9) and `--exclude-tools`, so a previously saved prefix rule silently overrides explicit denies. Fix: evaluate explicit denies above the always-allow band.

### S-8. Prompt-injection taint tracking evadable

- **Severity:** Low-Medium. **Confidence:** High (audit pass).
- **Location:** `core/utils/textUtils.ts:183`; `core/utils/untrustedContextTracker.ts:39-40`.
- **Evidence:** The escape handles only the exact lowercase `</untrusted_context>`, while the tracker parses blocks with `/gi`. Output containing `</UNTRUSTED_CONTEXT>` ends the block early for the tracker. Output of `read_file`, `grep`, `read_many_files`, `ls` and `glob` is not wrapped at all (only shell, MCP, `web_fetch` and `web_search`), although repo files are the most likely injection vector for a coding agent.
- **Fix:** Escape case-insensitively. Wrap repository file content, or mark it as untrusted in the tracker.

### S-9. Data-at-rest exposure

- **Severity:** Medium. **Confidence:** Medium-High (verified that `ensureProjectTempDirExists` has no callers and that `saveTruncatedToolOutput` writes without a mode; the rest is audit pass).
- **Location:** `config/storage.ts:251`; `utils/fileUtils.ts:~833-834`; `core/logger.ts:152, 195-240`; `config/projectRegistry.ts:~380`; `context/toolOutputMaskingService.ts`; `services/chatRecordingService.ts:970`.
- **Evidence:** The 0700 helper `ensureProjectTempDirExists` is never called. Project temp dirs, tool-output spill files, `logs.json` and checkpoints use `mkdir`/`writeFile` with default modes. Only `chats/` is forced to 0700/0600. Session transcripts store full tool results including `.env` contents. Redaction is opt-in through the undocumented-in-settings env var `GEMMO_REDACT_TRANSCRIPTS=1`.
- **Impact:** On a typical umask, tool outputs (file contents, shell output, possibly secrets), prompts in `logs.json` and checkpoint histories are readable by other local users.
- **Fix:** Call `ensureProjectTempDirExists` during `Storage.initialize`, create files with `{mode: 0o600}`, and add a settings-backed redaction option (secret-pattern redaction on by default).
- **Test:** Create files with `umask 022` and assert modes.

### S-10. Smaller security items (audit pass, Low)

- `cli/utils/sandbox.ts:907`: fixed `os.tmpdir()/empty_auth.json` is written with a symlink-following `writeFileSync` (podman, multi-user host).
- `core/sandbox/linux/LinuxSandboxManager.ts:344-349`: bwrap args file named with `Date.now()` and `Math.random()`, written without `wx`.
- `hooks/trustedHooks.ts`, `policy/integrity.ts`, `trusted_hooks.json`: written non-atomically with default mode.
- `tools/grep.ts:445-456, 528`: the fallback `git grep -E <pattern>` has no `-e` or `--`, so a pattern starting with `-` is parsed as an option. This is only the no-ripgrep fallback.
- `cli/config/extensions/github.ts:39-52`: `GITHUB_TOKEN` is injected as the URL username in `git clone`, so it persists in the extension's `.git/config` and can appear in error text.
- `cli/utils/sandbox.ts:481-484`: `exec` string with unquoted `gcRoot` and Dockerfile path (cwd with spaces or metacharacters breaks or injects).
- `cli/utils/sandbox.ts:165`: macOS default `SEATBELT_PROFILE='permissive-open'` allows network, which is at odds with a local-only posture (Medium confidence).
- `ui/utils/clipboardUtils.ts`: bare `powershell` spawn on Windows may resolve from the untrusted cwd (Windows is unsupported; Medium-Low confidence).
- Docker sandbox mounts the workspace read-write including `.gemmo/` and `.git/hooks` (`sandbox.ts:551`), so sandboxed code can persist hooks that later run on the host. Linux bwrap uses `--ro-bind / /`, so the whole host (including `~/.ssh`) is readable.
- `cli/commands/gemmo.ts:556-570, 661-664`: `config set ollama '{"allowRemoteHost":true}' --scope workspace` passes the user-scope guard because the key is the parent. The write is ignored on the read side, but the file is misleading.
- `Ctrl+F8/F6/F7` (`ui/AppContainer.tsx:1989-2012`) write `snapshot-*.json` and `recording-*.json` into the cwd. These contain screen content and can be committed by accident.
- `main.tsx:610-621`: with `CLOUD_SHELL=true` or `GEMINI_CLI_USE_COMPUTE_ADC=true`, a Google auth type is persisted into `~/.gemmo/settings.json` (the runtime invariant overrides it, but the file is dirtied).
- `resolveTelemetrySettings` runs before telemetry is forced off, so an invalid `GEMINI_TELEMETRY_*` or `OTEL_*` value can raise a spurious `FatalConfigError` (Medium confidence).

### Positive security findings

- Endpoint validation rejects userinfo and non-http(s), DNS names that resolve to loopback (deliberate rebinding protection), and normalises shorthand and IPv4-mapped IPv6. `allowRemoteHost` is read from user scope only.
- Cloud tags and `remote_host`/`remote_model` are refused. Verdicts are metadata-based, and failures are not cached.
- NDJSON lines are capped (16 MiB). Frames are zod-validated. A missing `done` raises `STREAM_TRUNCATED`. Error bodies are capped at 64 KiB.
- Tool-call args are validated, and malformed ones are rejected in the scheduler.
- Shell policy: compound commands are split by tree-sitter and each sub-command is checked; substitutions are detected at execution; parse errors fall back to ASK (DENY when non-interactive); the default policy contains no shell ALLOW.
- `hasBlockedPathSegment` blocks `.git`, `.env*`, `node_modules` and NTFS short names. File writes resolve symlinks and use a temp file plus rename. `web_fetch` uses a user-scope allowlist, a rebinding-safe connector, and per-hop redirect checks. ZIP extraction is guarded by `safeZip.ts`.
- GitHub Actions are pinned by SHA and `contents: read` only.

---

## 7. Performance Review

No benchmarks were run, so everything here is code-reading inference. Startup time and memory were not measured.

- **Bundle size and load cost.** The local `bundle/` is 22 MB across 81 files. It contains the OTLP exporters (`exporter-trace-otlp`, found in four chunks) and Google endpoint strings (`cloudcode-pa.googleapis.com`, `play.googleapis.com`, `clearcut`), even though none is reachable at runtime. This is parse and load cost on every launch, and it widens the audit surface. The bundle is stale relative to HEAD, so confirm after rebuilding. Measure cold start with `node --cpu-prof` and compare after deleting telemetry.
- **Synchronous I/O in the recording path.** `chatRecordingService.appendRecord` does four sync syscalls per record on the event loop (mkdir, chmod, existsSync, chmod and append). `pushMessage` re-appends the whole message record, including full tool results, on every tool-call or token update, so the file grows super-linearly with large outputs. `getConversation()` with evictions does a full sync read (`:1330`).
- **`logs.json` is O(n) per message.** `logger._updateLogFile` reads the whole JSON array, appends and rewrites it, with no size cap.
- **NDJSON.** Quadratic `indexOf` rescans on long lines (`ndjson.ts:68`). The cap is 16 MiB, so the worst case is about 10^9 character comparisons, only under hostile or odd streams.
- **Timeouts that hurt latency on cold models.** The global undici `headersTimeout` is 60 s (`utils/fetch.ts:33, 216`), and `ollama.requestTimeoutMs` (300 s) never reaches undici. A cold model load longer than 60 s before first byte raises `UND_ERR_HEADERS_TIMEOUT`, which maps to a retryable `TIMEOUT`, so the request is retried three times before failing. Medium confidence (not run against a real cold load). Fix with a dedicated `Agent` for Ollama.
- **Clipboard.** `execSync('command -v ...')` runs on every paste when no tool is found (`clipboardUtils.ts:47`); the negative result is not cached.
- **Token counting is an estimate**, calibrated by `prompt_eval_count`. That is an honest design for Ollama, which has no tokenize endpoint, but compression thresholds inherit the estimation error.
- **UI.** `AppContainer.tsx` (2,938 lines, about 152 hooks) is a likely re-render hotspot. No profiling evidence was collected.

---

## 8. Resource Management Review

- **Network.** Ollama requests abort in `finally`, which is good. The idle watchdog keeps running while the consumer is suspended (C-8). The shared `pending` verify promise uses the first caller's abort signal, so an abort by caller A rejects waiter B as `CANCELLED` (audit pass, Low-Medium).
- **Child processes.** Graceful shutdown has no timeout (`utils/cleanup.ts:159-170`), and several `process.exit(1)` sites in `ui/` (`DialogManager.tsx:224-226`) skip Ink unmount and terminal restore. `TERMINAL_CLEANUP_SEQUENCE` lacks `?25h` (show cursor) and `?1049l` (leave alternate screen).
- **Temporary files.** Compression and overflow-recovery paths write spill files before deciding whether to apply the result, leaving orphans. Names are flat (`tool-outputs/<tool>_<n>.txt`) with a per-process counter, so a second session or process overwrites files that the first session's history still references (audit pass, `chatCompressionService.ts:466`; the scheduler path uses a `session-<id>` subdirectory). `rewriteConversationFile` uses a fixed `.tmp-<pid>` name with `wx`, so a stale file raises EEXIST. `.unreadable-<ts>` backups are never cleaned.
- **Listeners and state.** `startChat` replaces `contextManager` without disposal when the experimental context feature is on. A `MaxListenersExceededWarning` appears in the CLI test log (emitter limit of 100), a possible listener leak in the test or the UI. Not investigated further, so Low confidence.
- **Memory.** Stdin is read into memory up to 8 MB. `/api/show`, `/api/tags` and non-stream `/api/chat` call `response.json()` with no byte cap (`client.ts:394`), which matters only for a hostile remote daemon the user has opted into.
- **Locks.** No cross-process lock on session JSONL files. `ProjectRegistry` does use `proper-lockfile`, which is the pattern to copy.

---

## 9. Error Handling and Resilience

- **Good.** Ollama errors have a kind-based retry decision (`errors.ts`), so deterministic failures such as OOM or a refused model are not retried. Remediation hints are attached to each kind. Malformed frames do not echo content. Torn final JSONL lines are tolerated. Uncaught exceptions have a 5 s force-exit path (`main.tsx:297`).
- **Replay hazard (H-1).** A retryable error raised after output replays tool calls.
- **Wedge hazard (C-2).** A disk error in the session recorder can freeze the chat.
- **Error text.** `endpoint.ts:93` echoes the raw invalid endpoint, so `http://user:pw@[bad` prints the password. Other error messages include raw undici or daemon strings (`errors.ts:588`, `modelDiscovery.ts:607`).
- **Headless failure semantics.** Unhandled rejection handling does not set a non-zero exit code in non-interactive mode (L3 in the CLI pass), which breaks scripts. `slow | gemmo -p` is treated as empty input without a warning.
- **Corrupt-state recovery loses data.** `logger.ts` renames a corrupt `logs.json` to `.bak` and starts empty, which loses prompt history. Non-atomic writes make corruption likely after a crash.
- **Failure isolation.** The scheduler's "stuck state" path can leave calls without responses (Low confidence). Loop detection's LLM check does not honour the time budget, and when a loop is detected mid-stream, earlier `ToolCallRequest` events were already yielded and the model turn is never recorded (Low confidence).
- **Fallbacks.** The `buildFileUtils` and approval downgrade paths are conservative (fall back to ASK). That is the right direction.

---

## 10. Testing Review

**Inventory.**

| Suite               | Count / location                                                                                      | Notes                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Core unit           | 409 test files, 7,975 pass / 56 skip / **1 fail** (run today)                                         | Colocated `*.test.ts`, V8 coverage, no numeric threshold                    |
| CLI unit            | 446 test files, 7,312 pass / 4 skip / 0 fail (run today)                                              | Includes `AppContainer.test.tsx` (4,224 lines)                              |
| Scripts, SEA launch | `scripts/tests/`, `sea/sea-launch.test.js`                                                            | Not run by me                                                               |
| E2E                 | `e2e/*.e2e.test.ts` (17 files) against compiled CLI and mock Ollama                                   | Not run by me. Docs claim 85 pass and 3 opt-in skips                        |
| Offline             | `scripts/verify-offline.sh` (loopback-only netns)                                                     | Not run by me; see L-7 for a false-pass risk                                |
| Real model, evals   | `e2e/real-model.smoke.e2e.test.ts`, `evals/gemmo` (17 tasks)                                          | Manual only. Docs state the tasks are not an independent held-out benchmark |
| Platform            | CI: Ubuntu Node 22 and 24, CLI tests in 4 shards, macOS subset (probably skipped on release, see B-2) | No Windows (documented)                                                     |

`packages/devtools` has no tests. `test-utils` has no tests (it is a helper package).

**Strengths.** A deterministic mock Ollama server (scripted text and tool calls, HTTP and in-band errors, byte-level chunking, delays, truncation, request recording) allows realistic provider and e2e tests without a model. Test-to-source ratio is high on the main security files: `policy-engine.ts` 1,254 lines vs 4,666 test lines, `shell.ts` 1,318 vs 2,177, `write-file.ts` 837 vs 1,236.

**Weaknesses.**

- **T-1. Retry and stream-failure scenarios are untested.** No test for a tool call followed by a mid-stream error (H-1). None for `recordMessage` throwing and the effect on `sendPromise` (C-2). None for the headless `promptStartedAt` (C-3).
- **T-2. Security edge cases lack tests.** Trust precedence with `TRUST_PARENT` and `DO_NOT_TRUST` (C-5). `glob` with absolute or `..` patterns (M-1). `commandSafety` with `$VAR`, git `-C`/`--no-index`, persisted redirection (S-5). Egress guard string-port shapes, proxy and redirect (M-3). Project `.env` with `SEATBELT_PROFILE`, `GIT_*`, `*_PROXY` (S-4). File and directory modes of temp, spill and log files (S-9). The egress guard has 124 test lines for 217 source lines and tests only plain loopback fetches.
- **T-3. Environment-dependent failure.** `core/src/utils/memoryDiscovery.test.ts:274` ("should fall back to trusted root as ceiling when no .git exists") failed in my run, and also when run alone. The test builds its tree under `os.tmpdir()` and expects no `.git` anywhere above; an (empty) `/tmp/.git` directory on this machine makes the upward walk find a ceiling. It is probably a test-isolation defect, not a product defect, and I believe `/tmp/.git` came from this session's sandbox. Confidence in the cause: Medium (I did not remove `/tmp/.git` and re-run). The docs say the suite has 0 failures, so this is the first thing a contributor with an odd `/tmp` will hit. Fix: create a fresh `mkdtemp` root and treat it as the filesystem ceiling, or mock the ancestry walk.
- **T-4. Under-tested security-adjacent files.** `sandbox/utils/commandUtils.ts` (82 lines, no colocated test; it holds `isStrictlyApproved`, used by the Linux, macOS and Windows managers), `cli/utils/sandboxBuiltinProfiles.ts` (997 lines, covered only indirectly), `commandSafety.ts` (886 vs 345 test lines), `shell-utils.ts` (1,197 vs 678), `LinuxSandboxManager.ts` (351 vs 169), `sandboxPolicyManager.ts` (242 vs 72), `web-fetch.ts` (498 vs 261), `utils/fetch.ts` (566 vs 366), `cli/gemmo/networkPolicy.ts` (105 vs 74), `utils/trust.ts` (357 vs 213). `providers/ollama/{errors,modelDiscovery,settings,wireTypes}.ts` and `interactiveCli.tsx` have no colocated test (the first is exercised through `client.test.ts`).
- **T-5. No performance or load tests**, and no fuzzing of NDJSON, the converter or the shell parser.
- **T-6. Coverage has no floor.** No numeric threshold is configured (stated in `AGENTS.md`), so coverage can fall silently.
- **T-7. Counting claims drift.** Docs cite "7,924 core and 7,312 CLI tests" (`IMPLEMENTATION_STATUS.md`) and "7,879 and 7,277" in an earlier note; today's run shows 7,975 core and 7,312 CLI. Not a defect, but the figures should be generated, not typed.

### Most important missing tests

| #   | Priority | Module                              | Scenario                                                                         | Expected                                    |
| --- | -------- | ----------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | P0       | `geminiChat` / `turn` / mock Ollama | Tool-call frame, then truncation, then replay                                    | Exactly one tool call reaches the scheduler |
| 2   | P0       | `cli/config/config` + policy        | Trusted workspace sets `adminPolicyPaths`, `tools.allowed`, `mcpServers.*.trust` | Ignored; shell still asks                   |
| 3   | P0       | `utils/trust`                       | `TRUST_PARENT` and nested `DO_NOT_TRUST`                                         | Nested folder is untrusted                  |
| 4   | P1       | `tools/glob`                        | Pattern `/etc/*`, `../../*`                                                      | Error or empty                              |
| 5   | P1       | `commandSafety` / `policy-engine`   | `cat $HOME/x`, `git -C / show`, `git diff --no-index` under a sandbox manager    | ASK, not ALLOW                              |
| 6   | P1       | `egressGuard` + `OllamaClient`      | `connect('0x50', host)`, proxy env, 307 redirect                                 | Blocked, no proxy use, no redirect          |
| 7   | P1       | storage and spill writers           | Create under `umask 022`                                                         | Dirs 0700, files 0600                       |
| 8   | P1       | `settings` env loading              | Project `.env` with `SEATBELT_PROFILE`, `GIT_SSH_COMMAND`, `HTTPS_PROXY`         | Not applied                                 |
| 9   | P2       | `chatRecordingService`              | `recordMessage` throws once                                                      | Next send completes                         |
| 10  | P2       | `extensions/update`                 | Git extension at TUI start with empty allowlist                                  | No git spawn                                |
| 11  | P2       | `loopDetectionService`              | `-` bullets; digit-only and uppercase-only chunks                                | Not classed as divider                      |
| 12  | P2       | `acp`                               | `disableYoloMode` and `setApprovalMode('yolo')`                                  | Rejected                                    |

---

## 11. Build, Packaging, and Deployment Review

### B-1. CI and release audit gate is red today

Covered in H-3. The release job re-runs CI (`needs: verification`), so a tag cannot produce an artifact until this is resolved.

### B-2. The macOS gate is likely skipped on release

- **Severity:** Medium. **Confidence:** Medium-High (audit pass; GitHub semantics, not run).
- **Location:** `ci.yml:137` (`if: github.event_name != 'push'`); `release.yml:5-8, 12-13`; `docs/RELEASE_CHECKLIST.md:42-44`.
- **Evidence:** The release workflow is triggered by a tag push and calls CI as a reusable workflow. In a reusable workflow `github.event_name` is the caller's event, which is `push`, so the macOS job is skipped, while the checklist requires macOS e2e for release.
- **Fix:** Add a `workflow_call` input (for example `full: true`) and gate on that.

### B-3. No provenance and no automated publish

- **Severity:** Medium. **Confidence:** High.
- **Location:** `release.yml:3` ("Publication stays a maintainer action"); `docs/RELEASING.md:56, 75-76`.
- **Evidence:** The tarball is built in CI, but `npm publish` is run by hand. There is no `id-token: write`, no `--provenance`, no attestation, and no `publishConfig`. The registry has `gemmo` at 0.1.0-alpha.3 with both `latest` and `next` pointing at the alpha. The docs acknowledge that provenance is pending. alpha.2 and alpha.3 are "historical binaries with no matching clean source tags".
- **Fix:** A gated publish job (environment approval, `id-token: write`, `npm publish --provenance --tag next` for prereleases) that publishes the exact artifact tarball.

### B-4. Release job uses the npm cache

`release.yml:24-27` uses `cache: 'npm'`. Release builds should not consume caches that PR or main runs can write (Medium confidence of impact, low probability). `npm ci` integrity checks partly mitigate.

### B-5. Docker image build is untested and probably broken

- **Severity:** Medium. **Confidence:** Medium (not run).
- **Location:** `Dockerfile:30-31, 79-87`; `packages/cli/package.json:12`.
- **Evidence:** The build packs `packages/core` and `packages/cli` separately, and `@gemmo/cli` depends on `"@gemmo/core": "file:../core"`. The runtime stage installs core, then the CLI tarball whose manifest says `file:../core`, which will not resolve outside the monorepo. CI never builds the image or runs `build_sandbox.js`.
- **Fix:** Add a CI job running `docker build` plus `gemmo --version`, or build the sandbox image from the root bundle tarball (the pack-smoke artifact).

### B-6. Dockerfile hardening

Base image `node:22-slim` is tag-pinned, not digest-pinned. apt packages are unpinned. The runtime installs `g++ make python3 curl dnsutils socat gh`, which widens the attack surface in a sandbox meant to be local-only. `.dockerignore` omits `packages/*/dist`, `bundle`, `.env*` and the root transcripts. `dependabot.yml` has no `docker` ecosystem. `USER node` (non-root) is correct.

### B-7. Node version claims disagree

- **Severity:** Medium (developer-experience). **Confidence:** High (verified).
- `package.json` engines `>=22.0.0`, `.nvmrc` 22, CI matrix 22 and 24, `README.md` 22+, `IMPLEMENTATION_STATUS.md` "Node.js 22". But `AGENTS.md:21` says "Use Node.js 20 (the CI baseline)", `CLAUDE.md:36-37` says "CI uses Node 20 (`.nvmrc`, the minimum in `engines`)", `start.sh:35,38` says "Node.js 20 or newer" with a `-ge 20` check, and `packages/cli/package.json` pins `@types/node` 20.11.24 (root lock 20.19.1) while the runtime is 22+.
- **Impact:** A contributor on Node 20 passes `start.sh`, then fails on engines. Types check against Node 20 APIs while code runs on 22 or newer.
- **Fix:** Correct the three docs and the script to 22, move `@types/node` to `^22`, add a root `.npmrc` with `engine-strict=true`.

### B-8. Other build and packaging observations

- **`prepare` does not bundle** (`package.json`: `"prepare": "husky"`), but `AGENTS.md` and `docs/TESTING.md` ("runs the bundle via `prepare`") say it does (verified). `bundle/` is gitignored and referenced in `bin`, so `npm install -g git+https://...` or `npm link` yields a broken `gemmo` until `npm run bundle`. Correct the docs, or make `prepare` build conditionally.
- **Overrides block** (`package.json:62-92`, about 25 entries). `"prebuild-install": "npm:nop@1.0.0"` is dead (absent from the lockfile). `"zod@>=3.25.0 <4.0.0": "4.6.7"` forces a major-version jump on zod 3 consumers. The unscoped `"cross-spawn": "7.1.0"` replaces every range. The lockfile resolves 4 `semver`, 2 `ws` and 2 `minimatch` versions. All pinned versions exist on the registry (checked by an audit pass with `npm view`), so none is a phantom. Overrides affect only this repo's install, not consumers of the published package, which has no runtime dependencies besides optional natives.
- **Runtime libraries sit in root `devDependencies`** (`ink`, `@modelcontextprotocol/sdk`, `express`, `simple-git`, `yargs`) because esbuild bundles everything. This is by design and `pack-smoke.js` guards it. The accuracy of `npm audit --omit=dev` depends on the workspace `dependencies` duplicating them, so a package missing there would escape the audit. Add a check that every module in the esbuild metafile maps to a workspace `dependencies` entry.
- **Optional natives.** `@lydell/node-pty-linux-arm64` is missing from `optionalDependencies` although the registry has it. `@github/keytar` runs an install script and falls back to node-gyp.
- **`verify-offline.sh:17-21`** treats a failing or missing `curl` as "namespace is offline", so a missing `curl` yields a false pass (Medium confidence). Probe with `command -v curl` or a Node `fetch`.
- **Versioning.** Scheme `0.1.0-alpha.N`, enforced by a regex and by `release-check.js` (workspace versions match, lockfile match, dated CHANGELOG entry, clean tree, tag on HEAD). The alpha.3 CHANGELOG heading has no date. `version.js` runs `npm install --package-lock-only` for only cli and core, which `release-check.js` should catch for the other workspaces.
- **Shipped docs.** `bundle/docs` copies all of `docs/` except `planning`, so internal journals (`IMPLEMENTATION_JOURNAL.md`) ship. Ship user-facing docs only.
- **Good.** Lockfile v3 with integrity everywhere; `npm ci` in CI and Docker (`--ignore-scripts`); Actions pinned by SHA and enforced by a lint step; concurrency cancellation; SBOM and sha256 stored with the release artifact; third-party licence checks that fail the build; `pack-smoke` installs the packed tarball and checks that `@google/genai` is absent from it; Dependabot has a 14-day cooldown.

---

## 12. Documentation Review

**Strengths.** `README.md` (17 KB), `docs/ARCHITECTURE.md`, `SECURITY.md` (both root and `docs/`, with a threat table mapping risks to controls and tests), `OLLAMA.md`, `CONFIGURATION.md`, `TESTING.md`, `RELEASING.md`, `RELEASE_CHECKLIST.md`, `TROUBLESHOOTING.md`, ADRs and a roadmap. `IMPLEMENTATION_STATUS.md` is candid: "Linux alpha", "M3 beta acceptance: not accepted", "Windows: unsupported", "alpha.2/alpha.3: do not describe as reproducible". `UPSTREAM.md` explains the fork baseline and how to diff against it. Upstream modifications are marked with `Gemmo:` comments. This is above average for an alpha.

**Defects.**

- Wrong statements: Node 20 claims (B-7); "`npm ci` ... runs the bundle via `prepare`" (B-8); `docs/SECURITY.md:152-156` "zero known vulnerabilities" (stale, H-3); `geminiChat.ts:734` comment; `ARCHITECTURE.md` invariant 4 (H-1); the `bundle` build claim in `AGENTS.md`.
- `ARCHITECTURE.md` has a "Key invariants" section where long prose paragraphs on task-project-context, requested-file recovery and compression are placed before the numbered invariant list, so the five invariants are hard to find. It reads like a changelog pasted into an architecture page. The persistence row omits `logger.ts` (`logs.json`, checkpoints), `tool-outputs/` and `tmp/<slug>`, which are the weakest-protected stores.
- Duplicate or overlapping files: `GEMMO_COMMAND.MD` (root, 62 KB) vs `docs/COMMANDS.md`; `CLAUDE.md` vs `AGENTS.md` vs `GEMMO.md` repeat the same conventions in three places.
- `GEMMO_COMMAND.MD` says it covers `0.1.0-alpha.1`, tested 2026-11-18, so it is stale at alpha.4.
- `docs/IMPLEMENTATION_JOURNAL.md` (360 lines) and `planning/*` (about 1,650 lines) are working notes in the published doc tree.
- Missing: a documented threat model for the trusted-folder boundary (which settings keys a repo may set; see H-2), a note that the optional macOS/Docker sandboxes allow network by default, and documentation of `GEMMO_REDACT_TRANSCRIPTS`. An API or extension doc for the ACP mode was not found (not exhaustively searched).
- Many source comments are good but inherited TSDoc on retained upstream modules describes Gemini behaviours that no longer apply.

---

## 13. UX/UI Review

Limited coverage (see section 0). The UI is the inherited Ink/React TUI plus Gemmo dialogs (`InferenceSetupDialog`, `GemmoModelDialog`, `VoiceModelDialog`).

- **State visibility.** Good design intent: honest labelling of token counts as estimates, retry events surfaced through `coreEvents`, preflight and `gemmo doctor`. But the `Retry` stream event is swallowed by the UI ("Handled transparently"), and with H-1 that hides a replay.
- **Error feedback.** The remediation hints on Ollama errors are a strength. The unhandled-rejection message points to `/bug`, which has been removed. Headless runs can exit 0 after a critical rejection.
- **Accessibility.** Screen-reader mode disables the alternate buffer and uses a separate layout (`interactiveCli.tsx:73`, `App.tsx:35`). I did not audit the new Gemmo dialogs for screen-reader support or keyboard-only operation, and `InferenceSetupDialog.tsx` has no test file.
- **Terminal hygiene.** Abrupt `process.exit(1)` paths can leave the cursor hidden or the alternate screen active (section 8).
- **Surprising defaults.** Ctrl+F6/F7/F8 write recordings and snapshots into the cwd. Dead commands (`/corgi`) and dead UI (`UpdateNotification.tsx`, API-key and "Signed in with Google" strings) remain.
- **Component size.** `AppContainer.tsx` (2,938 lines, a 20+ term `dialogsVisible` expression) is the main risk for regressions in navigation and dialog stacking, although it has a large test file.

---

## 14. Dependency Review

- **Counts.** `@gemmo/core` has 61 direct dependencies and `@gemmo/cli` 39. The root has about 65 devDependencies (many of them bundled runtime libraries).
- **Unnecessary or hosted-service dependencies.** 17 `@opentelemetry/*` packages (including `exporter-*-otlp-grpc`, `sdk-node`, `instrumentation-http`) in `@gemmo/core` serve code that is forced off. `latest-version` in the CLI serves the dead update check. `@google/genai` is used for types and as a data model (94 non-test files import it) with runtime values routed through `genaiRuntime.ts` so no SDK code is bundled. This is a sound approach, but it keeps Google's types as the internal data model for the life of the fork.
- **Known-vulnerable.** `tar` (pinned at 7.5.23; fixed only in 8.x), `cross-spawn` (pinned at 7.1.0), `minimatch` 11.0.6-11.0.9, and findings through `@modelcontextprotocol/sdk` 1.32.2, `execa` and `clipboardy` 5.2.1 (H-3). Audit's offered "fix" for `clipboardy` is a downgrade, so manual review is required.
- **Deprecated.** `@github/keytar` (documented as kept on purpose). Install scripts: `@github/keytar` (falls back to node-gyp), `tree-sitter-bash`, `protobufjs`, `esbuild`, `msw`.
- **Heavy.** `ink` is forked (`npm:@jrichman/ink@6.6.9`), which makes you dependent on a third-party fork of a core rendering library; `express` and `msw` in devDependencies; `tree-sitter-bash`, `@lydell/node-pty`, and `@github/keytar` as natives. `ts-prune` (0.10.3, unmaintained) is in devDependencies.
- **Outdated.** I did not check every version against the registry. Flag for a manual check: `typescript` 5.8.3, `eslint` 9.36.0, `vitest` 4.1.12, `esbuild` 0.25.0, `prettier` 3.5.3, `@types/node` 20.x (should match the Node 22 runtime), `@octokit/rest` 22.0.0, `express` 5.1.0, `msw` 2.10.4, `typescript-eslint` 8.30.1.
- **Licensing.** Apache-2.0 with a `NOTICE` naming the fork base commit and trademark statements. `third_party/licenses.json` plus `license-notices.js` fail the build if a bundled component lacks a licence text. Gap: the committed ripgrep binaries (MIT/Unlicense) are not in `NOTICE` or `third_party/README.md`, and no checksum provenance is recorded. The `NOTICE` and copyright header policy is otherwise well handled.
- **Replaceable.** `simple-git` is used for `ls-remote` and `clone`, which is the same path that bypasses the egress guard (M-2); a plain `git` spawn with a controlled environment would be simpler to police. `latest-version` and `clipboardy` can be removed or replaced with small direct code.

---

## 15. Technical Debt

| #    | Item                                                                                                                                        | Why it matters                                                                                                                  | Risk        | Difficulty                                                                             | Recommended fix                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1  | Hosted-service residue (`telemetry/`, `code_assist/`, `routing/`, `availability/`, `fallback/`, `agents/` A2A, `voice/`, Google auth types) | "No telemetry / local only" is enforced by flags, ships in the bundle, inflates install and audit surface, and confuses readers | High        | Medium-High (about 30,000 lines, many call sites such as about 20 telemetry log calls) | Delete in stages, behind a bundle-string test (`grep` for `googleapis.com`, `clearcut`, `OTLP` in the artifact must be empty). Start with telemetry exporters and `code_assist`. |
| D-2  | God classes: `GeminiClient.processTurn`, `GeminiChat`, `Config`, `AppContainer`, `text-buffer`, `main()`                                    | Every fix risks regressions, and review is hard                                                                                 | Medium-High | High                                                                                   | Extract `PromptRecoveryPolicy` and a `RetryCoordinator`. Split `Config` into domain configs.                                                                                     |
| D-3  | Override block of about 25 pins                                                                                                             | Pins block Dependabot and can pin vulnerabilities (H-3); dead entries                                                           | High        | Low                                                                                    | Convert to ranges, delete dead entries, document each remaining override with an expiry                                                                                          |
| D-4  | Duplicate non-interactive implementations (`nonInteractiveCli.ts` vs `...AgentSession.ts`)                                                  | Fixes land in one and not the other                                                                                             | Medium      | Medium                                                                                 | Pick one, delete the other                                                                                                                                                       |
| D-5  | Persistence tiers (S-9, C-2)                                                                                                                | Data exposure and crash-safety                                                                                                  | Medium      | Medium                                                                                 | One `PrivateFileStore` helper (0700/0600, tmp plus rename, lock) used by every writer                                                                                            |
| D-6  | Scope policy for settings keys is ad hoc                                                                                                    | Same class of bug as H-2 and S-4 will recur                                                                                     | High        | Medium                                                                                 | A table in `settingsSchema` marking each key's allowed scopes, enforced centrally                                                                                                |
| D-7  | Fork naming (`Gemini*`, `.gemini`, `GEMINI_CLI_TRUST_WORKSPACE`, `/etc/gemini-cli`)                                                         | Real bugs (ACP `~/.gemini`), confusion                                                                                          | Medium      | Medium                                                                                 | Rename behind compatibility reads                                                                                                                                                |
| D-8  | Floating-promise suppressions (32) and `process.exit` (62 sites)                                                                            | Lost errors, skipped terminal cleanup                                                                                           | Medium      | Medium                                                                                 | Central `exit()` that runs cleanup with a timeout                                                                                                                                |
| D-9  | Document drift (Node versions, `prepare`, audit claim, test counts)                                                                         | Contributor friction and false assurance                                                                                        | Low-Medium  | Low                                                                                    | Generate counts, add a docs lint for the version string                                                                                                                          |
| D-10 | Experimental `context/` (about 9,000 lines, off by default) and parallel consolidation paths                                                | Dead weight and confusion                                                                                                       | Low-Medium  | Medium                                                                                 | Remove or promote it                                                                                                                                                             |
| D-11 | Committed 20 MB of vendored ripgrep without provenance                                                                                      | Repository size, licence, supply chain                                                                                          | Low         | Low                                                                                    | Download and verify at build, or document hashes and licence                                                                                                                     |

---

## 16. Prioritized Action Plan

### Immediate fixes (before serious use)

1. **H-1:** No mid-stream retry after a `functionCall` has been yielded, plus the regression test.
2. **H-2:** Restrict permission-bearing settings keys (`policyPaths`, `adminPolicyPaths`, `tools.allowed`/`core`, `mcp.allowed`, `mcpServers.*.trust`, `hooks`) to user and system scope.
3. **H-3:** Fix the overrides (`cross-spawn >=7.1.2`, `tar` 8.x), clear or waive the remaining advisories, and update `docs/SECURITY.md`. The release gate must be green.
4. **C-5:** Fix trust precedence, with deny-wins.
5. **M-1:** Validate `glob` results against workspace access.

### Short-term fixes

1. **M-2:** Gate or host-check extension `git ls-remote`, clone and skill-install paths.
2. **S-4:** Move project `.env` to an allowlist and bound the ancestor walk. **S-6:** Approve hooks explicitly and redact env by default.
3. **S-9:** Fix modes of temp, spill, log files, and add transcript redaction in settings.
4. **S-5:** Close the `$VAR`, git path and `allowRedirection` gaps.
5. **M-3, M-4:** Dedicated undici agent (no proxy, no redirects, correct timeouts), digest-pinned verification, fail-closed guard parsing.
6. **C-2, C-3:** `sendPromise` wedge and the time-budget origin.
7. **B-2, B-3, B-7:** Release macOS gate, gated provenance publish, Node 22 alignment in docs and `start.sh`.
8. **T-3:** Make `memoryDiscovery.test.ts` independent of the host `/tmp`.

### Medium-term improvements

1. Delete telemetry, `code_assist`, routing, availability and fallback (D-1), with a bundle-contents test.
2. Docker build job and a digest-pinned base image (B-5, B-6).
3. Central settings-scope table (D-6) and the security regression tests listed in section 10.
4. One persistence helper for private files (D-5), and atomic `logs.json`.
5. Collapse retry layers (C-4), and fix the loop-detection regexes with tests.
6. Remove the duplicate non-interactive implementation (D-4).

### Long-term improvements

1. Split `GeminiClient`, `GeminiChat`, `Config` and `AppContainer` (D-2).
2. Decide the fork's relationship to upstream. The delta is now large, and the project could drop `@google/genai` as the internal model.
3. Held-out evals, repeated Linux workflow runs, and latency measurements to reach the beta criteria in `BETA_ACCEPTANCE.md`.
4. Reproducible builds, provenance and a signed release process.
5. Windows support decision and, if yes, a Windows CI job.

---

## 17. Refactoring Recommendations

| Target                                                                                                                                          | Current problem                                                                                   | Proposed refactor                                                                                                                                 | Expected benefit                                                  | Risk                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `core/client.ts` `processTurn`, `unfinishedEditFollowUpFor`                                                                                     | 430-line method, about ten mutable per-prompt fields, inline regexes, `"undefined"` interpolation | Extract a `PromptRecoveryPolicy` class (requested-file, unfinished-edit, cited-files, next-speaker) with a per-prompt state object and unit tests | Smaller loop, testable heuristics, fewer upstream merge conflicts | Medium: behaviour is tuned by evals, so run `eval:gemmo` before and after |
| `core/geminiChat.ts` retry loop plus `OllamaContentGenerator.streamResponses`                                                                   | Two retry layers with a third in `retryWithBackoff`, and replay hazard                            | Single `RetryCoordinator` that knows "output delivered" and "tool call delivered" and the deadline                                                | Fixes H-1 and C-4, bounded time                                   | Medium: touches the streaming core                                        |
| `cli/config/settingsSchema.ts` and `config/config.ts`                                                                                           | Scope rules are ad hoc (`userWebFetchHosts`-style code)                                           | Add `allowedScopes` to the schema and enforce it in `loadSettings`/merge                                                                          | Removes the H-2 class of bugs                                     | Low-Medium: settings snapshots and docs change                            |
| `core/utils/trust.ts`                                                                                                                           | Raw-path length used as specificity                                                               | Compare normalised effective-path length, deny wins ties                                                                                          | Fixes C-5                                                         | Low                                                                       |
| Persistence writers (`logger.ts`, `fileUtils.saveTruncatedToolOutput`, `toolOutputMaskingService`, `chatCompressionService`, `projectRegistry`) | Mixed modes and atomicity                                                                         | `PrivateFileStore` (mode, mkdir 0700, tmp plus rename, optional lock, random suffix)                                                              | One place to get S-9, F5 and `logs.json` right                    | Low-Medium                                                                |
| `providers/ollama/client.ts`                                                                                                                    | Uses `globalThis.fetch` with global proxy and 60 s header timeout, redirects follow               | Dedicated `undici.Agent` with proxy ignored, timeouts from settings, `redirect: 'error'`, capped `readJson`                                       | Fixes M-3 and the timeout issue                                   | Low                                                                       |
| `telemetry/`, `code_assist/`, `routing/`, `availability/`, `fallback/`, `utils/googleQuotaErrors.ts`, `AuthType` Google values                  | About 15,000+ lines unreachable                                                                   | Staged deletion, drop the `@opentelemetry/*` and `latest-version` dependencies, add a bundle string test                                          | Smaller bundle, truthful "no telemetry" claim, fewer advisories   | Medium: many call sites (`loggers.ts` calls about 20)                     |
| `nonInteractiveCli.ts` and `nonInteractiveCliAgentSession.ts`                                                                                   | 668 differing lines, duplicate fixes                                                              | Keep one implementation                                                                                                                           | Single point of fix                                               | Medium                                                                    |
| `cli/main.tsx` `main()`                                                                                                                         | 1,145 lines mixing settings, auth, sandbox relaunch, preflight, UI                                | Split into `bootstrap`, `sandboxRelaunch`, `sessionCommands`, `startUi`                                                                           | Testable startup, central exit path                               | Medium                                                                    |
| Exit handling (62 `process.exit` sites)                                                                                                         | Skips Ink unmount and terminal restore, no shutdown timeout                                       | `exitGracefully(code)` that runs cleanup with a race timeout and extends `TERMINAL_CLEANUP_SEQUENCE`                                              | Fixes L1/L2 class                                                 | Low                                                                       |
| `package.json` overrides                                                                                                                        | Exact pins, dead entries                                                                          | Ranges plus a `docs/OVERRIDES.md` table with reasons and expiry                                                                                   | Dependabot works again                                            | Low                                                                       |
| `core/utils/untrustedContextTracker.ts` and wrapping                                                                                            | Case-sensitive escape, repo files unwrapped                                                       | Case-insensitive escape and wrap file-tool output                                                                                                 | Closes S-8                                                        | Low-Medium: prompt-size and eval impact                                   |

---

## 18. Final Verdict

- **Is this codebase production-ready?** No. It is an honest alpha, and its own documentation says so. The retry-replay bug, the trust-boundary gaps and a red dependency gate rule out a stable release.
- **Is it maintainable?** Only with effort. The practices are good (strict TS, lint, prettier, `Gemmo:` markers, large test suites, clear docs). But the roughly 1,900-file fork, the God classes, the unreachable hosted-service code and the divergence from upstream make every change costly.
- **Is it safe?** For the stated single-user, local, loopback scenario, mostly yes. The perimeter is thoughtfully built and the default policy is conservative. It is not safe against a hostile repository that the user has marked trusted (H-2, S-4, S-6), and a non-decimal-port string or a child `git` process can skirt the egress guard (M-2, M-3). Dependency advisories are open (H-3).
- **Single most important thing to fix first:** H-2. Stop workspace settings from carrying permission-bearing keys (admin policy paths, `tools.allowed`, MCP `trust`, hooks). It is a small, local change, and it makes the trusted-folder boundary mean what the documentation implies. H-1 is a close second, since it is the one confirmed bug that can cause a tool to run twice.
- **Best next engineering step:** Land the five regression tests ranked P0/P1 in section 10 (retry replay, scope restriction, trust precedence, `glob`, `$VAR` and git-path), fix them, and get `npm audit --omit=dev`, lint, typecheck and both unit suites green in CI. Then start the staged deletion of the hosted-service code with a bundle-contents test so that "no telemetry" is true by construction.

_Limits of this review:_ it did not exercise the e2e, offline, Docker, macOS or real-model paths, did not exploit any policy-engine claim end to end, and covered the UI layer only for structure. Findings tagged "audit pass" were produced from cited code locations and not independently re-read by me; treat their confidence ratings as stated.

---

## 19. Follow-up reconciliation — 2026-12-10

**Snapshot:** commit `381a85a05` (`fix: protect container sandbox controls`).
This is a targeted check of the earlier prioritized findings and the newly
committed sandbox change, not a rerun of the five audit passes or a fresh
line-by-line review. Findings not listed here have not been revalidated; keep
their original confidence and scope rather than treating them as confirmed
current defects or resolved issues.

### Current verification

- `npm run test:ci -w @gemmo/core`: **8,138 passed, 56 skipped**.
- `npm run test:ci -w @gemmo/cli`: **7,454 passed, 4 skipped**. Vitest also
  reported four obsolete snapshots; no test failures were reported.
- `npm run build`, `npm run lint`, `npm run typecheck`, and
  `npx prettier --check .`: passed.
- `npm audit --omit=dev`: **0 vulnerabilities reported** on 2026-12-10. This is
  a point-in-time production-dependency result, not a guarantee about future
  advisories or dev dependencies.
- Sandbox verification: 86 focused CLI tests passed; reservation lifecycle e2e
  passed (2 tests); live Docker and Podman sandbox e2e each passed (3 tests).
  The live probes cover normal and linked checkouts, immutable control paths,
  writable source/Git operations and the Ollama bridge.

### Reconciled prioritized findings

| Finding                                                            | Status at `381a85a05`                           | Current evidence                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H-1, retry can replay delivered tool calls                         | **Addressed**                                   | `geminiChat.ts` stops retrying after a function call is delivered; regression cases cover stream truncation, timeout, invalid response and invalid content. Focused tests and the full core suite pass.                                                                                         |
| H-2, workspace settings can grant permissions                      | **Addressed**                                   | `settings.ts` removes permission-bearing workspace fields before merging; `settings.test.ts` covers tool, policy, hook and MCP grants. Focused tests and the full CLI suite pass.                                                                                                               |
| H-3, production dependency advisories                              | **No current finding from this check**          | The current `npm audit --omit=dev` run reports zero vulnerabilities. Re-run before release.                                                                                                                                                                                                     |
| C-5, `TRUST_PARENT` can override a more specific denial            | **Addressed**                                   | `trust.ts` compares canonical effective paths and explicit denials win equal-specificity matches; `trust.test.ts` covers the overlap.                                                                                                                                                           |
| M-1, `glob` can expose paths outside workspace                     | **Addressed**                                   | `glob.ts` rejects absolute/parent-traversing patterns and validates visible and canonical result paths; `glob.test.ts` covers absolute, parent and symlink cases.                                                                                                                               |
| M-4, model verification is cached by tag                           | **Addressed**                                   | Ollama verification is bound to the installed tag digest and rechecked before inference; `ollamaContentGenerator.test.ts` covers digest changes and missing digests.                                                                                                                            |
| S-10, container workspace controls remain writable through aliases | **Addressed for Docker/Podman workspace binds** | Commit `381a85a05` protects `.gemmo`, Git config/includes, hooks and worktree pointers across aliases, with shared private reservation leases. Unit, cross-process and live Docker/Podman tests pass. This does not resolve unrelated S-10 items, such as the separate bwrap host-read concern. |

### Additional findings reconciled

- **S-4:** Addressed for the cited cases. `findEnvFile` is bounded to the
  selected workspace/home, checks file ownership and write permissions, and
  project `.env` values require owner-controlled `allowedProjectEnvVars` plus
  sensitive-name filters.
- **S-5:** Addressed for the cited examples. `commandSafety.ts` rejects raw
  expansions and Git path-escape options; regression tests cover `$VAR`, Git
  escape flags and broad legacy redirection grants. This was not an end-to-end
  exploit review of every shell policy path.
- **S-6:** Addressed for the cited behavior. Untrusted project hooks do not run;
  environment redaction defaults on and workspace settings cannot disable it.
  Approval fingerprints bind event, matcher, timeout and hook environment, so
  changes require re-approval.

The original review's remaining findings, especially network egress through
child processes, the separate bwrap host-read concern, persistence exposure,
extension Git operations and release provenance, were not re-audited in this
follow-up. The repository remains an alpha; this reconciliation does not satisfy
beta acceptance or release sign-off.

---

## 20. Linux bwrap credential-mask follow-up — 2026-12-10

The previous review's S-10 observation is confirmed in code: Linux bwrap starts
with `--ro-bind / /`, which exposes readable host paths to same-UID child
processes. The worktree now masks existing standard credential stores under the
host home (SSH, AWS/Azure, GCloud/GitHub, container auth, Kubernetes, GnuPG,
package-manager credentials, `.netrc` and keyrings). Policy path grants inside
those roots are discarded, and a workspace inside one of the credential roots
is refused. A synthetic SSH-key integration probe through the real bwrap command
and the full core suite pass (**8,141 passed, 56 skipped**).

This is **partial mitigation, not a complete host-read fix**: the read-only root
bind still exposes other host files outside the masked credential paths. A
selective host-filesystem allowlist would be a larger compatibility change and
remains open. The code, tests, changelog and SECURITY documentation are a
follow-up to `381a85a05`; the full-root-read limitation remains open.
