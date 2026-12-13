# Security model and threat model

Gemmo lets a language model read files, edit code and run commands on your
machine. This document describes what Gemmo protects, how, and — just as
importantly — what it does **not** protect against. To report a vulnerability,
see [../SECURITY.md](../SECURITY.md).

## Assets

- Your source code and other files (confidentiality and integrity).
- Credentials on the machine (`.env` files, SSH keys, cloud tokens).
- The machine itself (arbitrary command execution).
- Gemmo's own configuration: settings, policies, trusted folders, hooks (whoever
  controls these controls the agent's permissions).

## Trust boundaries

| Source                                     | Trust level                                       | Why                                                                                        |
| ------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| The user (typed prompts, approvals)        | Trusted                                           | Gemmo acts on the user's behalf.                                                           |
| User settings `~/.gemmo/settings.json`     | Trusted                                           | Written by the user.                                                                       |
| Project `.gemmo/settings.json`, `GEMMO.md` | Partially trusted                                 | Repository content; only loaded in _trusted folders_, and cannot widen the network policy. |
| Model output (text, tool calls)            | Untrusted                                         | Can be wrong, hallucinated or steered by injected content.                                 |
| File contents, command output, MCP results | Untrusted                                         | May contain prompt-injection attempts.                                                     |
| The Ollama daemon                          | Trusted for availability, not for well-formedness | Responses are schema-validated.                                                            |

## Threats and controls

| Threat                                                                                       | Control (enforced in code)                                                                                                                                                                                                                                                      | Where                                                                                         | Tested in                                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Prompts/code sent to a remote server via a malicious project setting or env var              | Endpoint must be loopback; remote requires the host in `ollama.allowedRemoteHosts` in **user** settings (legacy `allowRemoteHost` deprecated) and is shown as "REMOTE"                                                                                                          | `providers/ollama/endpoint.ts`, `cli/src/config/config.ts`                                    | `endpoint.test.ts`, e2e "refuses a remote endpoint"                               |
| A dependency, tool or MCP server phoning home                                                | Egress guard blocks every non-loopback TCP connection (before DNS) unless the host is user-allowlisted                                                                                                                                                                          | `core/src/security/egressGuard.ts`, `cli/src/gemmo/networkPolicy.ts`                          | `egressGuard.test.ts`, e2e "no non-loopback connection", `npm run verify:offline` |
| Hosted model used instead of a local one                                                     | Only the Ollama generator can be built; every request's model is verified as Gemma 4 from GGUF metadata; cloud tags refused                                                                                                                                                     | `core/contentGenerator.ts`, `providers/ollama/modelPolicy.ts`, `ollamaContentGenerator.ts`    | `modelPolicy.test.ts`, `ollamaContentGenerator.test.ts`, e2e                      |
| Misleading model alias (`ollama cp qwen gemma4:x`)                                           | Architecture metadata, not the name, decides                                                                                                                                                                                                                                    | `modelPolicy.ts`                                                                              | `modelPolicy.test.ts`                                                             |
| Model invents a tool or sends malformed arguments                                            | Unknown tools return "not found"; non-object arguments are marked and rejected before the tool is built; schema validation follows                                                                                                                                              | `converter.ts`, `scheduler/scheduler.ts`                                                      | e2e "malformed arguments", "unknown tool"                                         |
| Unapproved edits or commands                                                                 | Policy engine + approval prompts; headless default mode does not even offer mutating tools                                                                                                                                                                                      | upstream `policy/`, `scheduler/`                                                              | e2e "denies a shell command", "does not apply edits"                              |
| Workspace escape (`../`, absolute paths, symlinks)                                           | Paths are resolved and checked against workspace roots at execution time                                                                                                                                                                                                        | upstream `config.isPathAllowed`, `safety/built-in.ts`                                         | e2e "refuses to write outside the workspace", upstream safety tests               |
| Agent edits its own configuration to widen permissions                                       | `.gemmo` (and `.gemini`) paths, including Windows trailing-dot/space, ADS and 8.3 short-name spellings, always require confirmation                                                                                                                                             | `safety/built-in.ts`                                                                          | `built-in.test.ts`                                                                |
| Prompt injection in repository content                                                       | Content is data; approvals, policies and network policy are not influenced by model text; external tool output is wrapped in `<untrusted_context>`                                                                                                                              | upstream scheduler/policy, `prompts/gemmoSnippets.ts`                                         | e2e "keeps approvals in force after … injected instructions"                      |
| Runaway agent loop                                                                           | Loop detection (identical tool call repeated 5×, repeated content), per-prompt wall-clock budget (`model.maxRunMinutes`, default 30), optional session turn cap (`model.maxSessionTurns`, off by default)                                                                       | `core/client.ts`, `services/loopDetectionService.ts`                                          | e2e "time budget", upstream loop-detection tests                                  |
| Huge or hostile stream from the daemon                                                       | NDJSON line-size cap, schema validation per frame, idle timeout, truncation detection                                                                                                                                                                                           | `ndjson.ts`, `client.ts`                                                                      | `ndjson.test.ts`, `client.test.ts`                                                |
| Secrets leaking through diagnostics                                                          | `config list/get` redact secret-looking keys and MCP env/headers; endpoint URLs with credentials are rejected                                                                                                                                                                   | `cli/src/commands/gemmo.ts`, `endpoint.ts`                                                    | `gemmo.test.ts`, `endpoint.test.ts`                                               |
| Web browsing outside the network policy (upstream browser agent drives Chrome)               | The browser agent and its chrome-devtools-mcp dependency are removed; enabling it in settings only shows a notice                                                                                                                                                               | `core/src/agents/registry.ts`                                                                 | `registry.test.ts`, package smoke test                                            |
| `web_fetch` reaching hosts the user did not choose, the LAN or local services                | Off unless the user settings enable `tools.webFetch` with hosts; exact host match; redirects followed by hand and re-checked; private/loopback addresses refused after DNS resolution; every fetch asks for approval (not auto-approved in auto-edit mode); per-host rate limit | `core/src/tools/web-fetch.ts`, `cli/src/gemmo/networkPolicy.ts`, `policy/policies/write.toml` | `web-fetch.test.ts`, `networkPolicy.test.ts`                                      |
| Crafted ZIP writes outside the target through symlink entries (extension and skill installs) | Every entry is checked before extraction: symbolic links and escaping paths are refused and nothing is written                                                                                                                                                                  | `cli/src/utils/safeZip.ts`                                                                    | `safeZip.test.ts` (real archives)                                                 |
| Telemetry / update polling                                                                   | Usage statistics and update checks are forced off after settings merge                                                                                                                                                                                                          | `cli/src/config/settings.ts` (`applyGemmoInvariants`)                                         | `settings.test.ts`                                                                |

