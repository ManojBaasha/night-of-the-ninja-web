# night-of-the-ninja-web

Planning only • Next.js on Vercel • 4–11 friends • phone portrait • external voice call

**Scope decision for the owner.** The requested title is the repository name. This is an independent platform plan. The playable example, **Lantern Run**, is a proposed original game about competing couriers. It has different objectives, actions, information and scoring from the published game. Treat it as optional. Build milestones 1–3 independently and confirm the game choice before milestone 4. No app, deployment, publisher assets or infrastructure are included.

**Start here:** [Current handoff and prerequisites](HANDOFF.md) · [Physical game references and inventory](docs/references.md)

## Reading order

1. [Product and phone flows](docs/product.md) covers the group experience and room lifecycle.
2. [Hosting and budget](docs/hosting.md) compares delivery methods and gives deployment checks.
3. [Server contract](docs/server.md) defines storage, permissions, commands and synchronization.
4. [Lantern Run](docs/game.md) defines the optional rules, state transitions and information boundaries.
5. [Verification](docs/tests.md) lists concrete release gates.
6. [Sequential prompts](prompts/README.md) gives the implementing model one assignment at a time. Start with [AGENTS.md](AGENTS.md).

## Reference notes

- [Colonist release history](https://colonist.io/patch-notes) documents private rooms, sharing links on mobile and reconnect behavior. Adopt the short invite-to-seat flow and keep the primary action obvious. Omit public matchmaking and the social graph.
- [Netgames](https://netgames.io/games/) and [One Night online](https://lerman01.github.io/OneNightUltimateWerewolf/) show the pattern of a phone as a private player screen during a group conversation. Keep voice outside the app.
- Brotherwise lists [Night of the Ninja](https://www.brotherwisegames.com/night-of-the-ninja), its [core PDF](https://www.brotherwisegames.com/s/NightoftheNinjaCoreRulebook.pdf) and [FAQ](https://www.brotherwisegames.com/s/NightOftheNinjaFAQ.pdf). These are external references only. Do not import their text, branding, graphics or game implementation.

## Assumptions to validate in playtests

A room has one match at a time. Only a player can permanently surrender their own seat. A missing player who cannot return can be retired by unanimous agreement of the other connected active players under the safeguards in the product spec. Completed results include forfeits. Usernames and aggregate stats are visible to signed-in users. No automatic password recovery.
