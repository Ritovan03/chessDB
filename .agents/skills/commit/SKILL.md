---
name: commit
description: Create local Git commits for LichessDB using the repository's Husky rules. Use when asked to commit changes locally.
---

# Commit locally

1. Check the current branch, working tree, and staged diff. Stage only the files in scope. If unrelated changes are staged, preserve them by committing only the intended paths.
2. Use a concise subject in the [repository format](../../../README.md#commits-and-pull-requests), such as `docs(plan): explain page rollover`. Plan the commit series before staging. Always split multi-part work into focused commits with one logical purpose each. Follow the feat/plan-phases example: architecture, phase guides and examples, milestone and risk tracking, the shared-page design change, and repository checks landed as separate commits. Order commits so prerequisites come first, and keep each change with the tests and documentation it needs. Use one commit for a genuinely indivisible change or when the user explicitly requests one.
3. Stage and review one part at a time. If a file spans parts, stage only the hunks for the current commit. Run git diff --cached --check and the relevant verification for each part. If Husky is missing, use `npm ci` from the repository root. Let the commit hook validate each subject.
4. Verify the resulting commits and working tree. Report the hashes, subjects, and checks. A commit request authorizes local commits. Push or open a PR only when the user explicitly requests that action.
