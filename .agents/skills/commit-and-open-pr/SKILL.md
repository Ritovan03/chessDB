---
name: commit-and-open-pr
description: Prepare and open a LichessDB pull request using the repository's PR title rules. Use when the user requests a pull request.
---

# Commit and open a pull request

1. Review the branch, working tree, staged diff and target branch. Stage only changes belonging to the request. Plan the commit series before staging. Always split multi-part work into focused commits with one logical purpose each. Follow the feat/plan-phases example: architecture, phase guides and examples, milestone and risk tracking, the shared-page design change, and repository checks landed as separate commits. Order commits so prerequisites come first, and keep each change with the tests and documentation it needs. Use one commit for a genuinely indivisible change or when the user explicitly requests one.
2. Use the format in the [repository guide](../../../README.md#commits-and-pull-requests). Use a short description of the change. Stage and review one part at a time. If a file spans parts, stage only the hunks for the current commit. Run `git diff --cached --check` and the relevant verification before each commit. Run `npm ci` to activate Husky if the hooks are missing. Let the commit hook run.
3. When authorized to open a PR, review the full diff against the actual target branch and push the intended head branch. Use `gh pr create` with explicit base, head and title. Validate the title first with `node scripts/check-change-title.mjs pr "<title>"`. Write the body to a temporary file and pass it with `--body-file`. Summarize the change and list the checks actually run.
4. If a PR already exists for the branch, report its URL and update it only as requested. After opening a PR, verify its URL, title, base and head. Report commit hashes and verification results.