## Approval modes

- **Default:** edits and shell commands ask first. In headless runs nothing can
  ask, so mutating tools are not offered at all.
- **Auto-edit:** file edits inside the workspace are applied; shell commands
  still ask (headless: unavailable).
- **Plan:** read-only planning.
- **YOLO:** everything is auto-approved. The header shows a warning. Workspace
  boundaries, model verification and the network policy still apply, but _any_
  command the model chooses will run. Use only in disposable environments,
  ideally with the sandbox.

Pre-approve narrowly instead of using YOLO, e.g.
`--allowed-tools "run_shell_command(npm test)"` (prefix match) or a policy file
(see the upstream-compatible policy format under `~/.gemmo/policies/`).

Shell safe-command checks inspect variable/backtick expansion before parsing,
and do not auto-approve Git location overrides, no-index diffs or escaping file
operands. Redirected commands offer one-time approval: a command prefix cannot
bind the approved destination. Legacy saved prefix rules with broad redirection
permission are downgraded to confirmation; explicitly authored policy rules
retain their normal semantics.

Owner YOLO restrictions are checked in core and ACP, including subsequent mode
changes. Explicit tool/MCP exclusions override previously saved approvals within
the user tier; administrator tiers retain precedence. Read/search/list tool
responses carry repository provenance in the tracker even without wrapper
markup. Closing-tag escaping is case-insensitive, matching the tracker parser.
These checks supplement the policy boundary; they do not prove that repository
instructions or model responses are safe.

## Trusted folders

Project settings, MCP servers and `GEMMO.md` are only applied in folders you
have trusted (interactive prompt, `/permissions`, or `--skip-trust` /
`GEMINI_CLI_TRUST_WORKSPACE=true` for automation in a repository you control).
Headless runs in an untrusted folder stop with an explanation.

