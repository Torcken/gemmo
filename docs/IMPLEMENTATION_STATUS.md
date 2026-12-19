# Implementation status

Assessment: 2026-12-01. Gemmo remains a **Linux alpha**. Milestones describe
capabilities, not package minor versions. Earlier results and corrections are
preserved in [the dated journal](IMPLEMENTATION_JOURNAL.md).

| Area                                 | Current state                         | Evidence / remaining work                                                                                                                                                 |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0–M1 foundation and local inference | Implemented                           | Ollama/Gemma metadata policy, permissions, diagnostics and package smoke tests                                                                                            |
| M2 coding workflows                  | Substantial, unreliable on some tasks | Known JavaScript fixtures have guided development; see [eval results](../evals/gemmo/RESULTS.md)                                                                          |
| M3 beta acceptance                   | Not accepted                          | Clean tagged real-model evidence, held-out multilingual tasks, repeated Linux workflow success and latency measurements remain required                                   |
| M4–M5 stable distribution and launch | Pending                               | Release provenance, reproducible artifact and final security/reliability sign-off                                                                                         |
| Linux                                | Primary target                        | Prior real E4B/12B runs and mock CLI tests; new review hardening requires its own verification                                                                            |
| macOS                                | Basic compatibility reported          | Intel E4B and M1/16 GB E4B-MLX maintainer reports; automated model/sandbox evidence incomplete                                                                            |
| Windows                              | Supported (x64)                       | `windows-latest` CI smoke (provider/security/E2E vs mock Ollama) and `gemmo.exe` SEA binary on `v*` tags; real-model Windows evidence pending — no Windows host available |
| Local alpha.4 source                 | Hardening snapshot prepared           | 7,924 core and 7,312 CLI tests pass; 159 installed-package integration tests pass; no npm publication in this pass                                                        |
| Published alpha.2 / alpha.3          | Historical binaries                   | No matching clean source tags; do not describe them as reproducible builds                                                                                                |
| Review hardening                     | In progress                           | [Remediation record](planning/REVIEW_REMEDIATION.md) distinguishes verified fixes from pending work                                                                       |

## Remaining limits

Models can stop early, generate incorrect tests or omit configuration
inspection. Bounded recovery covers only narrow cases; it does not establish
reliable long workflows. The last workflow/navigation cohorts and their failures
are retained in the eval results. No broad model rerun was used to certify the
review changes.

Small-window fixed overhead and cache behavior still need measurement before
changing tool tiers, prompt structure or compression policy. The 17 development
tasks are not an independent held-out benchmark. Passing them is not beta
sign-off.

The runtime baseline is Node.js 22; CI checks 22 and 24. A configured CI job is
not evidence of a completed hosted run. Use
[the release checklist](RELEASE_CHECKLIST.md) from a clean tagged commit before
publishing a new package.
