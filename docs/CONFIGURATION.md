# Configuration

Gemmo reads JSON settings files (comments allowed) and environment variables.
Settings are validated against a schema; invalid values are reported with the
file and key at startup. Use `gemmo config list|get|set` to inspect and change
them safely.

## Files and precedence

Highest precedence first:

1. Command-line flags (`--model`, `--approval-mode`, `--sandbox`, …)
2. Environment variables (below)
3. **System settings** (administrator overrides): `/etc/gemmo/settings.json`,
   `/Library/Application Support/Gemmo/settings.json` (macOS),
   `C:\ProgramData\gemmo\settings.json` (Windows); override with
   `GEMMO_SYSTEM_SETTINGS_PATH`
4. **Project settings:** `<project>/.gemmo/settings.json` — only in trusted
   folders
5. **User settings:** `~/.gemmo/settings.json`
6. **System defaults:** `system-defaults.json` next to the system settings
7. Built-in defaults

`gemmo config set <key> <value>` writes user settings by default
(`--scope workspace` for the project file).

### Non-overridable settings

Applied after merging; no settings file can change them:

| Key                                                                | Forced value   | Reason                       |
| ------------------------------------------------------------------ | -------------- | ---------------------------- |
| `security.auth.selectedType`                                       | `ollama-local` | There is no hosted back-end. |
| `privacy.usageStatisticsEnabled`                                   | `false`        | No telemetry.                |
| `general.enableAutoUpdate`, `general.enableAutoUpdateNotification` | `false`        | No update polling.           |

Legacy `CLOUD_SHELL` and `GEMINI_CLI_USE_COMPUTE_ADC` variables do not select or
persist an authentication method. Startup uses the Ollama auth invariant without
rewriting an imported auth choice in the owner's settings file.

Telemetry export configuration (`telemetry.*`, `GEMINI_TELEMETRY_*`, `OTEL_*`)
is ignored at runtime, including malformed target, protocol or header values.
These inputs cannot enable exporters or telemetry output files and cannot
prevent local startup. Local usage counters and `/stats` remain available.

### User-scope-only settings

These are honoured **only** in `~/.gemmo/settings.json`, because a cloned
repository must not be able to change them:

- `ollama.allowRemoteHost` (deprecated)
- `ollama.allowedRemoteHosts`
- `security.network.allowedHosts`
- `tools.webFetch` (`enabled`, `allowedHosts`)
- remote MCP server hosts (a remote server declared in project settings is
  blocked until its host is in your user allowlist)

### Permission settings scopes

Folder trust allows project customization; it does not let repository settings
grant tool permissions. The following keys are ignored in project settings:
`policyPaths`, `adminPolicyPaths`, `tools.allowed`, `tools.core`, `mcp.allowed`,
`mcpServers.*.trust`, and `hooks`. Set permissions in user or system settings,
or use the corresponding CLI flags. `adminPolicyPaths` is accepted only from
system settings, system defaults or `--admin-policy`; user settings cannot
create Admin-tier rules. A project may still define an MCP server, but cannot
mark it trusted or inherit trust when replacing a user-defined server.

Project settings also cannot set `advanced.allowedProjectEnvVars`,
`security.environmentVariableRedaction`, `security.redactTranscripts` or
`extensions.checkForUpdates`.

Owner settings that disable YOLO are enforced in core and ACP, including mode
changes after startup. ACP omits unavailable YOLO modes. Explicit tool and MCP
exclusions outrank saved "always allow" approvals; administrator policy tiers
retain their normal precedence.

## Gemmo settings

