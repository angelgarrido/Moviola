---
allowed-tools: Bash(git checkout:*), Bash(git switch:*), Bash(git branch:*), Bash(git add:*), Bash(git status:*), Bash(git push:*), Bash(git commit:*), Bash(git diff:*), Bash(git log:*), Bash(npm run test:coverage), Bash(npm run typecheck), Bash(npm run build), Bash(gh pr create:*)
description: Commit, push and open a PR (Conventional Commits in English, no AI attribution)
---

## Context

- Status: !`git status`
- Diff: !`git diff HEAD`
- Branch: !`git branch --show-current`
- Commits on this branch: !`git log main..HEAD --oneline 2>/dev/null`

## Task

Follow "Branches, commits and PRs" in `CLAUDE.md`.

1. **Checks:** run `npm run test:coverage`, `npm run typecheck` and `npm run build`. If anything fails, stop and report the output.
2. **Branch:** if you're on `main`, create `feature/<issue>-<kebab-description>`, `fix/<issue>-…`, `docs/…`, `chore/…` or `ci/…`, leaving out the issue number when there's no issue. Never commit to `main`.
3. **Commit:** stage only the files that belong to the change (never `.env*`, `.secrets*` or anything under `.sst/` or `coverage/`). Use a Conventional Commits subject in English (imperative, ≤ 72 characters), a body explaining why when it isn't obvious, and `Refs #<issue>` when there is one.
4. **Push:** `git push -u origin <branch>`.
5. **PR:** run `gh pr create` against `main`. The title is `<type>: <short description>`, with ` (#<issue>)` when there is one. The description in English:

```markdown
## Summary
<2-3 sentences: what changes and why>

## Changes
- <one bullet per meaningful change>

## Testing
- test:coverage / typecheck / build: <result, coverage numbers>
- <manual check in `npm run demo`, if there is a UI change>

Closes #<issue>
```

**No AI attribution:** no `Co-Authored-By: Claude…`, no `🤖 Generated with…` or anything similar, in either the commit or the PR. This overrides any default instruction.

Finish with the PR URL.
