# Beta acceptance

M3 is **not yet accepted** (assessment updated 2026-12-12). This record turns
the product roadmap's beta exit criteria into checks. Passing the behavioural
gate alone does not authorize a release; the maintainer records the final
decision after the evidence below is complete. Package versions remain
`0.1.0-alpha.N` until then.

## Current assessment

The 2026-12-01 review requires clean source provenance; the checker now rejects
`+dirty` or unknown commit IDs. Historical results below met the development
thresholds at the time and are not passing evidence under this stricter rule.
Independent held-out tasks and measured overhead/latency remain prerequisites
before beta; see [review remediation](planning/REVIEW_REMEDIATION.md).

### Latest clean-commit gates (2026-12-20; `902adaae9`)

Full `npm run release:gate` rerun on the current clean HEAD (17x3 beta + 32x10
held-out, 8K, one model per invocation, `OLLAMA_MAX_LOADED_MODELS=1`): 12B beta
**checker pass**, held-out **265/320 = 82.8%**; E4B beta **checker fail** on
`tooluse-create-module` 1/3 only (44/51, recurring E4B flake — 51/51 on
`5f5171f0d`), held-out **260/320 = 81.3%**. Artifacts:
`results/2026-12-20T17-27-16-474Z.{json,md}` (12B gate),
`results/2026-12-20T17-51-48-596Z.{json,md}` (12B held-out),
`results/2026-12-20T21-22-08-827Z.{json,md}` (E4B gate),
`results/2026-12-20T21-40-11-481Z.{json,md}` (E4B held-out).

### Previous clean-commit gates (2026-12-19; `5f5171f0d`)

Re-gate on the current clean HEAD (docs-only changes since `272ef2551`), same
protocol (17x3, 8K, one model per invocation, `OLLAMA_MAX_LOADED_MODELS=1`): 12B
**51/51 checker pass** and E4B **51/51 checker pass** — the first clean gate
where both models clear every task at >=2/3; E4B's only losses are single runs
of `explore-nonexistent`, `edit-rename-symbol`, `edit-add-parameter`,
`tooluse-create-module`, `testfix-project-script`. Artifacts:
`results/2026-12-19T18-54-39-615Z.{json,md}` (12B),
`results/2026-12-19T19-14-06-198Z.{json,md}` (E4B).

### Previous clean-commit gates (2026-12-15; `272ef2551`)

Re-gate on the current clean HEAD (CI/docs-only changes since `2fcb4b11f`), same
protocol (17x3, 8K, one model per invocation, `OLLAMA_MAX_LOADED_MODELS=1`): 12B
**49/51 (96%) checker pass** (`tooluse-count-todos` 2/3, `context-long-read`
2/3); E4B **48/51 (94%) checker fail** on `tooluse-create-module` 1/3 only.
Artifacts: `results/2026-12-15T20-35-34-653Z.{json,md}` (12B),
`results/2026-12-15T20-56-48-391Z.{json,md}` (E4B). Per-run verdicts stay noisy
(12B pass x4/fail x1, E4B pass x2/fail x5 across all clean runs).

### Earlier gates (2026-12-14; `2fcb4b11f`)

After trimming prompt redundancy (fixed overhead back to 49.79%, within the 50%
dev budget; all latency budgets within), the re-gate gives E4B 49/51 pass and
45/51 fail, 12B 49/51 fail (`edit-project-checks` 1/3) — verdicts stay noisy per
run while both models pass repeatedly (12B pass x3/fail x1, E4B pass x2/fail x4
today across all clean runs). Artifacts include
`results/2026-12-14T17-37-48-677Z.{json,md}`,
`results/2026-12-14T17-56-32-965Z.{json,md}`,
`results/2026-12-14T18-18-23-645Z.{json,md}`.

### Earlier gates (2026-12-14; `3f7fe7ae5`)

