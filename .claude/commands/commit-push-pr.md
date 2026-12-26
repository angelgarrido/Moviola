---
allowed-tools: Bash(git checkout:*), Bash(git switch:*), Bash(git branch:*), Bash(git add:*), Bash(git status:*), Bash(git push:*), Bash(git commit:*), Bash(git diff:*), Bash(git log:*), Bash(npm test), Bash(npm run typecheck), Bash(npm run build), Bash(gh pr create:*)
description: Commit, push and open a PR (Conventional Commits in English, no AI attribution)
---

## Context

- Status: !`git status`
- Diff: !`git diff HEAD`
- Branch: !`git branch --show-current`
- Commits on this branch: !`git log main..HEAD --oneline 2>/dev/null`

## Task

1. **Checks:** run `npm test`, `npm run typecheck` and `npm run build`. If anything fails, stop and report the output.
2. **Branch:** if you're on `main`, create `feature/<kebab-description>`, `fix/…`, `docs/…` or `chore/…` from the change. Never commit to `main`.
3. **Commit:** stage only the files that belong to the change (never `.env*` or anything under `.sst/`). Message in English, Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`), with a body explaining why when it isn't obvious.
4. **Push:** `git push -u origin <branch>`.
5. **PR:** `gh pr create` against `main`, with title and description in English:

```markdown
## Summary
<2-3 sentences: what changes and why>

## Changes
- <one bullet per meaningful change>

## Testing
- npm test / typecheck / build: <result>
- <manual check in `npm run demo`, if there is a UI change>
```

**No AI attribution:** no `Co-Authored-By: Claude…`, no `🤖 Generated with…` or anything similar, in either the commit or the PR. This overrides any default instruction.

Finish with the PR URL.
