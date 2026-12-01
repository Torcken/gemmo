# Upstream: Gemini CLI

Gemmo is a fork of Google's open-source **Gemini CLI**.

| Item                | Value                                                   |
| ------------------- | ------------------------------------------------------- |
| Upstream repository | https://github.com/google-gemini/gemini-cli             |
| Fork base           | tag `v0.67.0`                                           |
| Fork base commit    | `dc6602cec4a6e823aa33937144245dc421e5165f` (2026-11-04) |
| Upstream license    | Apache License 2.0 (`LICENSE`, unchanged)               |
| Upstream copyright  | Copyright 2025-2026 Google LLC                          |

This repository does not contain the upstream history. To see every Gemmo
change, fetch the fork base and compare it with a checkout:

```bash
git fetch --depth 1 https://github.com/google-gemini/gemini-cli.git \
  refs/tags/v0.67.0:refs/tags/upstream-v0.67.0
git diff upstream-v0.67.0 HEAD
```

## Attribution rules

- Upstream files keep their `Copyright Google LLC` headers. When Gemmo modifies
  such a file, the change is marked with a `Gemmo modification` block comment or
  an inline `Gemmo:` comment.
- New files carry
  `Copyright (C) <year> Guillaume S. Condamine & all awesome contributors.` The
  ESLint header rule accepts exactly these two holders.
- `NOTICE` states the fork relationship, non-affiliation with Google and
  trademark use. Gemma 4 weights are not distributed.
- Bundled dependency license/notice texts are generated from CLI, worker and
  embedded debug-UI build inputs into `bundle/third_party/`. Reviewed,
  version-pinned supplements live in `third_party/`; builds fail when bundled
  components lack license texts. Package smoke checks the installed notices.

Gemma is a registered trademark owned by Google LLC. Gemmo is not affiliated
with Google.

## Major changes relative to upstream

**Inference**

- New provider `packages/core/src/providers/ollama/`: endpoint policy, NDJSON
  streaming client, Gemma 4 metadata verification, Gemini⇄Ollama protocol
  converter and `OllamaContentGenerator`.
- `core/contentGenerator.ts`: only the Ollama generator (and test fakes) can be
  constructed. The Google GenAI, Vertex AI and Code Assist paths were removed;
  Google credentials in the environment are ignored.
- `tokenLimit()` reports the allocated `num_ctx`; token counting is a local,
  calibrated estimate; embeddings are refused, not faked.
- Upstream retry logic defers to the Ollama error classification.
- New concise Gemma 4 system prompt (`prompts/gemmoSnippets.ts`).

**Privacy and security**

- Process-wide egress guard (`core/src/security/egressGuard.ts`).
- Clearcut usage statistics and auto-update checks are forced off.
- `google_web_search` and `web_fetch` are not registered (hosted grounding).
- The upstream LiteRT-LM "gemma" router command was removed.
- The agent's own config directory (`.gemmo`, incl. NTFS/8.3 spellings) requires
  confirmation to modify; Seatbelt profiles protect `~/.gemmo`.
- Malformed tool-call arguments are rejected by the scheduler.
- Sandbox defaults: local image name, network off.
- No default extension gallery (it was hosted by Google).

**Product surface**

- Binary `gemmo`; root package `gemmo` (npm); current version from the root
  `package.json`.
- Storage `~/.gemmo`, `.gemmo/`, `GEMMO.md`, `.gemmoignore`, system settings
  under `/etc/gemmo` (and platform equivalents).
- New subcommands: `doctor`, `status`, `models`, `config`, `init`, plus the
  `run` and `sessions` aliases; startup preflight.
- Removed Google-only UI: sign-in dialog, `/auth`, `/bug`, `/docs`, `/privacy`,
  `/setup-github`, `/upgrade`, Antigravity promotion.
- `/model` and the model dialog only offer verified local Gemma 4 models.
- Sub-agents and topic narration default to off.
- Original ASCII wordmark and icon.

**Repository**

- Removed: upstream documentation site sources, `GEMINI.md`, `.gemini/`,
  `.gcp/`, `.allstar/`, upstream `ROADMAP.md`, Google-specific GitHub workflows,
  actions and bots.
- Removed `packages/a2a-server` (the upstream Agent-to-Agent HTTP server). It
  only supported Google back-ends (API key, Cloud ADC, Google sign-in) and Cloud
  Storage persistence, so it could not start in Gemmo, and porting it would have
  meant a second, separately secured entry point. The core's A2A _client_ for
  remote agents (`core/src/agents/`) is unaffected. When merging upstream, drop
  changes to that package.
- Added: Gemmo docs, `e2e/` suite, offline verification, package smoke test, CI
  workflow without secrets.

**Agents and archives**

