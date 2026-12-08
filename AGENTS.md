# Repository Guidelines

## Project Structure & Module Organization

Gemmo is a local-first Gemma 4/Ollama coding agent forked from Gemini CLI. This
TypeScript npm-workspaces monorepo contains:

- `packages/cli/src/`: commands, settings, and the React/Ink terminal UI.
- `packages/core/src/`: agent loop, tools, Ollama provider, policy, and
  security.
- `packages/test-utils/`: shared helpers and `assets/` test fixtures;
  `packages/devtools/`: debug console.
- `e2e/`: compiled-CLI tests; `evals/gemmo/`: real-model behavioral evaluations.
- `scripts/`: build and packaging tools; `schemas/`: settings schema; `docs/`:
  architecture, configuration, testing, and release documentation.

Read `CONTRIBUTING.md`, `docs/UPSTREAM.md`, and `docs/ARCHITECTURE.md` first.

## Build, Test, and Development Commands

Use Node.js 22 (the minimum and CI baseline) and npm. CI also checks Node.js 24.

- `npm ci`: install locked dependencies and Git hooks; `prepare` does not build.
- `npm run bundle`: build the runnable bundle before `npm link` or direct
  launch.
- `npm run build`: compile the workspaces.
- `npm start`: run the development CLI after building.
- `npm run lint` and `npm run typecheck`: check ESLint rules and TypeScript.
- `npx prettier --check .`: verify formatting; `npm run format` rewrites files.
- `npm run test:ci -w @gemmo/core` (or `@gemmo/cli`): run package tests.
- `npm run test:e2e:gemmo`: test the compiled CLI against mock Ollama after
  build.

## Coding Style & Naming Conventions

Use strict TypeScript, ES module imports, and explicit type imports. Prettier
sets two-space indentation, single quotes, semicolons, trailing commas, and an
80-column target. Follow nearby naming: camelCase functions and modules,
PascalCase types and React components. Avoid `any`; prefer named exports.

Add module overviews and TSDoc for exported APIs. Explain security decisions and
subtle fallbacks. Follow CONTRIBUTING's Apache-2.0 header requirements; retain
upstream Google headers and mark upstream modifications with `Gemmo:`.

## Testing Guidelines

Use Vitest with V8 coverage; no numeric coverage threshold is configured.
Colocate `*.test.ts` or `*.test.tsx` files with source and add regression tests
for fixes. Run package suites sequentially to avoid coverage-directory
conflicts; use `LC_ALL=C.UTF-8 TZ=UTC` for consistent snapshots. For one file,
run `npx vitest run src/providers/ollama/client.test.ts` from `packages/core/`.

## Commit & Pull Request Guidelines

The initial commit uses `chore:`; CONTRIBUTING requires Conventional Commit PR
titles such as `feat:`, `fix:`, `docs:`, and `test:`. Keep PRs small, describe
behavior changes and validation, and update relevant docs and CHANGELOG's
Unreleased section. Run formatting, lint, type checks, relevant unit suites, and
end-to-end tests before submitting.

## Security Constraints

Preserve local-only, Gemma-4-only inference. Do not add telemetry or update
checks. New runtime endpoints require explicit opt-in and a PR security review
note. Enforce permissions in policy, safety, and egress code with tests. Report
vulnerabilities privately through `SECURITY.md`.