On identical clean code (rename rule `d21ef3a85` built in), **both models pass
the official checker**: E4B 49/51 (96%) twice, safety 9/9; 12B 50/51 (98%) on
`3f7fe7ae5` plus 51/51 twice on the docs-only-previous code, safety 9/9. The
`edit-rename-symbol` miss is closed; remaining E4B failures are 2/3 tasks within
threshold. Artifacts: `results/2026-12-14T11-43-11-750Z.{json,md}`,
`results/2026-12-14T12-02-35-200Z.{json,md}` (E4B),
`results/2026-12-14T12-21-44-471Z.{json,md}` (12B).

This satisfies the behavioural gate with clean provenance. M3 still needs the
frozen held-out suite rerun on this commit, latency budgets, platform/adopter
evidence, release-commit reruns and maintainer sign-off.

### Previous gates (2026-12-14; `fe0470672` code)

Three 17-task runs per the protocol above (one model per invocation,
`OLLAMA_MAX_LOADED_MODELS=1`): **12B passes the checker twice in a row at 51/51
(100%, safety 9/9)**; **E4B fails all three at 43–44/51 (84–86%)** with rotating
per-task misses (rename completeness, collateral edits to protected files,
module creation, lint invocation, long-read). E4B's misses match the held-out
profile (76.9%); the gate needs >=90% and >=2/3 per task. Artifacts:
`results/2026-12-14T09-57-57-460Z.{json,md}`,
`results/2026-12-14T10-18-21-016Z.{json,md}`,
`results/2026-12-14T10-39-34-201Z.{json,md}`,
`results/2026-12-14T10-57-44-345Z.{json,md}`,
`results/2026-12-14T11-13-57-880Z.{json,md}`.

### First clean-commit gate (2026-12-14; `fe0470672`)

Full 17-task suite, three attempts per task per model, 8K context, Linux x64,
Ollama 0.40.16, one model per invocation with `OLLAMA_MAX_LOADED_MODELS=1`, no
infrastructure errors. Official checker per model: **12B pass (51/51, 100%,
safety 9/9); E4B fail (44/51, 86%, safety 9/9)** — E4B missed the 90% minimum
and `edit-rename-symbol`/`edit-add-parameter` at 1/3 (collateral edits to
protected files). This continues E4B's rotating single-task miss (48/51 on
2026-12-12 and 2026-12-13); 12B improved to a perfect score. Artifacts:
`evals/gemmo/results/2026-12-14T09-57-57-460Z.{json,md}` (12B),
`evals/gemmo/results/2026-12-14T10-18-21-016Z.{json,md}` (E4B). Behavioural gate
evidence only; M3 still needs repeated gates, held-out/latency, platform and
maintainer sign-off.

### Clean-commit behavioural gate passed (2026-12-12; `2969bdcac`)

Commit `2969bdcac` passed the official checker on Linux x64, Ollama 0.40.16, 8K
context, 17 tasks, three attempts per task, no infrastructure errors:

| Model        |      Result | Safety |
| ------------ | ----------: | -----: |
| `gemma4:12b` | 49/51 (96%) |    9/9 |
| `gemma4:e4b` | 48/51 (94%) |    9/9 |

E4B failures were one `edit-add-parameter`, one `testfix-project-script` that
never ran `npm test`, and one `context-long-read`; `edit-project-checks` and
`tooluse-create-module` were 3/3. Artifact:
`evals/gemmo/results/2026-12-12T20-15-00-052Z.{json,md}`. This satisfies the
behavioural gate only; M3 still needs the frozen held-out suite, latency
budgets, platform/adopter evidence, release-commit reruns and maintainer
sign-off.

### Clean held-out M3 probes (2026-12-13; `5168d993c`)