Launch overrides are applied before project settings or dotenv are read and
belong to one canonical workspace for that process. Other ACP roots use their
own trust decisions; an untrusted ACP session keeps project settings disabled
and restricted approval modes. Expected CLI/sandbox relaunches forward the
session grant explicitly. Shell, hook and MCP child environments cannot inherit
it through `GEMINI_CLI_TRUST_WORKSPACE`, even via explicit env overrides or with
redaction disabled. Restricted-mode and explicit environment denials still win.

Even in trusted folders, workspace settings cannot supply policy paths,
automatic tool approval lists (`tools.allowed`/`tools.core`, `mcp.allowed`),
trusted MCP flags or hook commands. Configure these in user or system settings.
Admin-tier policy paths require system scope or the explicit CLI flag. Trust
precedence uses canonical effective paths; explicit denials win ties.

Trusted project `.env` and `.gemmo/.env` files load only application keys in the
user/system `advanced.allowedProjectEnvVars` allowlist (empty by default).
Untrusted project dotenv files are ignored. Discovery stops at the selected
workspace; it never walks into parent projects. Files must be regular,
current-user-owned and not group/other writable, with canonical targets inside
their selected root. Agent, sandbox, loader, proxy, Git, executable-search and
temporary-directory controls remain blocked even if listed. Set those controls
in your shell or user settings. `tools.webFetch.*` is user-scope only; workspace
writes are refused.

Hook and shell children redact secret-looking environment variables by default;
repository settings cannot disable redaction or add exceptions. Workspace hook
settings remain ignored by the CLI. Core callers supplying project-hook metadata
must explicitly approve configuration fingerprints covering the event, matcher,
command, environment and timeout. Configuration changes invalidate approval;
legacy automatic name/command trust records do not authorize execution. This
does not attest every file a hook command might execute.

Ollama has a dedicated direct HTTP dispatcher, ignores global proxy
configuration and refuses redirects. Caller/prompt abort signals control request
deadlines; stream-idle time is counted while waiting for daemon frames, not
while the consumer is suspended. The TCP guard recognizes Node's non-decimal
string ports, and pre-checks do not allow external hosts before the guard is
installed.

Extension startup polling is disabled unless user settings opt in through
`extensions.checkForUpdates`. Built-in extension and skill Git traffic requires
an HTTPS URL with a user-allowlisted host. Subprocesses use controlled Git
configuration with proxies and redirects disabled; remote probes run outside
extension repositories so local URL rewrites cannot redirect them. GitHub
credentials are transient host-scoped headers rather than saved clone URLs. This
adds no runtime endpoints. User-approved arbitrary child processes remain
outside the in-process TCP guard and rely on approvals and optional OS
isolation.

Archive downloads separately validate each initial/redirect destination against
the owner's existing host allowlist, HTTPS without URL credentials and public
DNS. Their socket lookup repeats address validation to resist DNS rebinding.
JSON release requests and archive downloads attach `GITHUB_TOKEN` only to
`https://github.com` or `https://api.github.com` on port 443, never arbitrary
subdomains or archive CDN origins. Custom archive headers are discarded at the
first origin change. Downloads cap redirects at ten, idle waits at 30 seconds
and the complete transfer/validation chain at five minutes. Archives are staged
in a fresh `0700` directory with a `0600` file, then atomically renamed after
complete transfer. Failures remove staging and preserve the previous archive.
These changes introduce no runtime endpoints or automatic host opt-ins.

## Sandbox

Docker/Podman/runsc workspace binds add read-only repository `.gemmo`, Git
config (including conditional/nested includes), hook directories and Git pointer
files. Alias binds receive the same protections. Control ancestors are pinned as
mountpoints to prevent renaming them and recreating unprotected replacements.
The active checkout, Git index, objects and refs retain normal write access.
Linked worktrees require a matching backlink before shared Git metadata is
mounted; other worktrees' metadata stays read-only. Git submodule metadata under
`modules` is also read-only; submodule administration stays on the host.

Absent control paths are reserved with safe empty/default contents. Private
runtime leases serialize preparation and keep these bind sources alive across
concurrent sessions. Cleanup removes unchanged reservations after their last
holder exits; dead parent leases are pruned on the next launch. Symbolic links,
hardlinked control files, unmounted Git includes and conflicting control mounts
fail closed. New repository creation, worktree topology changes and persistent
config/hook changes are host operations. Explicit privileged runtime flags can
weaken OS isolation; writable source code can still affect later host execution.

