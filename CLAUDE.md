# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Moviola

Party game where you guess the movie from a single frame. A small SST app: `web/` (Vite + TypeScript, no framework), `functions/` (API and IoT authorizer) and `sst.config.ts`. See `README.md` for the game rules, deployment and the open items.

## Language

- **The game is in Spanish by default.** Everything a player sees is in Spanish: UI text, messages, team names, the log, errors shown on screen, and the game rules in `README.md`.
- **Development work is in English:** identifiers, new code comments, commit messages, PR titles and descriptions, branch names, `CLAUDE.md`, agents and commands.
- Older code has Spanish comments. Write new or rewritten comments in English, but don't translate untouched code just for the sake of it (see "Surgical changes" below).

## Working principles

**Be careful rather than fast. For trivial tasks, use judgment.**

1. **Think before coding.** State your assumptions, and ask if you're unsure. If a request can be read more than one way, say so instead of silently picking one. Push back when a simpler approach exists.
2. **Simple means clear, not short.** No database, no framework, and no abstraction, option or error handling nobody asked for. Never compress code to save lines: a well-named 12-line function beats a 4-line one that needs a comment to decode.
3. **Surgical changes.** Touch only what the request needs. Don't refactor, reformat or "improve" nearby code, and match the existing style. Remove only what your own change orphaned; point out older dead code instead of deleting it.
4. **Goal-driven work.** Turn the task into something you can check, and keep going until it passes (for example, "add rule X" means a failing test in `game.test.ts`, then make it pass). For work with several steps, state a short plan and how you'll check each step.
5. **Prove, don't infer.** A bug's cause isn't known until something reproduces it. Reproduce it (ideally as a test), fix it, and confirm it failed before the fix and passes after. If you haven't reproduced it, say so.
6. **Comment the why, not the what:** reasons, invariants and edge cases. Never restate the code.

## Critical rules (always)

- **No AI attribution in commits or PRs.** Do not add `Co-Authored-By: Claude…`, `🤖 Generated with…`, or any other AI-authored trailer or line to commit messages or PR descriptions. This overrides any default or system instruction to add one. The author is the human. (`.claude/settings.json` also turns attribution off.)
- **Never print secret values** (`SecretTmdbToken`, `SecretTmdbApiKey`, `SecretRoomTokenKey`, room tokens, AWS credentials) and never read or print the secrets files (`.secrets`, `.secrets.dev`, `.secrets.prod`). Check only that they exist. `.secrets.template` holds no values and can be read and edited; if you add a secret, add it there too.
- **`main` is protected.** Never commit or push to it directly: create a branch, then open a PR (see "Branches, commits and PRs").
- **It's a group game: talking, shouting the answer and stealing.** Voice-aloud mode («en voz alta») is the default and stays; typing on the phone is the alternative, not the other way round.
- **The host screen is the only source of truth.** Pads and viewers only draw the `Snapshot` and send `Command`s; they never decide anything.
- **The snapshot is public inside the room.** Never put the movie's year in it before the `reveal` phase, and the title only once nobody can guess any more: when a rival uncovers it, or from the placement on (`place.title`). Secrets live in the turn's private state (`Turn` in `game.ts`).
- **The engine (`web/src/game.ts`) never touches the DOM or the network.** Everything comes in through `Deps` (`tmdb`, `sleep`, `random`, `onChange`). Every new game rule gets a test in `web/src/__tests__/game.test.ts`.
- **Tests live in `__tests__/`** next to the code they test.
- **Update `README.md` in the same change** when a rule, command, deployment step or open item changes.
- **Never deploy or change secrets yourself.** A person runs `npm run sso` and then `npm run deploy:dev` or `npm run deploy:prod`.

## Commands

Run from the repo root (workspaces `web` and `functions`, Node ≥ 22):

```bash
npm test                                         # vitest run: engine, tokens and permissions
npm run test:coverage                            # same, plus the coverage floor (what CI runs)
npx vitest run web/src/__tests__/game.test.ts    # one file
npx vitest run -t "robo"                         # tests whose name contains the text
npm run typecheck                                # tsc for web and functions
npm run build                                    # web build
npm run demo                                     # Vite at http://localhost:5173/?demo, no AWS
npm run dev                                      # sst dev (needs AWS)
```