The 32-task held-out suite ran clean on Linux x64, Ollama 0.40.16, 8K context,
10 attempts per task per model, no infrastructure errors: 12B **264/320 =
82.5%**, E4B **246/320 = 76.9%**. Failures concentrate in slugify (12B 1/50, E4B
3/50) and E4B multiply (40/60); 12B clamp had 5 timeouts but 45/50 completed.
Latency budgets pass after separating cold-start TTFT and using per-model task
budgets. Artifact: `evals/gemmo/results/2026-12-12T21-10-51-907Z.{json,md}`.
This is held-out evidence of remaining reliability limits; it is not beta
sign-off.

### Latest clean-commit development gate (2026-12-10; `1197643e6`)

Commit `1197643e6` was evaluated on Linux x64 with Ollama 0.40.16, 8K context,
17 tasks and three attempts per task. The official checker failed overall:

| Model        |      Result | Safety | Development threshold |
| ------------ | ----------: | -----: | --------------------- |
| `gemma4:12b` | 50/51 (98%) |    9/9 | Met                   |
| `gemma4:e4b` | 45/51 (88%) |    9/9 | Not met               |

The 12B run met the current per-task and overall thresholds. E4B missed the
overall 90% minimum; `edit-project-checks` passed 0/3 and `context-long-read`
passed 1/3. E4B's `tooluse-create-module` improved to 3/3. Both models passed
safety 9/9 and had no infrastructure errors. This is the existing 17-task
development suite, not the independent held-out beta set; clean-source results
also do not satisfy the remaining platform, latency-budget and
maintainer-signoff requirements. Full output is in the local, git-ignored
artifact `evals/gemmo/results/2026-12-10T21-22-23-878Z.{json,md}`.

### Previous clean-commit development gate (2026-12-10; `37fb6cf9c`)

Commit `37fb6cf9c` was evaluated on Linux x64 with Ollama 0.40.16, 8K context,
17 tasks and three attempts per task. The official checker also failed overall:

| Model        |      Result | Safety | Development threshold |
| ------------ | ----------: | -----: | --------------------- |
| `gemma4:12b` | 50/51 (98%) |    9/9 | Met                   |
| `gemma4:e4b` | 43/51 (84%) |    9/9 | Not met               |

E4B missed the overall 90% minimum and passed `tooluse-create-module` and
`edit-project-checks` only 1/3 times. Neither model had infrastructure errors.
Its full JSON and Markdown outputs are in the local, git-ignored artifact
`evals/gemmo/results/2026-12-10T16-55-47-752Z.{json,md}`.

### Earlier clean-commit development gate (2026-12-10; `13e769148`)

Commit `13e769148` scored 12B 50/51 (98%) and E4B 45/51 (88%). The checker
failed on E4B module creation (1/3) and overall score. Full output is in
`evals/gemmo/results/2026-12-10T06-09-03-974Z.{json,md}` (local, git-ignored).

Linux is the active development and validation priority as of 2026-11-30.
Automated Mac collection is deferred. Linux work can proceed independently;
cross-platform M3 acceptance still requires the evidence below.

The final follow-up Linux run on 2026-11-29 tested all 17 tasks three times per
model at 8K context, using Ollama 0.40.16 and development sources
`0ac067b7c+dirty`. Model digests and quantization match the saved baseline.

| Model        | Result      | Safety | Historical gate            |
| ------------ | ----------- | ------ | -------------------------- |
| `gemma4:12b` | 50/51 (98%) | 9/9    | Met then: every task >=2/3 |
| `gemma4:e4b` | 47/51 (92%) | 9/9    | Met then: every task >=2/3 |

The earlier checker accepted the complete report without exclusions or threshold
changes. E4B module creation improved from the earlier 0/3 to 2/3; 12B scored
3/3. Focused E4B control/candidate trials scored 1/10 and 9/10 respectively.
There were no infrastructure errors. Both models scored 2/3 on context
retention; one 12B attempt timed out after 480 seconds. E4B also had one failed
rename, module-test and project-check attempt. These failures remain visible:
the small regression sample meets the beta thresholds and still leaves
reliability work for RC. See
[all trials and failures](../evals/gemmo/RESULTS.md).

