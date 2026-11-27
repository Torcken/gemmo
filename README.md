# Gemmo

**A local-first coding agent powered by Gemma 4 and Ollama.**

Gemmo is a terminal coding agent that reads your repository, explains code,
proposes and applies edits, runs approved commands and tests, and reports what
actually happened. All inference runs on your own machine through
[Ollama](https://ollama.com) using **verified Gemma 4 models only** — no Google
account, no API key, no cloud subscription, no telemetry.

> **Status: 0.1.0-alpha.** Gemmo works end to end with a local Gemma 4 model,
> but it is early software. Read the
> [known limitations](docs/IMPLEMENTATION_STATUS.md#known-limitations) before
> relying on it.

Gemmo is a fork of Google's open-source
[Gemini CLI](https://github.com/google-gemini/gemini-cli) (Apache-2.0). It keeps
the terminal UI, agent loop, tools, approvals, sandboxing and MCP support, and
replaces hosted inference with a local Ollama provider. It is an independent
project, not affiliated with Google. See [NOTICE](NOTICE) and
[docs/UPSTREAM.md](docs/UPSTREAM.md).

## Why Gemmo

- **Your code stays on your machine.** The inference endpoint must be a loopback
  address unless _you_ opt in, and a process-wide egress guard blocks every
  other outbound connection.
- **Gemma 4 only, verified from metadata.** Models are checked against their
  GGUF architecture (`gemma4`) — not their name — and cloud-backed tags are
  always refused.
- **Nothing risky runs without approval.** Edits and shell commands go through
  the permission engine; malformed or unknown tool calls are never executed;
  writes outside the workspace are refused.
- **Honest reporting.** The agent is instructed (and tested) to report only
  results that tool output confirms.

## 5-minute quickstart

You need **Node.js 20+**, **git** and **Ollama** (a recent release with Gemma 4
support). Even the smallest model, `gemma4:e2b`, needs about 7 GB that the model
can use: a GPU with 8 GB or more, a Mac with 12 GB of RAM or more (Macs with 8
GB cannot run Gemma 4), or about 9 GB of free RAM for slow CPU inference.
`gemma4:12b` (the default) wants roughly 11 GB at a 32K context. On first start
Gemmo recommends a model for your machine and sizes the context window to fit
it; `gemmo doctor` shows the window that fits later on.

```bash
# 1. Install and start Ollama: https://ollama.com/download
ollama serve            # skip if the Ollama app is already running

# 2. Download a Gemma 4 model (one-time, several GB). Optional: on first
#    start Gemmo detects your RAM/GPU, recommends a model and offers to
#    download it (`gemmo models list` shows the recommendation too).
ollama pull gemma4:12b  # or: ollama pull gemma4:e4b  (smaller, faster)

# 3. Install Gemmo
npm install -g gemmo

# 4. Check your environment (--load also proves Ollama can run the model)
gemmo doctor --load

# 5. Use it in a project
cd /path/to/your/project
gemmo
```

If you pulled `gemma4:e4b` instead of the default, select it once:
`gemmo models use gemma4:e4b`.

Gemmo supports Linux and macOS. Windows is not supported or tested.

### From source

```bash
git clone https://github.com/Torcken/gemmo.git
cd gemmo
npm ci
npm run build
npm run bundle
npm link                # puts `gemmo` on your PATH (or: node bundle/gemmo.js)
```

Without `npm link`, run `./start.sh` from the checkout (or
`/path/to/gemmo/start.sh` from your project): it checks Node.js and Ollama,
rebuilds the bundle when the sources changed, and passes any arguments to Gemmo.
It never installs or downloads anything.

## Everyday use

```text
gemmo                          Interactive session in the current project
gemmo run "fix the failing test in math.test.js"   One-shot, headless
gemmo doctor [--json] [--load] Diagnose Node, Ollama, models, context, security
gemmo status [--json]          Effective model, endpoint, project, approvals
gemmo models list [--all]      Installed Gemma 4 models (--all: show rejected ones)
gemmo models info <tag>        Metadata, capabilities, verification result
gemmo models pull <tag>        Download a Gemma 4 model through Ollama
gemmo models use <tag>         Set the default model
gemmo config list|get|set      Inspect or change validated settings
gemmo init                     Create GEMMO.md and .gemmo/settings.json
gemmo sessions list|resume|delete   Local conversation history
```

Inside a session: `/help`, `/model`, `/stats`, `/clear`, `/compress`,
`/permissions`, `/tools`, `/memory`, `/chat`, `/quit`. Press **Shift+Tab** to
cycle approval modes and **Ctrl+C** (twice) to exit. The full reference is in
[docs/COMMANDS.md](docs/COMMANDS.md).

Headless runs (`run`/`-p`) cannot ask for approval, so they only offer read-only
tools unless you pass `--approval-mode auto_edit` (edits) or allow specific
commands, e.g. `--allowed-tools "run_shell_command(npm test)"`.

## Project instructions

Put project conventions in a `GEMMO.md` at the repository root (`gemmo init`
creates a template). Gemmo reads it at the start of each session. It does
**not** read `GEMINI.md` or `~/.gemini/` — your Gemini CLI configuration is
never imported implicitly.

## Choosing a model

| Tag          | Class              | Notes                                      |
| ------------ | ------------------ | ------------------------------------------ |
| `gemma4:e2b` | experimental       | ~7 GB memory; limited tool-use reliability |
| `gemma4:e4b` | lightweight        | ~7 GB memory; good on laptops              |
| `gemma4:12b` | standard (default) | ~11 GB memory; best balance in our tests   |
| `gemma4:26b` | advanced           | ~20 GB memory                              |
| `gemma4:31b` | high capability    | ~24 GB memory                              |

Memory figures are approximate for Q4 quantization at a 32K context. Bigger is
not always better: on modest hardware a smaller model with a sensible
`ollama.numCtx` is often faster and just as good. See
[docs/OLLAMA.md](docs/OLLAMA.md).

## Privacy and security

- No telemetry, crash reporting, update checks or Google service calls.
- Loopback-only inference by default; remote Ollama requires an explicit
  _user-level_ opt-in and is flagged as "REMOTE" in the UI.
- Outbound connections other than loopback and hosts you allow are blocked.
- Repository content, tool output and MCP responses are treated as untrusted.
- Workspace boundary checks, approval prompts and optional OS sandboxing are
  enforced in code, not in the prompt.

Read [docs/SECURITY.md](docs/SECURITY.md) for the threat model and its limits,
and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Configuration](docs/CONFIGURATION.md)
  · [Commands](docs/COMMANDS.md) · [Ollama & models](docs/OLLAMA.md)
- [Security model](docs/SECURITY.md) ·
  [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Testing](docs/TESTING.md) · [Releasing](docs/RELEASING.md) ·
  [Implementation status](docs/IMPLEMENTATION_STATUS.md) ·
  [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

## License

Apache License 2.0 — see [LICENSE](LICENSE). Portions are Copyright Google LLC
(see [NOTICE](NOTICE)).
