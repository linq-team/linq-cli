---
ticket: linqcl-556a
concepts: []
new_concepts: []
paths:
  - .github/CODEOWNERS
  - plans/linqcl-556a.md
contracts_changed: []
acceptance:
  - "`.github/CODEOWNERS` does not exist on the branch, and `find . -name CODEOWNERS -not -path './node_modules/*'` returns nothing (no file in `.github/`, root, or `docs/`)."
tests: []
decisions: []
epic:
---

Delete `.github/CODEOWNERS`, the only CODEOWNERS file in the repo. No code or docs reference it.
Per the ticket, Brian decided on 2026-12-09 (Jonathan agreed) that any single approval is enough to merge here.