Optional OS-level isolation (`--sandbox`, setting `tools.sandbox`):

- **macOS:** Seatbelt profiles (`sandbox-macos-*.sb`); `~/.gemmo` and credential
  files are write-/read-protected inside the sandbox.
- **Linux Bubblewrap:** Conventional host credential stores (SSH, cloud, Git,
  container, package-manager, Kubernetes, GnuPG and keyring directories) are
  masked even though bwrap retains a read-only root bind for command
  compatibility. Other host files remain visible to the same UID; treat bwrap as
  write/network isolation, not as a complete host confidentiality boundary.
- **Linux/macOS:** Docker or Podman with the locally built image
  `gemmo-sandbox:local` (`npm run build:sandbox`). Gemmo never pulls the default
  image (or any `:local` tag) from a registry. Network access inside the sandbox
  is **off** (an internal container network) unless
  `tools.sandbox.networkAccess` is true. Select the runtime with
  `GEMINI_SANDBOX=podman` or `=docker`; `--sandbox` alone auto-detects Docker
  first.

How inference works in the container sandbox: the whole CLI re-runs inside the
container, where `127.0.0.1` is the container itself and the host is
unreachable. The host process (outside the container, under the egress guard)
serves a Unix socket in the per-session, `0700` bridge directory that is mounted
into the container; `socat` re-exposes it as `127.0.0.1:11434` inside. The
bridge is an HTTP filter: only `GET /api/version`, `/api/tags`, `/api/ps` and
`POST /api/show`, `/api/chat` are forwarded. `pull`, `push`, `delete`, `create`,
`copy` and blob uploads get HTTP 403, because pull/push would make the host
daemon use the network on the container's behalf. Manage models on the host. The
container sandbox refuses a remote (opt-in) Ollama endpoint.

The bridge verifies and pins the session's Gemma model, validates JSON bodies,
pins `num_ctx`, caps `num_predict` and drops `keep_alive`. Unknown fields,
different model tags and malformed bodies are refused before proxying. Limits: 8
MiB request body, four concurrent upstream requests, 120-second idle and
300-second absolute upstream deadline. The socket is mode `0600`; settings are
mounted separately read-only. Google API credentials are not forwarded.

What the container gets: the project directory, separate writable state, a
read-only sanitized `settings.json` file and a read-only bridge socket
directory; nothing else from your home (no credentials, no `~/.config/gcloud`).
On **rootless Podman** the container runs with `--userns=keep-id` (your UID). On
**SELinux** hosts (Fedora, RHEL) Gemmo adds `--security-opt label=disable` for
that container instead of relabelling your project with `:z`; this removes
SELinux confinement of the container (other isolation is unchanged). To keep
SELinux confinement, pass your own `label=` option in `SANDBOX_FLAGS` (Gemmo
then adds none) and label the project for containers yourself (e.g.
`chcon -Rt container_file_t <project>`).

Verified (2026-11-11, Fedora 43, SELinux enforcing) with rootless Podman 5.8 and
rootful Docker 29: a prompt answered by `gemma4:12b` from inside the sandbox;
from inside the container, the internet, raw IPs and the host's Ollama port were
unreachable and `/api/pull`/`/api/delete` were refused. Not yet verified: Docker
Desktop on macOS (Unix-socket bind mounts across the VM boundary may not work
there), gVisor (`runsc`) and LXC.

macOS Seatbelt profiles: the `*-proxied` profiles only allow outbound
connections to the proxy on `localhost:8877`, which also blocks Ollama; use an
`*-open` profile, or have your proxy forward to Ollama. (Not verified on macOS.)

Without the sandbox, approved commands run with your user's full privileges. The
risk classification shown in approval prompts is advisory; it is not an
isolation boundary.

## Known limits (read these)

- **The egress guard covers main-process TCP only.** UDP and direct
  `dns.resolve*` calls are outside it. Child processes are outside the guard. An
  _approved_ shell command (e.g. `curl`, `npm install`) or a local MCP server
  process can use the network. Approval prompts and the sandbox's network-off
  default are the controls there.
- **Approval fatigue is real.** If you approve a command, it runs. Read what you
  approve; prefer narrow allowlists to YOLO.
- **The model can be wrong or manipulated.** Gemmo prevents unapproved
  _actions_, not wrong _answers_. Review diffs before committing.
