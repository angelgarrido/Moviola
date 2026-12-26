# Inventory

Everything Moviola depends on outside this repository, and every file inside it that holds configuration. Keep it up to date when you add, rename or retire something. Never write secret values here, only names and where they live.

Last reviewed: 2026-12-26.

## Planning, tickets and AI

| What | Where | Notes |
| --- | --- | --- |
| Ticket system | GitHub Issues: <https://github.com/angelgarrido/moviola/issues> | One issue per piece of work; branches and PRs reference it (see `CLAUDE.md` → "Branches, commits and PRs"). |
| Board | GitHub Projects: <https://github.com/users/angelgarrido/projects/2> | "Moviola" board, linked to the repo. Items without a status are unprioritized backlog. Managing it from `gh` needs the `project` scope; the stored login has it, but the `GITHUB_TOKEN` env var overrides it, so run `env -u GITHUB_TOKEN gh project …`. |
| Backlog: deploy from Actions | [#3](https://github.com/angelgarrido/moviola/issues/3) | Not prioritized. Manual deploy button through AWS OIDC. |
| Claude project | <https://claude.ai/code/project/chan_01Nutymn5RzbDbX2yEUj37az> | Claude Code project on claude.ai where the earlier sessions ran (PRs #1 and #2). |
| Claude Code config | `CLAUDE.md`, `.claude/` | Rules, reviewer agents (`pr-`, `security-`, `adversarial-reviewer`), `/commit-push-pr` and settings (attribution off, secrets and deploys blocked). Personal overrides go in `.claude/settings.local.json`, which git ignores. |
| Claude Code memory | `~/.claude/projects/-Users-angel-code-Moviola/memory/` | Local to this machine, and tied to the folder path: renaming the folder starts a new, empty memory. |
| Reference repo | `today`: <https://github.com/angelgarrido/today> (local `~/code/today`) | Source of the working principles, agents, branch, PR and testing conventions, secrets scripts and the coverage-floor approach. |

## Code and delivery

| What | Where | Notes |
| --- | --- | --- |
| Repository | <https://github.com/angelgarrido/moviola> | Public. Renamed from `Moviola` on 2026-12-26; GitHub redirects the old URL. Default branch `main`. |
| Pull requests | <https://github.com/angelgarrido/moviola/pulls> | #1 (SST real-time app), #2 (brand and characters) merged. |
| CI | GitHub Actions, `.github/workflows/ci.yml` | Jobs `checks`, `attribution`, `secrets` (gitleaks). No deploy job. |
| Branch protection | GitHub → Settings → Branches → `main` | **Pending** (turned on after the history rewrite is pushed): requires a PR and the three CI jobs to pass; no force pushes. |
| Legacy site | GitHub Pages: <https://angelgarrido.github.io/moviola/> | Built from `main` (root `index.html`, the old single-file version). To retire once `moviola.agp.cat` works. |

## AWS

Nothing has been deployed yet: the resources below are what `sst.config.ts` will create.

| What | Value |
| --- | --- |
| Account | `760455536399` |
| Login | `npm run sso` → `aws sso login --sso-session=neurobrew` |
| CLI profile | `moviola-temp` (dropped in CI, when `CI` is set) |
| Region | `eu-west-3` (Paris) |
| Stages | `dev`, `prod`, and personal stages for `npm run dev` / `npm run deploy` |
| Tags on every resource | `project=moviola`, `owner=angelgarrido`, `managed_by=sst`, `environment=<stage>` |
| SST state | Kept by SST in the account (`home: 'aws'`) |

Resources for each stage:

- **`Web`** (`sst.aws.StaticSite`): S3 and CloudFront, serving `web/dist`.
- **`Api`** (`sst.aws.Function`): a Lambda with a Function URL. CORS allows the stage domain and `http://localhost:5173`.
- **`Realtime`** (`sst.aws.Realtime`): IoT Core with a custom authorizer (`functions/src/authorizer.ts`). Topics live under `moviola/<stage>`.

Outside `eu-west-3`: the CloudFront certificate (in `us-east-1`) and the DNS records in Route 53, which is global. `npm run remove -- --stage <stage>` deletes those as well.

## Domains

| Stage | Domain |
| --- | --- |
| `prod` | `moviola.agp.cat` |
| any other | `<stage>.moviola.agp.cat` (e.g. `dev.moviola.agp.cat`) |

DNS: Route 53, SST's default for `domain`. **To confirm:** that the `agp.cat` hosted zone is in account `760455536399`, and where the `.cat` domain is registered.

## Secrets

| Name | Used by | Stored in |
| --- | --- | --- |
| `SecretTmdbToken` | `Api` (TMDB proxy, `Authorization: Bearer`) | SST secret per stage, loaded from `.secrets.<stage>` |
| `SecretTmdbApiKey` | Nothing in the app (TMDB issues it together with the token); kept as a fallback for manual tests | `.secrets.<stage>` only (not declared in `sst.config.ts`) |
| `SecretRoomTokenKey` | `Api`, `Realtime` authorizer (signs and checks room tokens) | SST secret per stage, loaded from `.secrets.<stage>` |

- **Local files:** `.secrets` (personal stage), `.secrets.dev` and `.secrets.prod`. Git ignores them; `.secrets.template` lists the keys.
- **Loading:** `npm run secrets:load*`, or automatically by `npm run deploy*`.
- **CI:** no secrets yet. Issue #3 would add them as GitHub environment secrets.
- **Source of the TMDB key:** **to confirm.** It is the TMDB account's API key; record which account owns it.

## Third-party services

| Service | Used for | Where in the code | Notes |
| --- | --- | --- | --- |
| TMDB API | Movie data and search | `functions/src/api.ts` (proxy), `web/src/api.ts` | `https://api.themoviedb.org/3`. The proxy only allows `TMDB_ALLOWED` paths. TMDB's terms require the notice that ends the README. |
| TMDB images | Frames and posters | `web/src/api.ts` → `imageUrl` | `https://image.tmdb.org/t/p/` |
| YouTube (no-cookie) | Trailers | `web/src/ui.ts` | `https://www.youtube-nocookie.com/embed/` |
| Google Fonts | Bebas Neue, DM Sans | `web/index.html` | |

## Configuration sources in the repo

| File | Configures |
| --- | --- |
| `sst.config.ts` | AWS provider, profile, region and tags; all resources; domains; the `VITE_*` values injected into the web build |
| `package.json` | Workspaces and scripts (`sso`, `dev`, `demo`, `test`, `test:coverage`, `typecheck`, `build`, `secrets:load*`, `deploy*`, `remove`) |
| `web/package.json`, `functions/package.json` | Workspace dependencies and the Vite scripts |
| `vitest.config.ts` | Test run and the coverage floor |
| `web/tsconfig.json`, `functions/tsconfig.json` | TypeScript per workspace |
| `.nvmrc` | Node version (CI reads it too) |
| `.secrets.template` | Names of the secrets each stage needs |
| `.github/workflows/ci.yml` | CI jobs |
| `.claude/settings.json` | Claude Code: attribution off, denied commands and files |
| `.gitignore` | Build output, coverage, `.sst/`, secrets, local Claude settings |
| `web/src/categories.ts` | TMDB IDs for the categories. All verified against the TMDB API on 2026-12-26: companies, watch providers in `ES`, genres, and each category returns enough movies (smallest: Studio Ghibli, 26). |

## Brand

- **Brand book:** `docs/brand/brand-book.md`
- **Logo originals:** `assets/brand/`
- **Web logo and favicon:** `web/public/`
- **Characters:** drawn in code, in `web/src/characters.ts`