| Key                             | Default                  | Description                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model.name`                    | `gemma4:12b`             | Ollama tag of the default model. Must be installed and verified as Gemma 4. Upstream Gemini names (`auto`, `gemini-*`) resolve to the default.                                                                                                                                         |
| `model.maxRunMinutes`           | `30`                     | Active-time budget for one prompt, including model requests, retries and tool execution. Starts with the request and excludes approval waits. `0` disables. Fractions allowed.                                                                                                         |
| `model.checkCitedFiles`         | `true`                   | If a final answer cites 1–3 existing workspace files that were not opened (read, written, edited, or shown with matching lines by `grep_search`) during the request, ask the model once to open them and correct the answer. Files named in your prompt are exempt.                    |
| `model.maxSessionTurns`         | `-1`                     | Maximum turns per session (`-1` = unlimited).                                                                                                                                                                                                                                          |
| `ollama.endpoint`               | `http://127.0.0.1:11434` | Ollama URL, `OLLAMA_HOST` style (`host`, `host:port` or URL). Must be loopback unless the host is in `allowedRemoteHosts`.                                                                                                                                                             |
| `ollama.allowRemoteHost`        | `false`                  | **User settings only.** Deprecated legacy opt-in for a non-loopback daemon. Prefer `allowedRemoteHosts`.                                                                                                                                                                               |
| `ollama.allowedRemoteHosts`     | `[]`                     | **User settings only.** Explicit allowlist of non-loopback daemon hosts. Prompts and file contents sent there leave this machine.                                                                                                                                                      |
| `ollama.numCtx`                 | `32768`                  | Context window allocated on the daemon (min 8192, capped at the model's maximum). Gemma 4 caches every token only in a few layers (12B: ≈18 KiB per token). `gemmo doctor` suggests a size that fits this machine; onboarding uses it for the first session when you have not set one. |
| `ollama.think`                  | `auto`                   | Gemma 4 thinking: `auto` (follow the agent; never on internal calls such as compression), `on`, `off` (faster). Ignored for models without the capability.                                                                                                                             |
| `ollama.keepAlive`              | `10m`                    | How long Ollama keeps the model loaded after a request.                                                                                                                                                                                                                                |
| `ollama.requestTimeoutMs`       | `300000`                 | Max wait for the first byte (includes model load).                                                                                                                                                                                                                                     |
| `security.network.allowedHosts` | `[]`                     | **User settings only.** External hosts Gemmo itself may contact, e.g. `["mcp.example.org", "*.corp.example"]`.                                                                                                                                                                         |
| `tools.webFetch.enabled`        | `false`                  | **User settings only.** Register `web_fetch`, which downloads a page on this machine. Each fetch asks for approval.                                                                                                                                                                    |
| `tools.webFetch.allowedHosts`   | `[]`                     | **User settings only.** Hosts `web_fetch` may download from, matched exactly (e.g. `["docs.python.org"]`; subdomains are not included). The network policy opens these hosts while web fetch is enabled.                                                                               |
| `experimental.enableAgents`     | `false`                  | Enable sub-agents (`invoke_agent`). Each sub-agent runs extra local inference.                                                                                                                                                                                                         |
| `general.topicUpdateNarration`  | `false`                  | Structured progress updates via an extra tool.                                                                                                                                                                                                                                         |
| `general.defaultApprovalMode`   | `default`                | `default`, `auto_edit` or `plan`. YOLO is only available via `--approval-mode yolo`.                                                                                                                                                                                                   |
| `tools.sandbox`                 | `false`                  | `true`, a command (`docker`, `podman`, `sandbox-exec`) or an object `{ enabled, command, image, networkAccess, allowedPaths }`.                                                                                                                                                        |
| `context.fileName`              | `GEMMO.md`               | Project instruction file name(s). Set `["GEMMO.md", "GEMINI.md"]` to opt into reading an existing `GEMINI.md`.                                                                                                                                                                         |
| `mcpServers`                    | `{}`                     | MCP servers (see below).                                                                                                                                                                                                                                                               |

All other upstream settings (UI, keybindings, file filtering, hooks, policies,
…) keep their upstream meaning; `gemmo config list` shows the effective values
and the settings dialog (`/settings`) documents each one.

## ACP sessions

`--skip-trust` applies to the launch workspace before its first settings/dotenv
snapshot. The legacy `GEMINI_CLI_TRUST_WORKSPACE=true` input is consumed into
the same process-local grant. Dotenv cannot set this launch-only variable. It is
not a global bypass for other directories: ACP sessions in another workspace use
that directory's owner trust rules. Use `/permissions` to persist trust when
needed. Explicit restricted-mode or `GEMINI_CLI_TRUST_WORKSPACE=false` denials
remain stronger than the launch flag.

ACP clients supply a working directory when creating or loading a session. Both
operations reload the settings for that directory, including current user
settings, so switching projects or resuming after a settings edit uses the
appropriate model, context window and permission settings. The launch
directory's settings are not reused for other projects. Remote Ollama endpoints
still require the host in `ollama.allowedRemoteHosts` in user settings (legacy
`ollama.allowRemoteHost: true` is deprecated); a workspace value cannot grant
that permission. The default backend is Ollama on both paths.

Set `GEMMO_HOME` before starting the process to relocate owner state. ACP keeps
global config and runtime files on the native filesystem, including relocated
paths, even when the client advertises filesystem capabilities for a root that
contains them. Ordinary workspace files can continue through the client.

## Container sandbox image

Build the default `gemmo-sandbox:local` image from this source checkout:

```bash
npm ci
npm run build:sandbox
# Or choose the runtime explicitly:
GEMINI_SANDBOX=podman npm run build:sandbox
```

The helper chooses a working Docker or Podman daemon. Dependency installation,
bundling and root `npm pack` happen inside the builder; host workspace packages
and generated output are excluded. The runtime installs that root tarball with
dependency scripts disabled and runs as `node`. The legacy `-s` build option is
accepted, but host install/build is always skipped. Custom files and image names
remain available through `--dockerfile`/`--image`; `BUILD_SANDBOX_FLAGS` accepts
quoted arguments without executing a shell. Builds never prune shared images.

When `BUILD_SANDBOX` is explicitly enabled for a source CLI launch, Gemmo
locates the source checkout from its root manifest and build script. Checkout
and custom Dockerfile paths are passed literally with an explicit working
directory, so spaces and shell metacharacters do not become commands. Installed
packages omit the build script; build the image from source instead. Podman
session auth uses a private per-run empty file that is removed on exit or
failure.

The image includes Bash, Git, Python, ripgrep, curl, jq, less, procps, rsync,
unzip and the `socat` Ollama bridge. It omits C/C++ compilers, make, GitHub CLI
and extra network diagnostics. Projects needing additional tools can extend the
image in their own Dockerfile, install the tools as root, then restore
`USER node` and select the image through `tools.sandbox.image`. Native shell
PTYs use prebuilt packages; the container has no desktop keyring service.

Both stages pin the same Node 22 Bookworm multi-platform image digest.
Dependabot checks Docker weekly. OS packages are resolved from Debian at build
time, so this is not a byte-for-byte reproducible image. Rebuild and review base
updates regularly. Image builds may download dependencies; running the sandbox
keeps the existing network-off default and uses the filtered host Ollama bridge.
The default local image is never pulled automatically by Gemmo at runtime.

Container workspaces keep source files and ordinary Git status/add/commit/branch
operations writable. Repository `.gemmo`, Git config/includes, hooks and
worktree pointers are read-only, including through extra workspace aliases.
Create new repositories, change worktree topology or update persistent
hooks/config on the host. Submodule administration also stays on the host.
Linked worktrees must have matching metadata backlinks. Symlinked or hardlinked
control files and config includes outside mounted paths are refused. Git
discovery scans at most 64 config files and 10,000 protected entries.

Startup reserves missing control paths; unchanged reservations are removed when
the last concurrent sandbox releases them. A private `sandbox-mounts` ledger in
the global Gemmo runtime directory coordinates these leases and prunes dead
parents at the next launch. Host changes to reserved files are preserved. Python
sandbox virtual environments use private per-session state instead of a writable
alias into project `.gemmo`. Already granted checkouts under `.gemmo/worktrees`
retain their source access and protect their own settings.

## Environment variables

| Variable                                                   | Effect                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GEMMO_OLLAMA_HOST`, `OLLAMA_HOST`                         | Ollama endpoint (first one set wins; overrides `ollama.endpoint`).                                    |
| `GEMMO_MODEL`                                              | Default model (below `--model`, above `model.name`). `GEMINI_MODEL` is ignored.                       |
| `GEMMO_HOME`                                               | Directory used instead of your home directory for `~/.gemmo`.                                         |
| `GEMMO_SYSTEM_SETTINGS_PATH`, `GEMMO_SYSTEM_DEFAULTS_PATH` | Alternative system settings files.                                                                    |
| `GEMMO_EGRESS_REPORT=1`                                    | Print every blocked outbound connection to stderr.                                                    |
| `GEMINI_CLI_TRUST_WORKSPACE=true`                          | Treat the current folder as trusted (automation in repositories you control). Same as `--skip-trust`. |
| `GEMINI_SANDBOX`                                           | Sandbox command override (upstream name).                                                             |
| `NO_COLOR`                                                 | Disable colours.                                                                                      |

`GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_CLOUD_PROJECT` and other Google
variables are ignored for inference.

### Project environment files

In a trusted workspace, Gemmo checks `<workspace>/.gemmo/.env`, then
`<workspace>/.env`. It does not search parent directories. Home `.env` locations
remain owner-controlled fallbacks. Files must be regular files owned by the
current user, without group/other write permission; symlink files and canonical
targets outside their selected root are refused.

Trusted project files load only application keys listed in user or system
settings, for example:

```json
{ "advanced": { "allowedProjectEnvVars": ["APP_MODE", "APP_DATA_DIR"] } }
```

The default list is empty. Untrusted project files are ignored. Agent, sandbox,
loader, proxy, Git, executable-search and temporary-directory controls remain
blocked even if listed. Existing shell variables take precedence, and
`advanced.excludedEnvVars` still excludes selected keys. Review an existing
project `.env` before opting in to its keys.

Shell and hook children redact secret-looking environment variables by default.
The workspace trust variable is always removed from shell, hook and MCP child
environments, including explicit env overrides and redaction allowlists. CLI and
sandbox relaunches in the selected workspace instead carry `--skip-trust` as an
argument. An explicitly selected worktree becomes the launch grant's workspace.
Only user/system settings can change `security.environmentVariableRedaction`;
project settings cannot disable it or add exceptions. Explicit environment
values in an owner-configured hook remain part of that reviewed hook.

### Stored history privacy

`security.redactTranscripts` defaults to `true`. User or system settings can set
it to `false` when retaining complete history is necessary; project settings
cannot change it. New transcript records, prompt logs, checkpoints, cached
context summaries and optional context traces redact common credential fields,
dotenv assignments, authorization values, private keys and known token formats.
Ordinary message structure and non-secret text remain resumable. Live requests
and tool results are unchanged. Resumed history uses the redacted stored copy.

Runtime state directories use `0700`; persisted files and tool/blob spills use
`0600`. Existing permissions are tightened when accessed through these storage
paths. State files must be regular owner-controlled files; linked files and
symlink state directories are refused. Logs and checkpoints are replaced
atomically. Spills preserve the original data for later reads in private files.
Pattern-based redaction is best effort, and old records/backups are not
retroactively sanitized. `GEMMO_REDACT_TRANSCRIPTS=1` retains the stronger
legacy option that replaces whole transcript payloads and tool arguments.

## Project instructions (`GEMMO.md`)

Markdown with project conventions, build/test commands and constraints. Gemmo
loads `GEMMO.md` files from the project (and `~/.gemmo/GEMMO.md` for global
preferences) into the system prompt. `/memory list` shows which files are in
use; `/memory reload` re-reads them. Instructions are guidance for the model,
not a security boundary.

## Ignoring files

`.gemmoignore` (gitignore syntax) hides files from Gemmo's file tools in
addition to `.gitignore`.

## MCP servers

```jsonc
{
  "mcpServers": {
    // Local stdio server: runs as a child process.
    "files": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
    },
    // Remote server: its host must also be in security.network.allowedHosts
    // (user settings), or the connection is blocked.
    "remote": { "httpUrl": "https://mcp.example.org/mcp" },
  },
}
```

MCP is off until you configure a server. MCP tool calls go through the same
approval flow as built-in tools; MCP output is treated as untrusted.

## Hooks

Hooks (`hooks` setting) run commands at agent lifecycle events. They execute
with your privileges. Configure them in user or system settings; hook commands
from project settings are ignored even in trusted folders. Installed extension
hooks have their own extension trust flow. See the `/hooks` dialog for
configured hooks.

Core callers supplying project-hook metadata must explicitly approve the hook
configuration. Approvals bind the event, matcher, command, environment and
timeout to a versioned fingerprint. Legacy automatically trusted name/command
records do not authorize execution. These fingerprints cover hook configuration,
not every file a hook command might read or execute.

## Extension and skill Git traffic

Startup extension checks are off by default. To enable them, set
`extensions.checkForUpdates: true` in user settings. Each remote host must also
be in the user `security.network.allowedHosts` list. Per-extension `autoUpdate`
applies only with this startup opt-in. Explicit update commands still work,
subject to the same network policy.

Remote extension/skill installs and Git update probes accept HTTPS only.
Embedded URL credentials, SSH and alternate Git transports are refused. Existing
SSH-installed extensions need an HTTPS source to update. Git children cannot
inherit proxies or global URL rewrites, and remote probes run outside extension
Git configuration. Redirects are disabled. Optional GitHub credentials are
passed as transient host-scoped headers rather than saved clone URLs.

Extension archive downloads follow at most ten redirects. Every hop must be
HTTPS without embedded credentials, resolve to public addresses and have a host
already approved in user `security.network.allowedHosts`. No host is added
automatically. `GITHUB_TOKEN` is sent only to the default HTTPS origins
`github.com` and `api.github.com`; archive CDN hosts receive no automatic token.
Caller-supplied headers are dropped when a redirect changes origin. Downloads
have a 30-second idle timeout and a five-minute total deadline covering the
redirect chain. A complete archive replaces its destination atomically; failed
transfers remove private staging and preserve an existing destination.

## Skills

Agent skills are folders with a `SKILL.md` under `~/.gemmo/skills/` or
`<project>/.gemmo/skills/`. Manage them with `gemmo skills` or `/skills`.

## Example user settings

See [examples/settings.example.json](examples/settings.example.json).
