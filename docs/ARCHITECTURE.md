# Architecture

Gemmo is an npm-workspaces TypeScript monorepo inherited from Gemini CLI (see
[ADR 0001](adr/0001-foundation.md)). The published artifact is a single esbuild
bundle, `bundle/gemmo.js`.

## Packages

| Package (internal name)                    | Role                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| `packages/cli` (`@gemmo/cli`)              | Argument parsing, subcommands, Ink/React TUI, headless mode, settings             |
| `packages/core` (`@gemmo/core`)            | Agent loop, tools, scheduler, policy, sessions, MCP, **Ollama provider**          |
| `packages/test-utils`, `packages/devtools` | Retained upstream packages: test helpers, and the debug console used by `--debug` |

## Responsibilities and where they live

| Concern                 | Location                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| CLI / TUI               | `cli/src/main.tsx`, `cli/src/ui/`, `cli/src/commands/gemmo.ts`                                                                            |
| Startup preflight       | `cli/src/gemmo/preflight.ts`                                                                                                              |
| Diagnostics (`doctor`)  | `cli/src/gemmo/diagnostics.ts`                                                                                                            |
| Agent orchestrator      | `core/src/core/client.ts` (`GeminiClient`), `geminiChat.ts`, `turn.ts`; cited-files follow-up `citedFiles.ts`                             |
| Provider contract       | `core/src/core/contentGenerator.ts` (`ContentGenerator`)                                                                                  |
| Ollama transport        | `core/src/providers/ollama/client.ts`, `ndjson.ts`, `endpoint.ts`, `errors.ts`                                                            |
| Gemma 4 adaptation      | `providers/ollama/modelPolicy.ts`, `converter.ts`, `ollamaContentGenerator.ts`, `prompts/gemmoSnippets.ts`                                |
| Tool registry and tools | `core/src/config/config.ts` (`createToolRegistry`), `core/src/tools/`                                                                     |
| Scheduler / validation  | `core/src/scheduler/scheduler.ts`                                                                                                         |
| Security layer          | `core/src/policy/`, `core/src/safety/`, `core/src/security/egressGuard.ts`, `cli/src/gemmo/networkPolicy.ts`, `cli/src/utils/sandbox*.ts` |
| Persistence             | `core/src/config/storage.ts`, `core/src/services/chatRecordingService.ts`, `cli/src/config/settings.ts`                                   |
| Context management      | `core/src/context/`, `core/src/core/tokenLimits.ts`                                                                                       |

## Request data flow

```mermaid
flowchart TD
  U[User prompt] --> CLI[CLI / TUI]
  CLI -->|startup| PF[Preflight: Ollama reachable,<br/>model verified as Gemma 4]
  CLI --> GC[GeminiClient: history, turns,<br/>loop detection, time budget]
  GC --> PR[Prompt: Gemmo Gemma 4 rules<br/>+ GEMMO.md + tool schemas]
  GC --> CG[OllamaContentGenerator]
  CG -->|resolve model| MP[Model policy:<br/>Gemini alias → active Gemma tag;<br/>verify /api/show metadata]
  CG -->|Content → messages| CV[Converter]
  CV --> OC[OllamaClient]
  OC -->|POST /api/chat NDJSON<br/>loopback only| OL[(Ollama + Gemma 4)]
  OL -->|frames| OC --> CV -->|GenerateContentResponse chunks| GC
  GC -->|functionCall parts| SCH[Scheduler]
  SCH -->|unknown name / malformed args| ERR[Error result to model]
  SCH -->|schema validation| POL[Policy engine + safety checkers]
  POL -->|deny| ERR
  POL -->|ask| APP[User approval]
  POL -->|allow| EX[Tool execution in workspace]
  APP --> EX
  EX -->|functionResponse| GC
  GC --> CLI
```

Every TCP connection the process opens passes the egress guard
(`net.Socket#connect`), which allows loopback plus user-approved hosts only.
Ollama uses its own direct HTTP dispatcher and refuses redirects, so proxy
environment settings and the global dispatcher cannot redirect inference.
Built-in remote Git operations validate HTTPS hosts before spawning a child and
use controlled Git configuration; arbitrary approved child processes still need
the policy/sandbox boundary because the TCP guard is process-local.

