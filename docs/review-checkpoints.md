# Review checkpoints for the implementing model

Run the cumulative [release gates](tests.md). At each milestone inspect the diff against the specification, write the automated checks and execute them. After 3, 4 and 5 make a separate review pass looking for counterexamples. Record the reviewer and whether this was self-review. An independent reviewer is useful when available. No extra account or paid service is required.

| Gate | Evidence required before advancing |
|---|---|
| 1 | Auth and database checks, clean session switch P5, no server secrets in client output |
| 2 | Concurrent joins, membership isolation P6 and smallest/largest seat counts |
| 3 | Review transaction ownership, idempotency, topic rotation, P5–P6 and F1–F5, F7, F11 using adapter as needed |
| 4 | Review all 20 named scenarios, projection checks P1–P4 and P7, independent scoring and 8,000 completed simulations |
| 5 | Review every player's payloads P1–P8, F1–F11 and F14 with the real engine, B1 through visible terminal state after build |
| 6 | Repeat earlier checks, full B1–B6 on the same build, F12 isolation and physical F13. Reconcile history and statistics. Review provisional rulings. |

## Evidence and stop conditions

Update HANDOFF.md after every milestone. At gate 6 write a sanitized release report in docs/release-report.md. Record date, tested revision and local changes, environment, exact commands, exit status, case IDs, pass/fail/pending counts, fixes and regressions. Include per-seat-count simulation totals and one browser row per match.

| Case | Browser/version | Seats | Rounds | Duration | End screen reached by | Winners agree | Result rows | Recovery | Outcome |
|---|---|---:|---:|---|---|---|---:|---|---|
| Example template | pending | — | — | — | — | — | — | — | unrun |

A failing or unrun automated gate blocks advancement. Continue independent work within that milestone and document the precise blocker. Do not weaken assertions, delete tests, skip cases, replace real browser runs with API calls, hide flaky retries or change game rules to get green results. Reproduce failures and rerun after fixing. Preserve first-attempt outcomes. Missing physical devices or a display must be explicit pending items. Distinguish automated completion from physical-device sign-off. No unconditional release recommendation while required checks remain pending. No deployment in this assignment.
