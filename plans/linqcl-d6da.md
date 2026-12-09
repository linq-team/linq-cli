---
ticket: linqcl-d6da
concepts: []
new_concepts: []
paths:
  - .releaserc.json
  - .github/workflows/release.yml
  - .github/workflows/publish-assets.yml
  - .github/workflows/build-installers.yml
  - package.json
  - package-lock.json
  - CHANGELOG.md
  - CONTRIBUTING.md
  - plans/linqcl-d6da.md
contracts_changed:
  - "Release pipeline: no release commit on main; the tag points at the merged feature commit"
  - "package.json version in the repo becomes the placeholder 0.0.0-development; real version is stamped from the tag at publish/pack time"
  - "CHANGELOG.md stops updating; release notes live on GitHub Releases"
acceptance:
  - ".releaserc.json no longer lists @semantic-release/git or @semantic-release/changelog, so semantic-release makes no commit or push to main"
  - "release.yml references no RELEASE_TOKEN; checkout and semantic-release use the workflow GITHUB_TOKEN (contents: write)"
  - "semantic-release still creates the vX.Y.Z tag and GitHub release, and publishes to npm via OIDC with the version stamped into package.json in the runner"
  - "build-installers.yml checks out the release tag and stamps package.json with the tag version before packing, so installers report the released version"
  - "The generated Homebrew formula stamps package.json with #{version} before building, so `linq --version` in the formula test matches"
  - "publish-assets still fires on Release completion (workflow_run is not affected by the GITHUB_TOKEN no-retrigger rule)"
tests: []
decisions:
  - q: "Where does the released version live, now that nothing may commit to main?"
    options:
      - "A: repo package.json holds 0.0.0-development; npm publish, installers and the Homebrew formula stamp the tag version at build time"
      - "B: semantic-release opens a release PR merged by linq-release-bot (needs a linq-cli bypass in linq-aws-org)"
    recommend: A
    why: "The ticket prefers no write-back, and B needs an org ruleset bypass that contradicts 'no exception'. Stamping is the standard semantic-release setup."
  - q: "What happens to CHANGELOG.md?"
    options:
      - "Keep it frozen at 2.8.0 with a header pointing to GitHub Releases"
      - "Delete it"
    recommend: "Keep it frozen with a pointer"
    why: "Keeps history and existing links working; GitHub Releases already carry the same notes."
  - q: "HOMEBREW_TAP_TOKEN for the formula push: change it here?"
    options:
      - "Leave it; on-41de moves jflayhart's tokens, including this one if it is his"
      - "Switch to a GitHub App token in this ticket"
    recommend: "Leave it"
    why: "Acceptance names only RELEASE_TOKEN; an App needs org setup outside this repo. GITHUB_TOKEN cannot push to homebrew-tap."
epic:
---

## Approach

1. `.releaserc.json`: drop `@semantic-release/changelog` and `@semantic-release/git`. Keep commit-analyzer, release-notes-generator, npm, github. Remove both from devDependencies.
2. `release.yml`: checkout with the default token; `GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}` for semantic-release. Permissions already grant contents/issues/pull-requests write and id-token for npm OIDC. Tag pushes are not covered by the main-branch ruleset.
3. `package.json` version -> `0.0.0-development` (and lockfile). `@semantic-release/npm` writes the real version into the runner's package.json before `npm publish`, as it does today.
4. `build-installers.yml`: when `inputs.tag` is set, checkout `ref: inputs.tag` and run `npm pkg set version=<tag without v>` before packing.
5. `publish-assets.yml` formula: add `system "npm", "pkg", "set", "version=#{version}"` before `npm install` in `def install`.
6. `CHANGELOG.md`: header note that releases after 2.8.0 are on GitHub Releases. CONTRIBUTING: one line on how releases work, if it describes the old flow.

Risk: semantic-release's verifyAuth does `git push --dry-run` to main. Dry-run does not hit rulesets, so it should pass; if it fails after rulesets apply, that is the first thing to check.

Verification: YAML/JSON parse, `npx semantic-release --dry-run --no-ci` locally is not meaningful without the token, so verify by the first real release after merge (tag, GitHub release, npm version, installer names, formula commit).