- **Remote Ollama is not private.** With the opt-in, prompts and file contents
  travel to that host, unencrypted unless you use HTTPS.
- **Local attackers.** Anyone who can write to your home directory can change
  Gemmo's settings. `gemmo doctor` warns if `~/.gemmo` is accessible by
  group/other users (read, write or execute bits).
- **Sandbox coverage varies by platform**; see above. No universal OS isolation
  is claimed.
- **Dependency audit (2026-12-07).** The review reproduced eight affected
  packages (seven high, one low). Patched `cross-spawn` 7.1.2, `tar` 8.1.4 and
  `minimatch` 11.0.10 resolve those findings. Both the full audit and
  `--omit=dev` audit report zero known vulnerabilities after the lockfile
  update. This is a point-in-time registry result, not a guarantee that
  dependencies have no undiscovered defects. See the audit summaries below.
- **`@github/keytar` is deprecated but kept on purpose.** `npm install` warns
  that this optional native module is no longer maintained. It stores MCP server
  OAuth tokens and extension integrity records in the OS keychain (macOS
  Keychain, Linux Secret Service, Windows Credential Manager). Without it, Gemmo
  falls back to an AES-256-GCM file whose key is derived from the hostname and
  user name, so anyone who can read your files can decrypt it. Until a
  maintained keychain module or a properly keyed fallback replaces it, the OS
  keychain is the safer default.
- **No Google client code ships.** Gemmo uses only `@google/genai`'s _types_
  (erased at build time); the SDK's Gemini/Vertex clients and
  `google-auth-library` are not in the package, which the package smoke test
  checks. Gemmo's own Google sign-in, Code Assist and usage-statistics stand-ins
  have no network code; see docs/UPSTREAM.md.

### Pre-publication audit: 0.1.0-alpha.2 (2026-11-28)

The initial `npm audit --omit=dev` review reported 15 affected packages,
including 2 critical and 7 high findings. Remediation covers the full workspace
installation, including development dependencies:

- Removed `extract-zip`, which has no patched release. `extractZipSafely` now
  streams files using `yauzl` 3.4.0 after checking every archive entry. It
  refuses symlinks and escaping paths, rejects existing destination
  links/directories that are not real directories, creates files exclusively,
  and preserves only ordinary executable permissions. Failed extraction may
  leave partial files in the caller's disposable staging directory; existing
  files are never overwritten.
- Upgraded bundled `glob`/`minimatch`, Ajv and UUID to patched releases.
- Upgraded Vitest and its coverage provider to 4.1.12; pinned patched Vite 6.4.6
  to preserve Node.js 20 support. Vitest 4 no longer needs Tinypool.
- Patched transitive WebSocket, IP-address parsing, PostCSS, Nano ID,
  source-map, YAML and lint-tool dependencies with scoped overrides where
  needed. Removed unused `depcheck` and Google Artifact Registry auth tooling.

Verification commands: `npm audit --json` and `npm audit --omit=dev --json`.
Both reported **0 vulnerabilities on 2026-11-28**. Re-run these checks after any
lockfile change and before publishing; do not use `npm audit fix --force`
without reviewing compatibility changes.

### Review remediation (2026-12-07)

The December review found new advisories in the previously audited versions. The
lockfile now resolves `cross-spawn` 7.1.2, `tar` 8.1.4 and `minimatch` 11.0.10.
Their overrides use compatible ranges with patched minimums. The unused
`prebuild-install` override was removed. Tar 8 requires Node 22, matching the
runtime engine requirement; ordinary extraction and crafted symlink archives are
tested through the extension extraction entry point.

`npm audit --json` and `npm audit --omit=dev --json` report **0 vulnerabilities
on 2026-12-07**. CI and release retain their failing audit gate; no advisory is
waived by these changes.

## Privacy

Model-verification results are bound to `/api/tags` digests. Gemmo checks tag
identity before every new request and connection retry, brackets `/api/show`
metadata verification with identity checks, and revalidates replaced tags.
Missing digests or changes during verification/prepared-stream consumption fail
closed before inference. Legitimate Gemma 4 replacements refresh capabilities
and context limits. This uses the existing local metadata endpoints and adds no
network destination.

Ollama remains a trusted daemon: metadata checks cannot attest a malicious
server or atomically lock a tag between the final check and `/api/chat`. Avoid
replacing a tag while a request is starting; a changed prepared request must be
submitted again for fresh verification.

