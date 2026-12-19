# night-of-the-ninja-web

Planning only • Next.js on Vercel • 4–11 friends • phone portrait • external voice call

Planning only. The target is a 4–11 player mobile adaptation of Night of the Ninja for private groups. No application code, publisher files or deployment. The rules specification identifies inferred quantities and proposed digital rulings separately from publisher instructions.

**Start here:** [Current handoff and prerequisites](HANDOFF.md) · [Physical game references and inventory](docs/references.md)

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. These are planned checks. No game has been built or played yet.

## Reading order

1. [Product and phone flows](docs/product.md) covers the group experience and room lifecycle.
2. [Hosting and budget](docs/hosting.md) compares delivery methods and gives deployment checks.
3. [Server contract](docs/server.md) defines storage, permissions, commands and synchronization.
4. [Engine](docs/game.md), [visibility](docs/visibility.md) and [worked test cases](docs/scenarios.md) define the game-specific implementation.
5. [Verification](docs/tests.md) lists concrete release gates.
6. [Sequential prompts](prompts/README.md) gives the implementing model one assignment at a time. Start with [AGENTS.md](AGENTS.md).

## Reference notes

- [Colonist release history](https://colonist.io/patch-notes) documents private rooms, sharing links on mobile and reconnect behavior. Adopt the short invite-to-seat flow and keep the primary action obvious. Omit public matchmaking and the social graph.
- [Netgames](https://netgames.io/games/) and [One Night online](https://lerman01.github.io/OneNightUltimateWerewolf/) show the pattern of a phone as a private player screen during a group conversation. Keep voice outside the app.
- Brotherwise lists [Night of the Ninja](https://www.brotherwisegames.com/night-of-the-ninja), its [core PDF](https://www.brotherwisegames.com/s/NightoftheNinjaCoreRulebook.pdf) and [FAQ](https://www.brotherwisegames.com/s/NightOftheNinjaFAQ.pdf). These are external references only. Use original UI and art. Keep the supplied documents outside Git.

## Assumptions to validate in playtests

A room has one match at a time. Only a player can permanently surrender their own seat. A missing player who cannot return can be retired by unanimous agreement of the other connected active players under the safeguards in the product spec. Completed results include forfeits. Usernames and aggregate stats are visible to signed-in users. No automatic password recovery.
