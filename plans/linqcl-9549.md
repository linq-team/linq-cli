---
ticket: linqcl-9549
concepts: []
new_concepts: []
paths:
  - .github/workflows/publish-assets.yml
  - plans/linqcl-9549.md
contracts_changed: []
acceptance:
  - "grep -r HOMEBREW_TAP_TOKEN .github/ returns nothing"
  - "publish-assets.yml update-homebrew runs in the release-bot environment and mints a token with actions/create-github-app-token scoped to owner linq-team, repositories homebrew-tap, permission-contents write"
  - "The formula commit on homebrew-tap is authored as linq-release-bot[bot] and pushed with the App token"
tests: []
decisions: []
epic:
---

Replace `secrets.HOMEBREW_TAP_TOKEN` in the update-homebrew job:

- Add `environment: release-bot` to the job. The workflow triggers are workflow_run and workflow_dispatch with no inputs, which the release-bot rules allow.
- New first step: `actions/create-github-app-token@v2` with `app-id: ${{ secrets.RELEASE_BOT_APP_ID }}`,
  `private-key: ${{ secrets.RELEASE_BOT_PRIVATE_KEY }}`, `owner: linq-team`, `repositories: homebrew-tap`,
  `permission-contents: write`.
- Use the step's `token` as GH_TOKEN. Set the git identity to `<app-slug>[bot]` and
  `<bot user id>+<app-slug>[bot]@users.noreply.github.com`, looking up the id with `gh api`.

Verifying the second acceptance item needs a real release. Before merge, only actionlint or a YAML parse can check the change.
