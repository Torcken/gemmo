# Releasing

The tag-triggered `Release artifact` workflow runs CI, verifies the clean tag,
packs through the normal prepack lifecycle and retains the exact tested tarball,
SHA-256 checksum and workspace SBOM. An optional publish job downloads that
same-run immutable artifact, checks its checksum and packed identity, then
publishes it with provenance after approval through the `npm` environment.
Prereleases always use `next`; stable releases use `latest`. No rebuild or
source lifecycle script runs in the publishing job.

Release verification calls CI with `full: true`, making the macOS and Windows
provider, security and end-to-end checks mandatory even when the caller is a tag
push.

On `v*` tags (and on manual dispatch) the `Native binary` workflow
(`.github/workflows/binary.yml`) additionally builds a standalone Windows x64
`gemmo.exe` (Node SEA, unsigned) on a `windows-latest` runner, smoke-runs
`gemmo.exe --version`, and attaches `gemmo-windows-x64.zip` plus its SHA-256
checksum to the tag's GitHub release. The binary embeds the same bundle the npm
tarball ships, including the vendored `rg-win32-x64.exe`. Ordinary branch pushes
keep the cheaper Linux-only behavior. Local development and release builds
require Node.js 22 or newer; `npm ci` installs dependencies and Git hooks, while
the build/bundle steps below produce the runnable artifact. The artifact and
publishing runners disable npm caching and use separate fresh cache directories.
Verification-only CI jobs can still use their test caches.

## GitHub and npm setup

Publishing is disabled until the repository Actions variable
`NPM_PUBLISH_ENABLED` is set to the exact string `true`. Keep it unset while
configuring these account-side requirements:

1. In GitHub Settings → Environments, create `npm`. Require release reviewers,
   disable administrator bypass, and restrict deployment to selected **tags**
   matching `v*` (no branch rule). Enable prevention of self-review when another
   maintainer is available. The YAML environment reference alone does not create
   an approval rule; configure and verify the rules before enabling publishing.
   See
   [GitHub environment protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
2. In the npm `gemmo` package settings, add a GitHub Actions trusted publisher:
   owner `Torcken`, repository `gemmo`, workflow filename `release.yml`,
   environment `npm`. Allow direct `npm publish`. These values must match the
   actual public repository exactly, including the case of `repository.url` in
   `package.json`; correct the source URL before releasing from another repo. No
   npm token secret is used. See
   [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
3. Confirm repository visibility and account support for required reviewers and
   [npm provenance](https://docs.npmjs.com/generating-provenance-statements/).
   The workflow uses a GitHub-hosted Linux runner, Node 24 and pinned npm
   12.2.3; npm OIDC requires npm 11.5.1+ and Node 22.14+. Keep the pinned
   publishing CLI current when maintaining the workflow.
4. Set the repository Actions variable `NPM_PUBLISH_ENABLED=true` only after the
   environment protections and npm trust configuration are ready. Removing it
   disables future publish jobs while artifact verification remains usable.

These settings are maintained in GitHub/npm accounts and cannot be established
by checking in the workflow. No package has been published merely by adding this
configuration. The first approved release must confirm OIDC and provenance end
to end; local tests use fake npm executables and never publish.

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
9. Wait for the tag's `Release artifact` run to pass full verification and
   produce its artifact. Review the retained integration log, checksum and SBOM,
   then approve the `npm` environment job. Only enable/approve publication after
   reviewing ownership and the audit: do not publish with unaddressed critical
   or high issues in bundled code. The job verifies the version/tag, repository,
   checksum and packed manifest, then publishes that tarball with
   `--provenance --ignore-scripts --access public`. It selects `next` for every
   alpha/beta/RC, even before a stable release exists. A manual workflow run
   must select the matching release **tag**, not a branch, to publish. A rerun
   after successful publication fails on the existing npm version; investigate
   failures before approving another run rather than changing artifacts.
10. Create the GitHub release with the changelog section, the SBOM and the
    real-model smoke results. Verify the npm package page links to this source
    commit/workflow through provenance and that its dist-tag is correct.

For an offline check of downloaded artifacts, with the matching source checked
out, run the following without `--publish` (the default only checks):

```bash
GITHUB_REF="refs/tags/v<version>" GITHUB_REPOSITORY=Torcken/gemmo \
  node scripts/gemmo/publish-artifact.js /path/to/downloaded-artifact
```

The checksum checks file integrity, not origin. In CI, origin is bound by the
artifact job dependency and the uploaded artifact ID from the same workflow run.
The publish job receives the OIDC permission; the build/test jobs do not.

## Rollback

`npm deprecate gemmo@<bad-version> "<reason>"` and publish a fixed patch
release. Do not unpublish versions others may depend on.

## Historical alpha provenance

Alpha.2 and alpha.3 were published without matching clean source tags. Preserve
that limitation in the changelog; do not invent tags for the current tree. Use a
new version for the next release. Package smoke validates the normal prepack
lifecycle; `prepublishOnly` additionally enforces `release:check` for directory
publication. The protected OIDC publishing path now supports provenance for new
releases once the account-side setup above is complete and exercised. This does
not retroactively attest historical releases. A tarball checksum or workspace
SBOM is not a provenance attestation.
