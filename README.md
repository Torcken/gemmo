# Gemmo - the local agent for Gemma 4

**A local-first coding agent powered by Gemma 4 and Ollama.**

<p align="center">
  <a href="https://github.com/Torcken/gemmo/actions/workflows/ci.yml"><img src="https://github.com/Torcken/gemmo/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.1.0--alpha.4-orange" alt="Version: 0.1.0-alpha.4" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&amp;logoColor=white" alt="Node.js: 20+" /></a>
  <a href="docs/IMPLEMENTATION_STATUS.md"><img src="https://img.shields.io/badge/platforms-Linux%20%7C%20macOS-lightgrey" alt="Platforms: Linux and macOS" /></a>
  <a href="docs/OLLAMA.md"><img src="https://img.shields.io/badge/inference-Gemma%204%20via%20Ollama-black" alt="Inference: Gemma 4 via Ollama" /></a>
</p>

<p align="center">
  <img src="icons/128px/Gemma4_2b_icon128px.png" alt="Gemma 4 E2B" width="128" height="128" />
  <img src="icons/128px/Gemma4_4b_icon_128px.png" alt="Gemma 4 E4B" width="128" height="128" />
  <img src="icons/128px/Gemma4_12b_icon_128px.png" alt="Gemma 4 12B" width="128" height="128" />
  <img src="icons/128px/Gemma4_26b_icon_128px.png" alt="Gemma 4 26B A4B" width="128" height="128" />
  <img src="icons/128px/Gemma4_31b_icon_128px.png" alt="Gemma 4 31B" width="128" height="128" />
</p>

<p align="center">
  <img src="screenshot.png" alt="Gemmo terminal interface" />
</p>

<div align="justify">

