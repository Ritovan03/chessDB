---
name: commit
description: Create local Git commits for LichessDB using the repository's Husky rules. Use when asked to commit changes locally.
---

# Commit locally

1. Check the current branch, working tree, and staged diff. Stage only the files in scope. If unrelated changes are staged, preserve them by committing only the intended paths.
2. Use a concise subject in the [repository format](../../../README.md#commits-and-pull-requests), such as `docs(plan): explain page rollover`. Split independent changes when the request calls for separate commits.
3. Check the intended diff for whitespace errors and run the relevant verification. If Husky is missing, use `npm ci` from the repository root. Let the commit hook validate each subject.
4. Verify the resulting commits and working tree. Report the hashes, subjects, and checks. A commit request authorizes local commits. Push or open a PR only when the user explicitly requests that action.
