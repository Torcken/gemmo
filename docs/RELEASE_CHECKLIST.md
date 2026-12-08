# Release checklist

For a public beta, complete the measurable gates and platform evidence in
[BETA_ACCEPTANCE.md](BETA_ACCEPTANCE.md) alongside this checklist.

Every item must be independently verifiable. Record the command output (or a
link to the CI run) next to each box in the release PR.

## Legal and identity

- [ ] `LICENSE` is the unmodified Apache-2.0 text.
- [ ] `NOTICE` names the fork base commit that matches `docs/UPSTREAM.md`.
- [ ] Modified upstream files retain Google copyright headers and identify
      Gemmo's changes.
- [ ] `npm run bundle` generates `bundle/third_party/THIRD_PARTY_NOTICES.txt`
      and `manifest.json`; package smoke verifies both in the installed package.
      Review version-specific supplements in `third_party/licenses.json` after
      dependency upgrades; missing license texts must fail the build.
- [ ] Public-facing documentation and `NOTICE` retain both statements: "Gemma is
      a registered trademark owned by Google LLC." and "Gemmo is not affiliated
      with Google."
- [ ] `npm pack --dry-run` lists only `bundle/`, `README.md`, `LICENSE`,
      `NOTICE`, `package.json`.
- [ ] Package name availability and ownership confirmed (`npm view <name>`);
      repository URL added to the root `package.json`.
- [ ] GitHub `npm` environment requires reviewers, disallows administrator
      bypass and permits only `v*` tags. npm trusted publisher matches the repo,
      `release.yml` and `npm` environment, with direct publishing allowed. Only
      then enable `NPM_PUBLISH_ENABLED=true`; see [RELEASING.md](RELEASING.md).
- [ ] No Google logos or Gemini product branding in user-facing output:
      `gemmo --help`, startup screen, `/help`, `doctor` (manual review).
- [ ] GitHub private vulnerability reporting enabled (SECURITY.md relies on it).

## Build and tests

- [ ] `npm ci` on a clean clone succeeds.
- [ ] `npm run build`, `npm run lint`, `npm run typecheck`,
      `npx prettier --check .` pass.
- [ ] Unit tests: `npm run test:ci -w` for core and cli pass with no failures
      (CI, Node 22 and 24).
- [ ] `npm run test:e2e:gemmo` passes on Linux and macOS (CI; the macOS job runs
      for pull requests, manual/weekly runs and release verification. The
      release workflow passes `full: true` so tag pushes cannot skip it).
- [ ] `npm run verify:offline` passes (Linux).
- [ ] `node scripts/gemmo/pack-smoke.js` passes.
- [ ] Linux container CI builds `gemmo-sandbox:local` from source; context
      canaries, network-disabled image/PTY smoke and the real CLI sandbox bridge
      test pass. Review the pinned base digest and required project tools.
- [ ] Real-model smoke test passes with `gemma4:12b` and `gemma4:e4b` on at
      least one machine; results JSON attached.
- [ ] Review the release artifact's integration log, SBOM and checksum before
      approving the `npm` job. Confirm that its downloaded artifact ID comes
      from the successful build in this run; publishing never rebuilds.
- [ ] After publication, npm provenance points at the expected source/workflow.
      Prereleases use `next`; stable releases use `latest`. Record the run URL.

## Security and privacy

- [ ] `npm audit --omit=dev` reviewed; no unaddressed critical/high issues.
- [ ] `grep -rnE "https?://" packages/*/src --include=*.ts | grep -v test`
      reviewed for new runtime endpoints since the last release.
- [ ] Egress report during a real-model session shows no blocked attempts
      (`GEMMO_EGRESS_REPORT=1`).
- [ ] docs/SECURITY.md "Known limits" still accurate.

## Documentation

- [ ] README quickstart executed verbatim on a clean machine.
- [ ] Every documented command in docs/COMMANDS.md runs as described.
- [ ] CHANGELOG.md updated; IMPLEMENTATION_STATUS.md reflects this release.
- [ ] Comment-quality audit of new/changed modules done (module overview,
      exported-API TSDoc, protocol/security comments current).