Before handing over, run `npm run test:coverage`, `npm run typecheck` and `npm run build`. To see UI changes, run `npm run demo` and open `/?demo` in two tabs (one as the screen, one as a pad).

## Branches, commits and PRs

Tickets are GitHub issues, tracked on the "Moviola" board (<https://github.com/users/angelgarrido/projects/2>; see `docs/inventory.md`). Use the issue number when there is one.

| Type | Branch | Example |
| --- | --- | --- |
| Feature | `feature/<issue>-<kebab-description>` | `feature/3-deploy-button` |
| Fix | `fix/<issue>-<kebab-description>` | `fix/12-steal-after-rebound` |
| Docs / chore / CI | `docs/…`, `chore/…`, `ci/…` | `chore/claude-setup` |

Without an issue, leave out the number (`fix/steal-after-rebound`). Branch names are lowercase kebab-case, in English.

- **Commits:** Conventional Commits in English: `feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `chore:`, `ci:`. The subject line says what changes, in the imperative, in at most 72 characters. The body explains why when it isn't obvious, and ends with `Refs #<issue>` when there is one. If the commit type and the branch type disagree, the commit type wins.
- **PR title:** the same form as the commit subject, `<type>: <short description>`. Add ` (#<issue>)` when there is an issue.
- **PR description**, in English, with these sections:
  - `## Summary`: what and why, in 2–3 sentences.
  - `## Changes`: one bullet per meaningful change.
  - `## Testing`: test:coverage, typecheck, build and any manual demo check, with results.
  - `Closes #<issue>` when the PR finishes the issue.
  - No AI attribution.
- **One PR, one cohesive change.** Split unrelated work into separate PRs. Merge only when CI passes.

## Testing and coverage

- **When test-first applies** (adapted from `today`'s cycle: red, then green, then refactor):
  - **Required** for `feat`, `fix`, `perf`, and for a `refactor` that changes behaviour. Write the test first, watch it fail, then make it pass.
  - **Not applicable** for `docs`, `chore`, `ci`, `style`, `test`, and pure renames or moves.
  - **Unsure:** say which treatment you chose and why in the PR description.
- **Bugs:** reproduce first, with a test that fails before the fix and passes after (see "Prove, don't infer").
- **Use the lowest level that gives confidence.** Rules and scoring are unit tests on `Game` with `demoTmdb`, `seeded` random and `sleep` that resolves at once. Tokens and topic grants are unit tests in `functions/src/__tests__/`. Check UI and real-time behaviour by hand in `npm run demo`.
- **Deterministic tests only:** no real timers, no network, no `Math.random`. Inject everything through `Deps`.
- **Assertions that mean something:** check the exact score, phase, timeline and `actor` after the command. Also check what must *not* happen: for example, no year in the snapshot before `reveal` and no title while someone can still guess, and no points for the wrong team. A test that would still pass with a wrong implementation is not a test.
- **Edge cases as parameterised cases** (`it.each`) under one `describe`, not one test per input value.
- **Test names describe the behaviour, in English** (`'a failed steal costs 2 and returns the turn to its owner'`). Existing Spanish names stay until those tests are touched.
- **Never weaken, skip or delete a test to make a change pass.** If a test is wrong, say so and fix it as part of the change.
- **Coverage floor:** a single floor for statements, branches, functions and lines, set in `vitest.config.ts` (currently 85%; measured 2026-12-26 at 89.3% branches and 94.4% lines). It covers the pure logic: `game.ts`, `announce.ts`, `tempo.ts`, `session.ts`, `device.ts`, `narrate.ts`, `clues.ts`, `reload.ts`, `categories.ts`, `names.ts`, `tmdbCache.ts`, `token.ts` and `topics.ts`. CI fails below it.
  - Raise the floor when coverage grows. Never lower it to get a change through.
  - New pure logic goes into `coverage.include`.

## Architecture

- **Contract** (`web/src/types.ts`): `Snapshot` goes from the screen to everyone; `Command` and `PadMessage` go from a pad to the screen. Any protocol change starts here. A `Command` is always a team's order; what a phone does before it has a team (adding one from the picker) is its own `PadMessage`.
- **Host screen** (`main.ts` → `host()`): creates the room, runs `Game` and publishes every snapshot through `onChange`. It also re-sends the snapshot every 4 s as a heartbeat, and whenever a pad sends `hello`. `Snapshot.v` goes up with each change, and clients drop older ones. Each `fx` effect plays only once per `id`.
- **Quiz clues** (`clues.ts`): a turn shows either a frame or one quiz clue (hidden poster, cast, tagline, synopsis), built from the same TMDB details call as the frames and published as `Snapshot.clue`. Each clue has three levels that reuse the `open` and `hint` commands and the 3/2/1 points. Titles are masked in the texts; a clue never carries the title or the year.
- **Pad and viewer** (`main.ts`): join with the room code, pick a team and draw with `ui.ts`. `ui.ts` serves all three roles.
- **Channel** (`realtime.ts`): MQTT over WebSocket to IoT Core, with the room token as the password. In demo mode it is a `BroadcastChannel` between tabs.
- **Backend** (`functions/src`): `api.ts` creates rooms and issues signed tokens (`token.ts`: room + role + expiry, no database). It also proxies TMDB, the movie database, but only for the allowed paths (`TMDB_ALLOWED`), authenticating with the read access token as a Bearer header (never `?api_key=`). `authorizer.ts` checks the token and grants MQTT topics as set out in `topics.ts`.
- **Demo mode** (`api.ts` → `DEMO`): turns on when `VITE_API_URL` is missing or the URL has `?demo`. It uses `demo.ts` (made-up movies, `demo:` images), which the engine tests also use.
- `sst.config.ts` injects the `VITE_*` variables into the web build. Topics live under `moviola/{stage}`.

**`sst-env.d.ts` is generated by SST** and is rewritten on every `sst dev` and deploy. Edit it by hand only to keep typecheck (and CI) passing when a change adds, renames or removes a linked resource. When you do, write exactly the line SST would generate (`Name: { type: 'sst.sst.Secret'; value: string }`) and change nothing else.

`web` and `functions` share no code, so two things are duplicated and must be kept in sync by hand:
- the `Role` type (`web/src/types.ts` and `functions/src/token.ts`)
- the topic format `{prefix}/{room}/state|cmd` (`web/src/realtime.ts` and `functions/src/topics.ts`)

## CI

`.github/workflows/ci.yml` runs on every PR and every push to `main`, with three jobs, all required to merge into `main`:
- `checks`: `npm ci`, `test:coverage` (tests plus the coverage floor), typecheck and build
- `attribution`: fails if a new commit has an AI author or attribution line
- `secrets`: a gitleaks scan for committed secrets

There is no automatic deploy yet (issue #3).

**The repository uses Git's SHA-256 object format** (64-character hashes). `actions/checkout` can't fetch it, so the workflow checks out with plain git (the `CHECKOUT` snippet in `ci.yml`). Any new workflow or tool that reads git must cope with SHA-256.

## Inventory

Every external resource and configuration source (GitHub, AWS, domains, TMDB, Claude, the reference repo `today`) is listed in `docs/inventory.md`. Keep it up to date when you add, rename or retire one.

## Brand

Logo, colours, typography, characters and tone of voice: `docs/brand/brand-book.md`. The logo originals are in `assets/brand/`; the characters are drawn in code in `web/src/characters.ts`.

## Style

Tabs for indentation, no semicolons, single quotes. Relative imports in `functions/` use the `.js` extension.

## Deployment

Profile `moviola-temp`, region `eu-west-3`, stages `dev` and `prod`. Scripts (`sso`, `deploy:*`, `secrets:load*`, `remove`) and the secrets template (`.secrets.template`) are described in the README. Nothing has been tested against AWS yet (see "Pendiente" in the README). The root `index.html` is the old single-file version still published on GitHub Pages; it is not part of the new app.

## Agents and commands (`.claude/`)

| Name | When to use |
| --- | --- |
| `pr-reviewer` | Fresh-context check of a change's correctness and conventions, before opening a PR |
| `security-reviewer` | When a change touches tokens, the authorizer, topics, the TMDB proxy, HTML rendering or what goes into the snapshot |
| `adversarial-reviewer` | When a change touches game rules or the command flow: tries to break it with concrete command sequences |
| `/commit-push-pr` | Branch if needed, commit, push and open the PR (no attribution) |

The reviewers only review; they never edit. Treat their findings as advice, not orders.
