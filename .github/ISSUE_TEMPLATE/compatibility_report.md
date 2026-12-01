---
name: Platform compatibility report
about: Record a Gemmo setup or coding-workflow test, including failures
title: '[Compatibility] '
labels: ''
assignees: ''
---

## Environment

- Machine, CPU/GPU and RAM:
- OS version/build and architecture (Intel or ARM on macOS):
- Gemmo version / source commit:
- Node.js and Ollama versions:
- Model tag, digest, quantization and context window:

## Workflow and result

- Installation command and whether `gemmo` launches:
- `gemmo doctor --load` result:
- Inspect a file → approve a targeted edit → run tests → verify the summary:
- Failure output, if any:
- Sandbox enabled? Which backend/profile was tested?

## Evidence

From a built checkout, run `npm run collect:evidence -- --model <installed-tag>`
(`gemma4:e4b-mlx` on Apple Silicon, `gemma4:e4b` on Intel Macs). Attach the
sanitized `evidence.json` and reports from its new `e2e/.results/` directory.
This checks one model/platform pair; maintainer release sign-off is separate.

Attach sanitized doctor JSON, real-model smoke JSON and repeated eval reports,
if available. Note skipped checks. Do not include secrets, private source code,
personal paths or unredacted prompts. Report vulnerabilities privately using
SECURITY.md rather than this public issue.