Gemmo is a terminal coding agent that reads your repository, explains code,
proposes and applies edits, runs approved commands and tests, and reports what
actually happened. All inference runs on your own machine through
[Ollama](https://ollama.com) using **verified Gemma 4 models only** — no _Google
account_, no _API key_, _no cloud subscription_, _no telemetry_.

</div>

<div align="justify">

> **Status: 0.1.0-alpha.4.** Gemmo works end to end with a local Gemma 4 model,
> but it is early software. Read the
> [known limitations](docs/IMPLEMENTATION_STATUS.md#known-limitations) before
> relying on it.

</div>

<div align="justify">

Gemmo is a fork of Google's open-source
[Gemini CLI](https://github.com/google-gemini/gemini-cli) (Apache-2.0). It keeps
the terminal UI, agent loop, tools, approvals, sandboxing and MCP support, and
replaces hosted inference with a local Ollama provider. It is an independent
project. Gemmo is not affiliated with Google. Gemma is a registered trademark
owned by Google LLC. See [NOTICE](NOTICE) and
[docs/UPSTREAM.md](docs/UPSTREAM.md).

</div>

## Why Gemmo ?

- **Your code stays on your machine.** The inference endpoint must be a loopback
  address unless _you_ opt in, and a process-wide egress guard blocks every
  other TCP connections opened by the main Node.js process. Child processes, UDP
  and DNS resolver traffic require OS sandbox controls.
- **Gemma 4 only, verified from metadata.** Models are checked against their
  GGUF architecture (`gemma4`) — not their name — and cloud-backed tags are
  always refused.
- **Nothing risky runs without approval.** Edits and shell commands go through
  the permission engine; malformed or unknown tool calls are never executed;
  writes outside the workspace are refused.
- **Honest reporting.** The agent is instructed (and tested) to report only
  results that tool output confirms.

## How to start ?

<div align="justify">

You need **Node.js 22+**, **git** and **Ollama** (a recent release with Gemma 4
support). Even the smallest model, `gemma4:e2b`, needs about 7 GB that the model
can use: a GPU with 8 GB or more, a Mac with 12 GB of RAM or more (Macs with 8GB
cannot run Gemma 4), or about 9 GB of free RAM for slow CPU inference.
`gemma4:12b` (the default) wants roughly 11 GB at a 32K context. On first start
Gemmo recommends a model for your machine and sizes the context window to fit
it; `gemmo doctor` shows the window that fits later on.

</div>

```bash
# 1. Install and start Ollama: https://ollama.com/download
ollama serve            # skip if the Ollama app is already running

# 2. Download a Gemma 4 model (one-time, several GB). Optional: on first
#    start Gemmo detects your RAM/GPU, recommends a model and offers to
#    download it (`gemmo models list` shows the recommendation too).
ollama pull gemma4:12b  # or: ollama pull gemma4:e4b  (smaller, faster)

# 3. Install Gemmo globally so `gemmo` is available in your terminal
npm install -g gemmo

# 4. Check your environment (--load also proves Ollama can run the model)
gemmo doctor --load

# 5. Use it in a project
cd /path/to/your/project
gemmo
```

<div align="justify">

**Use `npm install -g gemmo` to install the terminal application.** The `-g`
flag installs it globally, making the `gemmo` command available from any project
directory. The npm website's `npm i gemmo` command installs it locally in the
current directory's `node_modules`; launch that installation with `npx gemmo` or
`./node_modules/.bin/gemmo` from that directory.

</div>

<div align="justify">

If you pulled `gemma4:e4b` instead of the default, select it once:
`gemmo models use gemma4:e4b`.

</div>

<div align="justify">

Gemmo supports **Linux**, **macOS** and **Windows** (x64). CI smoke-tests all
three platforms against a mock Ollama server, and release tags additionally
publish a standalone `gemmo.exe` (`gemmo-windows-x64.zip`) built by the
`Native binary` workflow.

</div>

### Apple Silicon Macs (ARM64): Ollama MLX

<div align="justify">

On Apple Silicon Macs, select an explicit Ollama MLX variant, such as
`gemma4:e4b-mlx` or `gemma4:12b-mlx`. Ollama runs the MLX engine; Gemmo uses the
same local Ollama API. A maintainer has reported a successful E4B MLX coding
workflow on an Apple M1 with 16 GB RAM running macOS Ventura. On Apple Silicon
with at least 16 GB RAM, first-run onboarding and `doctor` now suggest E4B MLX;
existing model selections are preserved. Calibrated MLX memory profiles remain
pending, so verify loading on your machine. See
[Ollama's MLX guide](https://ollama.com/blog/mlx-performance) and
[model requirements](docs/OLLAMA.md#apple-silicon-arm64-and-mlx).

</div>

```bash
ollama pull gemma4:e4b-mlx
gemmo models info gemma4:e4b-mlx
gemmo models use gemma4:e4b-mlx
gemmo doctor --load
gemmo
```

### From source

Use Node.js 22 or newer. `npm ci` installs dependencies and Git hooks; build the
bundle explicitly before linking. Git URL installs are not supported: use a
published package, a packed tarball, or the checkout workflow below.

```bash
git clone https://github.com/Torcken/gemmo.git
cd gemmo
npm ci
npm run build
npm run bundle
npm link                # puts `gemmo` on your PATH (or: node bundle/gemmo.js)
```

<div align="justify">

Without `npm link`, run `./start.sh` from the checkout
(or`/path/to/gemmo/start.sh` from your project): it checks Node.js and Ollama,
rebuilds the bundle when the sources changed, and passes any arguments to Gemmo.
It never installs or downloads anything.

</div>

## Gemmo Commands List

<div align="justify">

Run terminal commands from your project directory. Use `gemmo --help`
or`gemmo <command> --help` for all options and subcommands. See the
[command reference](docs/COMMANDS.md) for full details.

</div>

### Terminal commands

| Command                                         | Description                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `gemmo`                                         | Start an interactive session in the current project.                                                               |
| `gemmo "<prompt>"`                              | Start an interactive session with an initial prompt.                                                               |
| `gemmo run "<task>"`                            | Run one task in headless mode and exit; also available as `gemmo -p "<task>"`.                                     |
| `gemmo --help`                                  | Show command-line help.                                                                                            |
| `gemmo --version`                               | Print the installed version.                                                                                       |
| `gemmo doctor [--json] [--load]`                | Check Node.js, hardware, Ollama, models, context and security; `--load` also checks that the selected model loads. |
| `gemmo status [--json]`                         | Show the effective model, endpoint, project, approval mode and sandbox status.                                     |
| `gemmo models list [--all] [--json]`            | List verified installed models; `--all` includes rejected models and reasons.                                      |
| `gemmo models info <tag> [--json]`              | Show model metadata, capabilities and verification results.                                                        |
| `gemmo models pull <tag>`                       | Download a Gemma 4 model through Ollama.                                                                           |
| `gemmo models use <tag>`                        | Verify a model and save it as the user default.                                                                    |
| `gemmo config list [--json]`                    | Show effective settings with secrets redacted.                                                                     |
| `gemmo config get <key>`                        | Read a setting, such as `ollama.numCtx`.                                                                           |
| `gemmo config set <key> <value>`                | Validate and save a setting; optionally specify `--scope user` or `--scope workspace`.                             |
| `gemmo init [--force]`                          | Create `GEMMO.md` and `.gemmo/settings.json`; `--force` permits replacement and backs up `GEMMO.md`.               |
| `gemmo sessions list`                           | List saved sessions for the current project.                                                                       |
| `gemmo sessions resume <id-or-index-or-latest>` | Resume a saved session.                                                                                            |
| `gemmo sessions delete <id-or-index> [--yes]`   | Delete a saved session; `--yes` is required without an interactive terminal.                                       |
| `gemmo mcp …`                                   | Manage MCP server connections.                                                                                     |
| `gemmo extensions …`                            | Manage extensions from local paths or Git URLs.                                                                    |
| `gemmo skills …`                                | Manage agent skills.                                                                                               |
| `gemmo hooks …`                                 | Manage hooks.                                                                                                      |

### Common session options

| Option                     | Description                                                                |
| -------------------------- | -------------------------------------------------------------------------- |
| `--model <tag>`            | Select a verified Gemma 4 model for this session.                          |
| `--approval-mode <mode>`   | Choose `default`, `auto_edit`, `plan` or `yolo`.                           |
| `--allowed-tools "<tool>"` | Allow a specific tool or command, such as `"run_shell_command(npm test)"`. |
| `--sandbox`                | Run tools in the configured sandbox.                                       |
| `--resume latest`          | Resume the most recent session.                                            |
| `--output-format <format>` | Choose `text`, `json` or `stream-json` output.                             |
| `--debug`                  | Enable debug output.                                                       |

<div align="justify">

Headless runs (`run`/`-p`) cannot ask for approval, so they only offer read-only
tools unless you pass `--approval-mode auto_edit` (edits) or allow specific
commands, e.g. `--allowed-tools "run_shell_command(npm test)"`.

Piped input is read through EOF, including producers that take time to send
their first byte. It is prepended to the prompt and limited to 8 MiB at a
complete UTF-8 character boundary, with a warning on truncation. For automation
without input, close stdin (for example, `gemmo -p "<task>" </dev/null`).
Sandbox relaunch sends piped content through stdin rather than adding it to
process arguments.

Unexpected headless rejections return a failure exit code. SIGINT and SIGTERM
allow up to five seconds for cleanup before forcing exit, with codes 130 and 143
respectively.

</div>

### In-session slash commands

| Command                                          | Description                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `/help`                                          | Show available slash commands and keyboard shortcuts.                          |
| `/model [<tag> [--persist]]`                     | List or switch verified local Gemma 4 models; `--persist` saves the selection. |
| `/stats`                                         | Show session statistics and token usage.                                       |
| `/clear`                                         | Clear the screen and conversation.                                             |
| `/compress`                                      | Summarize the conversation with the local model to free context.               |
| `/memory list`, `/memory reload`, `/memory show` | Inspect or reload project instruction files.                                   |
| `/permissions`                                   | Manage folder trust.                                                           |
| `/policies`                                      | Show active approval policies.                                                 |
| `/tools [desc]`                                  | List available tools, optionally with descriptions.                            |
| `/mcp`                                           | Show MCP server status.                                                        |
| `/chat`, `/resume`                               | Save, list or resume conversation checkpoints.                                 |
| `/restore`                                       | Restore files from a checkpoint when checkpointing is enabled.                 |
| `/init`                                          | Ask the model to analyze the project and draft `GEMMO.md`.                     |
| `/settings`                                      | Open the settings dialog.                                                      |
| `/theme`, `/editor`, `/vim`                      | Configure interface preferences.                                               |
| `/quit`                                          | Exit the session.                                                              |

<div align="justify">

The available slash commands depend on enabled features; `/help` shows the
current list. Press **Shift+Tab** to cycle approval modes, **Ctrl+C** to cancel
a request, and **Ctrl+C** twice on an empty prompt to exit.

</div>

## Project instructions

<div align="justify">

Put project conventions in a `GEMMO.md` at the repository root (`gemmo init`
creates a template). Gemmo reads it at the start of each session. It does
**not** read `GEMINI.md` or `~/.gemini/` — your Gemini CLI configuration is
never imported implicitly.

</div>

## Choosing a model

| Tag          | Class              | Notes                                      |
| ------------ | ------------------ | ------------------------------------------ |
| `gemma4:e2b` | experimental       | ~7 GB memory; limited tool-use reliability |
| `gemma4:e4b` | lightweight        | ~7 GB memory; good on laptops              |
| `gemma4:12b` | standard (default) | ~11 GB memory; best balance in our tests   |
| `gemma4:26b` | advanced           | ~20 GB memory                              |
| `gemma4:31b` | high capability    | ~24 GB memory                              |

<div align="justify">

Memory figures are approximate for Q4 quantization at a 32K context. Bigger is
not always better: on modest hardware a smaller model with a sensible
`ollama.numCtx` is often faster and just as good. See
[docs/OLLAMA.md](docs/OLLAMA.md).

</div>

## Privacy and security

- No telemetry, crash reporting, update checks or Google service calls.
- Loopback-only inference by default; remote Ollama requires an
  explicit*user-level* opt-in and is flagged as "REMOTE" in the UI.
- Outbound connections other than loopback and hosts you allow are blocked.
- Repository content, tool output and MCP responses are treated as untrusted.
- Workspace boundary checks, approval prompts and optional OS sandboxing are
  enforced in code, not in the prompt.

<div align="justify">

Read [docs/SECURITY.md](docs/SECURITY.md) for the threat model and its limits,
and [SECURITY.md](SECURITY.md) to report a vulnerability.

</div>

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Configuration](docs/CONFIGURATION.md)·
  [Commands](docs/COMMANDS.md) · [Ollama & models](docs/OLLAMA.md)
- [Security model](docs/SECURITY.md) ·[Troubleshooting](docs/TROUBLESHOOTING.md)
- [Testing](docs/TESTING.md) · [Releasing](docs/RELEASING.md)
  ·[Implementation status](docs/IMPLEMENTATION_STATUS.md)
  ·[Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

## License

<div align="justify">

Apache License 2.0 — see [LICENSE](LICENSE). Portions are Copyright Google LLC
(see [NOTICE](NOTICE)).

</div>
