# Budget and deployment

Planning estimate in USD for one existing Pro seat, one Supabase project and 30 accounts. Check live rates before deployment. No production billing changes requested.

| Choice | Expected incremental monthly cost | Tradeoff |
|---|---:|---|
| Vercel Pro + Supabase Free database, Auth and Realtime | $0 within allowances | Recommended. One provider for state, identity and notifications. Free projects can pause after a week of inactivity. |
| Same with Supabase Pro | $25 starting price for one Micro project | About $45 combined before tax or extra usage. Consider for availability or backups. |
| Vercel + Neon Free + HTTP polling | $0 if within quotas | Neon offers 100 CU-hours per project monthly. Requires a separate auth approach and repeated reads even during discussion. |

[Vercel pricing](https://vercel.com/pricing) lists $20/month and $20 included usage credit. Other projects can consume that credit. [Vercel Postgres](https://vercel.com/docs/postgres) moved to external Marketplace integrations. Database billing is separate. [Neon pricing](https://neon.com/pricing) and [Supabase pricing](https://supabase.com/pricing) are provider terms. Supabase Free includes 500 MB database storage, 5 GB uncached egress and 50,000 monthly active users. [Realtime pricing](https://supabase.com/docs/guides/realtime/pricing) lists 2 million messages and 200 peak connections on Free. [Limits](https://supabase.com/docs/guides/realtime/limits) include 100 messages/second. Pro includes 5 million messages then $2.50 per additional million. Free limits can interrupt play.

## Sizing example

Assume 100 half-hour matches per month, 11 phones each, 200 published changes per match including lobby. Budget one send plus eleven deliveries each. That is 240,000 message units, 12% of Free. Two full rooms use 22 sockets before duplicate tabs. Coalesce each room to at most two sends per second during bursts (48 units/s across two rooms). Never use Broadcast for heartbeats.

At one snapshot per delivery, 220,000 reads × 4 KB ≈ 0.88 GB of app response bodies. Heartbeats add 132,000 requests and small writes. Return version only when unchanged. These figures exclude retries, assets, protocol overhead, auth, previews and database traffic. Keep canonical reads compact, store only current state, and measure actual provider egress separately. Continuous two-second polling alone would produce 990,000 requests over the same player time with up to two seconds of lag. Fast SQL does not wake another phone. Push a change signal, fetch only the caller's view, recover missed signals by heartbeat.

## Deployment checklist

- Use local Supabase for development. Choose nearby database and Vercel function regions. Connect Next.js through the transaction pooler with prepared statements disabled if required by the driver. Use a low per-instance connection cap.
- Configure NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, server-only DATABASE_URL, SUPABASE_SECRET_KEY and APP_ORIGIN per environment. Use a distinct preview backend or disable remote previews. Never connect arbitrary PR builds to production.
- Apply reviewed migrations, verify table grants and private channel policies, disable public Auth signup at provider level for server-mediated creation. Verify username login and session refresh on real phones.
- Run release gates, deploy only when authorized, test invite links over HTTPS from a messaging app. Before game night check project status and run a two-phone sync check. Monitor database size, egress, realtime peak and function cost after the first full room. Set usage alerts where available and investigate at 70% of quota. No automatic plan upgrade.
- Keep schema changes additive. Take a protected database backup before destructive migrations. Roll back the Vercel build on errors, keep old match reducers until live matches finish. Never roll back player records simply to reverse a UI release.
