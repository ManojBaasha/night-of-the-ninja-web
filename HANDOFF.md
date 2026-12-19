# Implementation handoff

Current state: planning only. No application code, dependencies, migrations, tests or deployed resources yet. Start with [milestone 1](prompts/01.md). Run one prompt at a time.

| Milestone | Deliverable | Entry condition |
|---|---|---|
| [1](prompts/01.md) | Accounts and app shell | Ready to scaffold |
| [2](prompts/02.md) | Private rooms and test adapter | Gate 1 passes |
| [3](prompts/03.md) | Realtime and reconnect | Gates 1–2 pass |
| [4](prompts/04.md) | Night of the Ninja reducer and projections | Gates 1–3 pass |
| [5](prompts/05.md) | Private game integration | Gate 4 passes |
| [6](prompts/06.md) | Results UI and release checks | Gate 5 passes |

Use [engine contract](docs/game.md), [private views](docs/visibility.md) and [scenario suite](docs/scenarios.md) as one specification. Preview can use the documented provisional manifest and V1 decisions. Before release verify Ninja multiplicities and Honor counts or record acceptance of the defaults. Review the permanent exit and ambiguous card rulings. No automated tests have run against implementation code yet.

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. These are planned checks. No game has been built or played yet.

## First session

1. Read AGENTS.md, README.md and docs. Check git status and preserve the planning files. Verify node, pnpm and Docker with node --version, pnpm --version and docker info. Docker must be running for local Supabase integration tests.
2. Scaffold without replacing this Git repository. Add the Supabase CLI as a pinned development dependency. After scaffolding use pnpm exec supabase init once, then pnpm exec supabase start. Keep generated secrets local. Apply migrations to the local instance only. Never reset a linked database.
3. If Docker is unavailable, complete independent UI, validation and unit work. Leave database checks marked pending until local integration succeeds. Use local credentials for tests and defer any hosted smoke checks to an authorized environment.
4. Run pnpm lint, pnpm typecheck, pnpm test, pnpm test:e2e and pnpm build. Match the tests to [the current gate](docs/tests.md). Keep the next milestone blocked on failing or unrun automated gates.

## Progress log

Append a dated entry after each session with the milestone, changed paths, commands and actual results, pending device checks, unresolved scope decisions and next prompt. Update the current state above.