Extension JSON/archive requests share exact GitHub token origins and a public
address lookup. The archive transport checks the user's host policy and public
HTTPS destination at every redirect, drops custom headers across origins and
shares one absolute deadline across validation and transfer. It streams into a
private sibling staging directory and renames only a complete archive, so a
failed transfer cannot overwrite an existing destination.

Podman runtime auth uses an exclusively created 0600 file inside the existing
0700 per-session directory, removed after normal exit, failure or spawn errors.
Source sandbox builds identify the root Gemmo manifest and build script from the
CLI entry path, stop at installed package roots without the script, and invoke
Node with an argument array and explicit cwd. Git/system grep fallback patterns
are passed with `-e`; path filters remain separated from options.

Bwrap argument transport uses a fresh private directory and an exclusively
created file, with directory cleanup tied to command completion. The
policy-integrity cache holds a stable sidecar lock across loading, updating and
atomically replacing the private cache, so separate processes retain each
other's approvals. Ink debug exports reserve the JSON and snapshot text files
under private project/session runtime storage before sending paths to the render
worker; its overwrites preserve the reserved file modes.

The container launcher collects workspace binds before planning control mounts.
`sandboxWorkspaceMounts.ts` resolves repository/worktree metadata, protects
config includes and hook paths, pins ancestors and applies protections to
aliases. Source files and mutable Git state remain writable.
`sandboxMountReservations.ts` uses a private atomic ledger and a short
cross-process lock around preparation and cleanup; shared leases keep reserved
bind sources alive for concurrent containers. Only unchanged paths created by
the planner are removed.

## Key invariants

For each new prompt, `core/src/utils/taskProjectContext.ts` can suggest nearest
nested project manifests for explicit relative file paths in the original user
text. Attachments and hook context cannot nominate paths. It probes metadata
only after hook approval, checks read policy, Git/Gemmo ignores and canonical
workspace boundaries, and skips symlink manifests and generated/hidden paths.
Limits are four paths, twelve ancestors per path, two hints and 1,000 output
characters. No repository crawl or automatic command execution occurs. Disabling
`context.includeDirectoryTree` also disables these optional hints. The model
must inspect each suggested manifest before choosing conventions or checks. The
hint ends with an explicit `read_file` next step. For a `package.json` candidate
it also explains `"type": "commonjs"` versus `"type": "module"` and requests
checks in that project's working directory. This is model guidance; it neither
executes tools nor changes their permissions.

After a final answer with no tool attempts, the client can send one reminder for
an explicit leading `Create <file>` request if that workspace file remains
missing. `core/src/core/requestedFile.ts` recognizes literal relative paths and
checks configured write access before probing them. Plan/read-only modes,
illustrative/no-edit constraints, existing files and prior tool attempts
suppress recovery. The existing scheduler, approvals and turn/time limits govern
any subsequent call. Printed code or pseudo-tool JSON remains text.

Editable-session guidance explains that `write_file` creates missing parent
directories. This avoids an unnecessary shell prerequisite before file creation;
an actual denied action must still stop rather than be retried through another
tool. The filesystem behavior and approval checks live in `tools/write-file.ts`.

`services/fileProgress.ts` watches single, matched file calls and their text
results across compression restarts. It keeps fingerprints of up to 16 read
targets (path and range) or ten full writes. Six consecutive rereads returning
unchanged output, or four similar writes to one target in a window of at most
two distinct targets, can trigger one reminder per prompt. For small C-style
source files the write heuristic ignores blank lines and common documentation
comments. Errors, unmatched results, mixed batches and other tools break the
streak. The reminder contains no file data. It accompanies the actual tool
result only when it fits in the default local context. It never skips a call,
starts an extra turn or counts as a strike in the existing loop detector.

For an explicit edit, the detector keeps checking results after that advisory.
If six more consecutive rereads return unchanged data, the next normal turn can
also flag the pending edit. Only a literal path directly attached to an edit
directive in the original user text can be named. If the model instead finishes
with a promise to open that still-unread target, the client can send one
follow-up. Both paths share the existing unfinished-edit reminder budget.
Listing, globbing and searching may precede a successful file read. A failed
inspection, denial, shell call, mutation attempt or other tool blocks edit
recovery. Plan mode, unavailable edit tools, path access and turn limits are
checked before recovery; the scheduler still handles any actual tool call.

1. **No hosted inference path.** `createContentGenerator` can only build the
   Ollama generator (or test fakes). The endpoint is validated before any
   traffic; non-loopback endpoints need a _user-scope_ opt-in.