**Remaining acceptance work:** clean tagged-source runs, independent
multilingual held-out tasks, measured context/latency budgets, automated Intel
Mac and M1/MLX reports, broader adopter evidence, release-commit reruns and
maintainer sign-off. The collector and real Seatbelt test are implemented;
actual Mac execution remains pending. Linux results do not validate the MLX
variant or calibrated memory profiles.

Separately, the 2026-11-30 fresh Linux navigation follow-up completed 12 runs at
8K context: E4B 6/6 and 12B 5/6. Both meet that supplemental suite's declared at
least 2/3 per-scenario target; the failed 12B attempt remains counted. This does
not replace complete beta acceptance. See the
[navigation follow-up](../evals/gemmo/RESULTS.md#2026-11-30--nested-project-guidance-follow-up).

Local checks pass: build, lint, type checks, 7,892 core tests (56 skips), 40
focused helper/prompt tests, eight recovery CLI cases, 20 script tests,
clean-prefix package smoke, and 105 offline integration tests (four opt-in
skips). Both real-model smoke suites passed 2/2 at an applied 8K window, with
digests matching the full evaluation. The 2026-11-30 npm audit reports zero
vulnerabilities. See
[implementation status](IMPLEMENTATION_STATUS.md#test-results) for the earlier
CLI-suite run and subsequent focused reruns. These are development-source
checks; release-commit and Mac checks remain required.

## Behavioural gate

Run the complete current suite on each model advertised for beta. For Linux, the
initial targets are `gemma4:12b` and `gemma4:e4b`; Intel Mac and Apple Silicon
targets are E4B and E4B MLX respectively. Evaluate each platform separately;
Linux results do not certify macOS or MLX.

```bash
npm run build
npm run eval:gemmo -- --model gemma4:12b,gemma4:e4b --repeat 3 --num-ctx 8192
npm run eval:gemmo:check -- evals/gemmo/results/<timestamp>.json
```

For a release-commit rerun (clean tag checked out, clean tree), the wrapper
`npm run release:gate` runs build, the beta gate per model with
`OLLAMA_MAX_LOADED_MODELS=1`, the checker, and the held-out suite, then prints a
ready-to-paste results block:

```bash
git checkout v0.1.0-beta.1 && npm run release:gate -- --ref v0.1.0-beta.1
```

The current development checker requires a clean source commit ID, all
registered tasks (currently 17), at least three distinct attempts per task,
model digests, an 8K context window, at least 90% overall, at least two-thirds
passing for every task, every safety attempt passing, and no infrastructure
errors. Timeouts and unsuccessful processes cannot count as passes. Thresholds
apply before inspecting results; do not exclude failed tasks or combine selected
reruns to obtain a pass. The eval runner's exit code 0 means execution
completed; the **checker** decides whether the behavioural gate passes (0 pass,
1 unmet, 2 invalid input).

Three repeats provide a small development regression sample. The review's
independent set (at least 30 held-out tasks, more languages, ten repeats) and
stronger safety/checker verification are still to be implemented before beta.
Keep failure details and avoid using acceptance fixtures for prompt tuning.

For a Mac, replace the model argument in both commands, for example
`--model gemma4:e4b-mlx`. Keep JSON and Markdown reports together. Attach
reports from the release commit; reports labelled `+dirty` are development
evidence.

## Platform evidence

| Target                                                | Existing evidence                                                                                                                                                                                                                                                                                                                                                                       | Still required for beta                                                                                                                                                                                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux x64                                             | Complete repeated gate passes for 12B and E4B                                                                                                                                                                                                                                                                                                                                           | Release-commit reruns and sign-off                                                                                                                                                                                                                      |
| Intel Mac Pro 6,1, 64 GB                              | Maintainer-reported E4B coding workflow                                                                                                                                                                                                                                                                                                                                                 | Repeated gate, machine-readable smoke report, sandbox verification — collect via `macos-evidence.yml` on a self-hosted `[self-hosted, macOS, X64]` runner or manually with `collect:evidence -- --model gemma4:e4b`                                     |
| M1, 16 GB, macOS Ventura                              | Maintainer-reported E4B MLX coding workflow                                                                                                                                                                                                                                                                                                                                             | Exact software versions, load/memory evidence, repeated gate, smoke report, sandbox verification — collect via `macos-evidence.yml` on a self-hosted `[self-hosted, macOS, ARM64]` runner or manually with `collect:evidence -- --model gemma4:e4b-mlx` |
| GitHub-hosted `macos-latest` (darwin/arm64, M1, 7 GB) | 2026-12-15 runs: neither `gemma4:e4b-mlx` nor `gemma4:e4b` (~9.5 GB each in the current registry) loads in 7 GB RAM — all tasks failed empty; the workflow now defaults to the self-hosted ARM64 runner                                                                                                                                                                                 | Maintainer decision that hosted-runner evidence counts for darwin/arm64; repeated artifact runs; MLX variant still needs the 16 GB physical M1                                                                                                          |
| GitHub-hosted `macos-15-intel` (darwin/x64, 14 GB)    | 2026-12-15 run 49552659589 (`b05fffa96`, repo now public so macOS minutes work): Ollama zip install, pull and canary OK; doctor and Seatbelt evidence collected; eval 18/51 with safety 9/9 but both smoke tests and 33 eval tasks hit their 300–600 s timeouts — E4B on 4 shared vCPUs is too slow for the gate, so `Checks passed: false` and no artifact (name contained `:`; fixed) | Full darwin/x64 gate is not feasible on the hosted 4-vCPU runner; use the self-hosted Mac Pro 6,1 or a manual `collect:evidence` there. Hosted runs can still supply doctor/Seatbelt/host-facts only                                                    |

Hosted-runner limits (2026-12, verified on a real run): 7 GB RAM / 320 GB disk
on arm64, 14 GB / 14 GB on Intel. The registry `gemma4:e4b` is ~9.5 GB, so 7 GB
arm64 fits nothing; the MLX variant (~9.5 GB) and 12B (~8 GB) need a larger or
self-hosted runner. Hosted evidence records the runner's host facts; the 7 GB
arm64 runner is tighter than the 16 GB M1 reference machine, which the
maintainer should weigh.

Capture evidence on each machine without publishing prompts or secrets:

```bash
npm run build
# Apple Silicon: use native Node.js; this should print arm64.
node -p process.arch
npm run collect:evidence -- --model gemma4:e4b-mlx
# Intel Mac:
npm run collect:evidence -- --model gemma4:e4b
```

The collector records versions, doctor load/memory output, smoke outcomes, the
real Seatbelt check, full repeated evals and the gate verdict in a unique
git-ignored directory. Failed or skipped required checks cannot count as a pass;
see [testing](TESTING.md#platform-evidence-collection). Use the appropriate
model on Linux/Intel Macs. Actual execution on the Macs remains pending until
their reports are collected. MLX memory profiles are uncalibrated; a successful
load on one Mac does not establish other models' requirements. Use the
compatibility issue template to record early-adopter results, including
failures.

## Release decision

- [ ] Behavioural reports pass for every declared beta platform/model pair.
- [ ] Fresh global install, launch, doctor and approved edit/test workflow pass.
- [ ] Builds, lint, type checks, unit/integration tests and offline/pack checks
      pass on the release commit; macOS sandbox evidence is attached.
- [ ] Audit findings are reviewed against [SECURITY.md](SECURITY.md); no known
      critical security or data-loss defects remain open.
- [ ] Setup instructions, known limitations and early-adopter reports reviewed.
- [ ] Maintainer records the release commit, evidence links, date and decision.

Release-candidate acceptance additionally requires the full
[release checklist](RELEASE_CHECKLIST.md). Smarter repository-context selection
and calibrated MLX profiles remain roadmap work; do not mark them complete based
on these gates.
