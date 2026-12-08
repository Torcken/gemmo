# Releasing

Publication stays a maintainer action. The tag-triggered `Release artifact`
workflow runs CI, verifies the clean tag, packs through the normal prepack
lifecycle and retains the exact tested tarball, SHA-256 checksum and workspace
SBOM. It does not publish to npm or replace remote history.

Release verification calls CI with `full: true`, making the macOS provider,
security and end-to-end checks mandatory even when the caller is a tag push.
Ordinary branch pushes keep the cheaper Linux-only behavior. Local development
and release builds require Node.js 22 or newer; `npm ci` installs dependencies
and Git hooks, while the build/bundle steps below produce the runnable artifact.

## Versioning

Semantic Versioning. During `0.x`, minor versions may contain breaking changes;
they are called out in `CHANGELOG.md`. Pre-releases use `-alpha.N`, `-beta.N`,
`-rc.N`.

The current alpha release line is `0.1.0-alpha.N`. Roadmap phase numbers and
M0–M5 milestones do not prescribe minor versions: features from several phases
may ship in one alpha. Select beta and RC base versions when their acceptance
criteria are met. The stable launch target remains `1.0.0`, after the final
readiness and release checks; changing a version alone does not complete a
milestone.

The version lives in the root `package.json` and every workspace `package.json`
(kept identical). `gemmo --version` reads it.

## Procedure

For the first beta, complete [BETA_ACCEPTANCE.md](BETA_ACCEPTANCE.md) before
choosing a `-beta.N` version. Record evidence for each advertised platform/model
pair; manual compatibility reports supplement automated results.

1. Work through [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) on a clean checkout
   of the release commit.
2. Update `CHANGELOG.md` (move "Unreleased" under the new version and date).
3. Set the version everywhere:
   `npm version <x.y.z> --no-git-tag-version --workspaces --include-workspace-root`
4. `npm ci && npm run build && npm run bundle`
5. Verify: unit tests, `npm run test:e2e:gemmo`, `npm run verify:offline`
   (Linux), `node scripts/gemmo/pack-smoke.js`, and the real-model smoke test on
   at least one machine per supported OS.
6. Inspect the package: `npm pack --dry-run` — only `bundle/`, `README.md`,
   `LICENSE`, `NOTICE`, `schemas/headless-output.schema.json` and `package.json`
   should be listed. `bundle/third_party/` must contain the generated full
   license/notice texts and their version/hash manifest. See
   [attribution maintenance](../third_party/README.md).
7. Generate an SBOM: `npm sbom --sbom-format cyclonedx > gemmo-<x.y.z>.cdx.json`
   and review `npm audit --omit=dev`.
8. Commit all intended source, tag `v<x.y.z>`, then run `npm run release:check`.
   The check rejects untracked source, version/lockfile mismatches, missing
   dated changelog entries and a tag that differs from the package version. Push
   the tag only after resolving the unrelated `origin/main` history
   deliberately; never use `git push --mirror` or replace remote history as a
   routine release step.
9. Publish (manual, with the maintainer's npm login and 2FA): the root
   `package.json` has `"private": false` (workspace packages stay private). The
   package name is `gemmo`: before the first publication `npm view gemmo` must
   report that it does not exist, afterwards that you own it. Run
   `npm publish <tested-tarball.tgz> --access public --tag <tag>`: npm requires
   an explicit tag for pre-releases; `latest` while there is no stable release,
   `next` afterwards. Do not publish while `npm audit --omit=dev` reports
   critical or high issues in bundled code that are not assessed in
   docs/SECURITY.md.
10. Create the GitHub release with the changelog section, the SBOM and the
    real-model smoke results.

## Rollback

`npm deprecate gemmo@<bad-version> "<reason>"` and publish a fixed patch
release. Do not unpublish versions others may depend on.

## Historical alpha provenance

Alpha.2 and alpha.3 were published without matching clean source tags. Preserve
that limitation in the changelog; do not invent tags for the current tree. Use a
new version for the next release. Package smoke validates the normal prepack
lifecycle; `prepublishOnly` additionally enforces `release:check` for directory
publication. npm provenance remains pending: it requires a trusted CI publishing
identity. A tarball checksum or workspace SBOM is not a provenance attestation.