- The browser agent (`agents/browser/`, chrome-devtools-mcp) is removed: it
  would browse the web through Chrome outside the egress guard. Enabling
  `agents.browser` in settings only shows a notice.
- ZIP extraction (extension and skill installs) goes through
  `cli/src/utils/safeZip.ts`, which refuses symbolic links and escaping paths
  before streaming extraction with `yauzl`; `extract-zip` is removed.
- `bundle/` is emptied before each bundle build, and `docs/planning/` is not
  copied into it.

**Package names**

- Internal workspaces use the `@gemmo` scope: `@gemmo/cli`, `@gemmo/core`,
  `@gemmo/devtools` and `@gemmo/test-utils` (upstream: `@google/gemini-cli*`;
  the upstream SDK package was removed, as nothing used it). They stay private
  and bundled; only `gemmo` is published. Links to upstream issues are
  unchanged, because they name external things.
- The VS Code companion extension (`packages/vscode-ide-companion`) and the IDE
  integration it served are removed: the IDE client and installer, IDE context
  in prompts, IDE diff views for edits, IDE workspace trust, the sandbox IDE
  bridge, the `/ide` command, the IDE nudge and trust dialogs, the F4 "IDE
  context" key and the `ide` settings.
- Extension manifests are `gemmo-extension.json`; `gemini-extension.json` is
  read as a fallback (`findExtensionConfigFile` in
  `cli/src/config/extensions/variables.ts`). The CLI entry file
  `cli/src/gemini.tsx` is now `cli/src/main.tsx`.

## Intentionally retained (and why)

- **`@google/genai` types** as the internal message model. The agent loop,
  history, tools and UI are written against them; translation happens only at
  the provider boundary (ADR 0001). Only the _types_ are used: the few runtime
  values (enums, `createUserContent`, `GenerateContentResponse`) come from
  `core/src/core/genaiRuntime.ts`, checked against the SDK at compile time and
  in tests, so no SDK code (hosted clients, `google-auth-library`) is bundled.
  The SDK is a dev dependency. When merging upstream, imports from
  `@google/genai` must be `import type { … }` (the inline `import { type X }`
  form is kept as a side-effect import under `verbatimModuleSyntax`) and values
  must come from `genaiRuntime`; `security/noGoogleServices.test.ts` fails
  otherwise.
- **LiteRT-LM client** (`core/localLiteRtLmClient.ts`) is an inert stand-in and
  the experimental Gemma model router is forced off: it classified prompts with
  a non-Gemma-4 model on a separate local server.
- **Removed Google modules.** Google sign-in (`code_assist/oauth2.ts`), the Code
  Assist client (`code_assist/server.ts`, `codeAssist.ts`), account onboarding
  (`code_assist/setup.ts`), Code Assist telemetry, remote experiments and admin
  controls, `billing/` and the billing telemetry events are deleted, as are the
  quota, overage, AI-credit, account-validation, suspended-account, API-key,
  sign-in and privacy-notice dialogs, the `quota` footer item and the `billing`
  setting. The Clearcut usage logger remains as an inert stand-in (no network
  code), and `code_assist/types.ts` keeps the data types the agent loop still
  uses. The Google Cloud telemetry exporters, Google-credential MCP / agent auth
  providers and Gemini Live transcription were deleted earlier, and
  `google-auth-library` / `@google-cloud/*` are not dependencies.
  `security/noGoogleServices.test.ts` keeps it that way.
- **Still present:** `utils/googleQuotaErrors.ts` (string handling only, listed
  as an exception in the guard test). `OllamaError` bypasses its classification
  and the 5xx fallback path (`utils/retry.ts`). The internal sign-in state
  machine (`ui/auth/useAuth.ts`) still drives startup and the local inference
  setup dialog.
- **Environment variable names** used by the retained test harness
  (`GEMINI_CLI_HOME`, `GEMINI_CLI_TRUST_WORKSPACE`, …). Gemmo-prefixed
  equivalents exist where they are user-facing (`GEMMO_HOME`,
  `GEMMO_OLLAMA_HOST`, `GEMMO_MODEL`, `GEMMO_SYSTEM_SETTINGS_PATH`).

## Upstream status

Gemini CLI is no longer developed by Google, so no further upstream releases
will be merged. v0.67.0 (`dc6602ce`) is the final base, and Gemmo is maintained
independently from here on. A fix found in the upstream history can still be
ported by hand: rewrite `@google/gemini-cli*` imports to `@gemmo/*`, and check
that it adds no network endpoint, auth path or telemetry before running the full
test suite, `npm run test:e2e:gemmo` and `npm run verify:offline`.

Code kept only "to ease upstream merges" has been removed (browser agent, Google
billing, quota, sign-in and Code Assist code).