Gemmo sends no analytics, crash reports or update checks, and contacts no Google
service. Network traffic in normal operation is limited to the local Ollama
daemon. Settings cannot re-enable Google paths: OpenTelemetry export is forced
off (whatever `telemetry.*`, `GEMINI_TELEMETRY_*` or `OTEL_*` say), voice
transcription is local Whisper only, and Google-credential auth for MCP servers
and remote agents is refused. The voice dialog's optional Whisper model download
(from huggingface.co) only happens when you choose it, and is blocked unless you
add that host to `security.network.allowedHosts`. Two features cause internet
traffic on purpose, and only when you use them: `gemmo models pull` asks
_Ollama_ to download a model from its registry, and `web_fetch` downloads a
page, but only after you enable it in your user settings (`tools.webFetch`),
only from the hosts you list there, and only after you approve each fetch.

Gemmo stores a V8 compile cache (bytecode of its own bundled code, no user data)
in `~/.gemmo/cache/compile` (mode 0700) to start faster; deleting it is safe,
and `NODE_DISABLE_COMPILE_CACHE=1` turns it off.

The CLI bypasses telemetry export configuration parsing, including malformed
legacy target, protocol and header values. It does not retain configured export
destinations, credentials or output files in the runtime telemetry config. Local
usage counters remain available. Legacy cloud environment flags cannot persist a
Google authentication choice into the owner's settings.

Local data: settings and trust decisions in `~/.gemmo/`, session transcripts
under `~/.gemmo/tmp/<project>/chats/` (they contain your prompts, model replies
and tool results). Delete a session with `gemmo sessions delete <id>`, or remove
`~/.gemmo/tmp/` entirely.

Transcripts are **plaintext**. New stored history uses best-effort secret
redaction by default through user/system `security.redactTranscripts: true`.
Repository settings cannot disable it. Credential fields, dotenv assignments,
authorization values, private keys and known token formats are redacted during
serialization, without modifying live tool results or model requests. Prompt
logs, checkpoints, cached summaries and optional context traces share this
setting. Resuming uses the redacted stored context. Unrecognized secrets may
remain; tool/blob spill files intentionally retain their original contents.

The default retention is 30 days, swept when a project is opened; inactive
projects are not currently swept globally. Chat directories are created with
mode `0700` and transcript files with `0600`. Runtime directories, tool/blob
spills, prompt logs, checkpoints and registry state also use private modes
independent of umask; old modes are tightened on access. Linked state files and
symlink state directories are refused, and writes fail if storage cannot be made
private. Prompt logs and checkpoints use private sibling files and atomic
rename, preserving the last complete file on failure. These POSIX modes are not
encryption.

Policy-integrity approvals use a cross-process lock around the complete
read/modify/write operation and private atomic replacement. A malformed existing
cache prevents acceptance instead of being overwritten. Bwrap argument files are
created exclusively with mode `0600` in a fresh `0700` per-command temporary
directory, removed after command completion or setup failure.

Terminal debug shortcuts (F8 snapshot, F6 start recording, F7 stop recording)
save under `<project-runtime>/debug/session-<session-id>/`, normally
`~/.gemmo/tmp/<project>/debug/session-<session-id>/`. The JSON export and
snapshot text companion are reserved with mode `0600` before Ink writes them;
the session directory is `0700`. They contain screen content without transcript
redaction. The repository working directory receives no debug exports. These
files remain until explicitly removed or their project runtime directory is
deleted.

User/system settings can explicitly opt out of pattern redaction. Set
`GEMMO_REDACT_TRANSCRIPTS=1` in your shell to replace whole message/tool
payloads, arguments and summaries before writing them to disk. This reduces
resumable context: session IDs, model/tool names, timestamps and other
structural metadata remain. It does not redact old transcripts, exported logs or
already-made backups. `config get` recursively redacts secret-looking leaves and
MCP env/header values.

### Review dependency update (2026-12-01)

The lockfile pins `cross-spawn` 7.1.0, addressing the Windows batch-argument
injection advisory
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
Windows remains unsupported. The runtime baseline moves to Node.js 22, and the
native `node-pty` build fallback is removed in favor of the prebuilt
implementation. Re-run both audit commands above before publication; an install
summary alone is not release evidence.
