# Privacy checks

Use [visibility.md](visibility.md) as the audience specification. Build paired fixtures differing in one hidden fact. Use a fixed public history, random stream and opaque handles for comparison. Assert the authorized viewer sees the expected difference and every unauthorized viewer gets equivalent data. Normalize only nonsemantic transport noise. A blank response to everyone fails the positive control.

| Case | Change or operation | Expected |
|---|---|---|
| P1 | Change one player's hidden House, hand or Honor value without changing counts | Only authorized views change. Host and dead players have no override. |
| P2 | Swap versus keep the same Shapeshifter pair | Both targets lose free inspection in both runs. Earlier observations remain historical. No swap flag outside actor view. |
| P3 | Change Mystic sample or Grave Digger selection | Same public sequence up to an intentional reveal. Only acting player sees sampled faces. |
| P4 | Eligible versus ineligible declaration or reaction | Same public waiting barrier and progress shape. No auto-pass, eligibility count, conditional sound or private option label. |
| P5 | Logout, switch user in same browser, Back, refresh or resume after background | No cached private screen from previous identity. Covered cards have no accessible face label. |
| P6 | Outsider, removed member or prior match client requests a view or subscribes | No private data, no live access after retirement. Old channel cannot receive new room events. |
| P7 | Public reveal followed by death, concealed death, then redeal | Existing public fact retained until reset, hidden House stays hidden. Clear observations at new deal. |
| P8 | Invalid target, stale handle or wrong actor in local integration fixture | Safe error with no secret fields. No game mutation or extra draw. |

Inspect JSON, initial HTML, React Server Component payloads, WebSocket frames, DOM, accessibility tree, browser storage, cache, console, server errors and local logs. Realtime must carry only revision signals. Check keys, IDs, list lengths and ordering in addition to matching test sentinels. A CSS-hidden card is still present. Do not confuse an owner's authorized network view with what should be visible on a covered screen.

Run P5–P6 as features land, P1–P4 and P7 in the pure projection suite, then P1–P8 against the integrated app. Use synthetic local data only. Report case IDs and field paths with values redacted. Treat any disclosure as a release blocker.