2. **Only verified Gemma 4 receives prompts.** Every request resolves to an
   Ollama tag that passed `verifyGemma4Model` (architecture metadata, not name;
   cloud models always refused). Successful metadata is cached by the installed
   tag's digest, rechecked for each request and connection attempt; failures are
   not cached. A change during verification or before consuming a prepared
   stream stops the request before inference.
3. **Model output is untrusted.** Tool names are syntax-checked, arguments must
   be JSON objects (malformed → marker → scheduler rejection), then the tool's
   JSON schema validates them, then the policy engine decides. Daemon tool IDs
   are limited to 128 ASCII letters/digits/underscores/hyphens; unsafe or
   colliding IDs receive unique generated replacements, shared by assistant
   history and the corresponding tool results. Replay suppression requires a
   matching daemon ID and function contents in a previous frame; distinct calls
   and repeated occurrences within one frame remain separate.
4. **Streaming correctness.** A stream that ends without `done: true` raises
   `STREAM_TRUNCATED`; transport retries happen only before any chunk was
   yielded. Invalid-content recovery (such as a thought-only response) may retry
   text, but no failure is retried after a tool call was delivered to consumers.
5. **Honest context accounting.** `tokenLimit()` equals the allocated `num_ctx`;
   token counts are estimates calibrated by real `prompt_eval_count`, and are
   labelled as estimates. Local context accounting adds previous model
   completion tokens, which become part of the next prompt, before fitting the
   next request.

## Protocol mapping (summary)

The CLI, diagnostic runtime, provider factory and request adapter share one
anchored model-alias resolver. Retained upstream names select the active Gemma
tag; explicit Ollama tags and unrelated namespaces still undergo ordinary
metadata verification. Endpoint parsing honors explicitly configured ports,
including HTTP `:80`, without changing loopback or owner opt-in requirements.
Invalid endpoint errors omit raw input. NDJSON input is scanned only as new text
arrives, with a default per-line limit of 16 × 1024 × 1024 UTF-16 code units
checked before parsing any complete or final line, including blank lines and
decoder flush output. Line-limit violations disable retries; other
malformed-response recovery retains its existing error classification.

See the table at the top of `providers/ollama/converter.ts` for the full mapping
and the reasoning behind each conversion (system instruction,
`model`→`assistant`, function calls/responses, thoughts, images, schemas, finish
reasons and usage).

Detected project-command hints use `PolicyEngine.checkForHint` to preview a
snapshot of current rules, approval mode and workspace context. Only `ALLOW`
commands are shown; combined checks are evaluated separately. Previewing never
runs safety checkers or changes approvals. The scheduler checks live policy and
runs the real safety checkers when a command is actually requested.

Local history compression separates generated environment, hook and summary
parts from request parts after consecutive user turns have been merged. This
lets it retain the first and latest requests verbatim while keeping multipart
requests together. Turns containing tool responses are never split into pinned
instructions. Existing token guards, cancellation and run limits still apply.
When a local compression restart or truncation resets the counter to history
size, the client restores the prior estimate of fixed prompt overhead before
checking the next request. This also applies to manual compression. The next
successful model response replaces the estimate with reported usage.

Automatic recompression waits for more than one summary budget of compressible
work, excluding the prior snapshot, pinned requests and regenerated environment
context. Manual compression can still be requested. Local comparisons include
the same estimated fixed prefix before and after compression. If adding that
prefix eliminates the apparent savings, the automatic path keeps the raw history
and can retry when more work accumulates. A failed summarizer still backs off;
unchanged fallback history is no longer reported as a reduction.

The default local client keeps a prompt-scoped `ReadLedger` for up to 16
successful whole-file text reads. The assistant acknowledgement after a summary
can list recent relative paths (about 384 characters of JSON, data only). It
never lists file contents. Ranges, ambiguous batches, errors, truncated results
and non-navigation actions clear these receipts, as do new prompts and chat
resets.

An exact read must have reached a successful summarizer after input fitting, and
the matching snapshot must still be in history, before a repeated result can be
compacted. The key includes the path and a SHA-256 of the delivered text; call
IDs pair each read with its result. The scheduler still executes every read.
Only a prior copy in history is replaced with a notice, keeping the tool pair
intact. If that saves enough space, the client skips the summary call.

Before a local request overflows, the client tries reclaiming older tool output.
If that is insufficient, it can offload pending tool responses to local
temporary files and send bounded excerpts with file notices. It preserves
non-tool parts and call IDs, then counts the whole request again. Failure to
save or fit the result keeps the existing overflow stop; cancellation and run
limits are checked before inference. Managed-history rendering keeps its own
budgeting path.

On local tool continuations, the client targets one eighth of the allocated
window (capped at 1,536 tokens) for generation. It can offload older output
before a hard overflow and ask for a shorter summary when the previous turn used
that space and another read is pending. The summary generation cap and actual
context limit stay unchanged. The reserve alone cannot reject a request or
truncate a fitting incoming tool result.

## Configuration precedence

CLI flags → environment variables → system settings (overrides) → project
`.gemmo/settings.json` (trusted folders only) → user `~/.gemmo/settings.json` →
system defaults → built-in defaults. A small set of invariants is applied after
merging and cannot be overridden (see
[CONFIGURATION.md](CONFIGURATION.md#non-overridable-settings)).

CLI configuration supplies fixed disabled telemetry settings without invoking
the retained upstream export resolver. Legacy exporter values, including invalid
ones, never reach exporter configuration; local usage counters remain separate.
Startup also avoids inferring or persisting Google auth from ambient cloud
environment flags and uses the existing Ollama settings invariant.

Before merging, project permission grants are removed: policy paths, automatic
tool approval lists, trusted MCP flags and hook commands. Admin policy paths
also ignore user settings; only administrator scopes and the CLI flag can create
Admin-tier rules. Trust rules compare canonical effective paths, with an
explicit denial winning equal-specificity matches, including `TRUST_PARENT`.
Glob search validates each result and its canonical target for read access
before exposing filenames or modification times; absolute and parent-traversing
patterns are rejected.

Launch trust is resolved before settings and dotenv, stored in process memory
for one canonical workspace root and checked again through core configuration.
The positive legacy trust environment input is consumed at startup; negative
environment restrictions retain precedence. ACP targets, including nested
projects, do not inherit this grant unless they resolve to that exact root.
Intentional CLI/sandbox relaunches forward a flag for their own cwd, and an
explicit worktree selection moves the grant to the selected worktree. Tool child
environments strip the trust variable after overrides are merged, independent of
optional secret redaction.

One active-time deadline starts on the first send of each prompt, including the
first headless prompt that reuses the session ID. Its abort signal reaches
compression, transport and retry delays. Scheduler approval waits pause the
clock; tool execution counts, and an existing tool batch may finish before the
next inference is refused. Final answers and client disposal release timers.

Non-terminal prompt input waits for EOF, retaining the existing 8 MiB UTF-8-safe
limit. The sandbox supervisor buffers it once and replays it through a child
stdin pipe for each restart; it never appends those bytes to argv or environment
variables. TTY and ACP protocol streams retain direct stdin inheritance.
Headless unhandled rejections request a failure exit after cleanup; expected
AbortError cancellation is suppressed. Signals and fatal errors share one
referenced five-second watchdog, including when normal cleanup was already
running, so a hung asynchronous cleanup cannot prevent process termination.

Chat sends reserve a promise queue only when their generator is consumed.
Reservation happens before awaiting the previous send, and a single outer
`finally` covers history preparation and iteration. Recording failures,
cancellation and early stream closure release the queue; an unconsumed generator
does not reserve it or modify history.

Approval-mode restrictions are enforced at the core configuration boundary and
in ACP mode discovery. Explicit tool/MCP exclusions sit above saved approval
priorities within the user tier. Repository read/search/list responses are
indexed as untrusted directly from their tool envelopes; file bytes do not need
markup changes to participate in the shell provenance checks.

ACP `session/new` and `session/load` each load settings once for the requested
working directory. That object is shared by config construction, authentication,
the session's commands/permissions and model discovery. The config loader also
receives the original loaded scopes, so owner-only endpoint opt-ins and MCP
restrictions stay separate from workspace values. Resume defaults to Ollama when
no auth type is selected. ACP filesystem routing uses the shared global
config/runtime storage directories (including home overrides and Seatbelt's
cache) to retain native access to owner state even under an overlapping editor
root; tool policy still governs access.

Persistence uses private state directories/files and atomic replacement for
prompt logs and checkpoints. Owner-controlled stored-history redaction runs
during serialization, preserving the active messages and original private spill
data. Redaction reduces the context available after resuming from disk; it is
best effort and does not retroactively rewrite old records.
