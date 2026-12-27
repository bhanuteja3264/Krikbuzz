# Database design

The [Prisma schema](../packages/database/schema.prisma) and migrations define the current database. The [full design](database/schema.sql) is a draft that repeats the accounts tables. Do not run that file against the development database.

## Relationships

```mermaid
erDiagram
  MATCHES ||--o{ MATCH_CYCLES : contains
  MATCH_CYCLES ||--o{ INNINGS : contains
  INNINGS ||--o{ OVERS : contains
  OVERS ||--o{ BALLS : contains
  USERS ||--o{ PREDICTIONS : makes
  OVERS ||--o{ PREDICTIONS : receives
  MATCH_CYCLES ||--o{ CHAT_MESSAGES : hosts
  USERS ||--o{ CHAT_MESSAGES : writes
  BALLS ||--o| COMMENTARY : has
  MATCHES ||--o{ OUTBOX_EVENTS : publishes
```

Matches retain the stable public ID; cycles separate repeated demo games. Innings, overs and balls supply the cricket timeline. Users belong to Cognito for authentication; this database stores the Cognito subject, public identity and app role, never passwords. Predictions belong to a specific over and user; chat retains the account and the public name shown when posted. Commentary attaches to a ball through `ball_commentary`, keyed by `(match_id, seq)`, with source `ai` or `fallback`. The delivery row itself retains deterministic commentary so a model outage cannot leave a ball without text. The outbox records events to publish after a successful transaction. Teams, players and admin audits support the scorecard and administration.

## Keys, rules and indexes

Every table has a primary key. Foreign keys link related rows; composite keys on balls ensure its match, cycle, innings and over agree. `(match_id, seq)` is unique and indexed for replay. `matches.next_seq` is increased under a row lock in the same transaction as the ball and outbox insert. Sequence numbers continue across demo cycles. A partial index permits only one live cycle per match.

`(user_id, over_id)` prevents duplicate predictions. To lock predictions on the first delivery, the prediction submission and ball ingestion transactions must both lock the **same over row**, check/change its status and commit atomically. An index supports scoring all predictions in an over. Application transactions must also update scores and process over scoring idempotently; a unique constraint alone does not stop late predictions.

The source-event index handles repeated IDs only when a provider supplies stable IDs. It does not prove equivalence between different providers. Indexes on chat, pending outbox items and audits support their expected access patterns. Redis is for live fan-out, snapshots and an atomic shared chat rate limit; it is not the durable store.

## Important limitations and decisions

- Over numbers are provisionally zero-based in SQL; the external API convention needs an explicit decision and tests.
- Derived innings and over scores are cached aggregates. Transactional updates and reconciliation against balls are required. Individual run types are separated; wicket details and complicated cricket rules need domain validation and tests.
- Missing balls cannot be recovered from snapshots. Source corrections, penalty runs outside deliveries, abandoned/incomplete overs, match result, lineups and provider-specific IDs require further modeling before production. Do not invent an event to fill gaps.
- Replaying `bigint` sequence values to JavaScript requires safe serialization; the contract requires a JSON integer, so establish a safe integer bound and validation.
- Cognito owns identity linking. Keep one local profile per canonical Cognito subject. Only link after the user proves control of both identities. Treat `email_verified` as a cached flag and check current Cognito verification before sensitive changes. An unverified signup must never reserve an address as proof of ownership.
- Admins can grant `can_moderate_chat` separately from the fan/admin role. Moderators can remove messages or set a temporary `chat_muted_until`. Reserve account bans and simulator access for admins.
- Chat rows store the stable match ID and integer demo cycle, public-name snapshot, body, moderation status and removal timestamp. PostgreSQL post-window rows serialize submissions per account and are pruned on each valid post. The API's daily retention task derives each cycle completion from its second-innings terminal ball and purges every chat status after 30 days; it never purges the active cycle. Message bodies are not copied into audit records.
- `ball_commentary` is written asynchronously after `match_balls` commits. Its foreign key ties each result to a stored delivery, while the match store uses only `ai`-sourced rows to overlay replay/snapshot commentary. Top-scorer answers aggregate stored `batter_runs` (not extras) after filtering by the requested cycle and optional innings.
- Durable commentary job retries, score corrections, provider health history, player/team match membership and exact leaderboard scope remain implementation design work. Commentary provider failures use the deterministic delivery line; no failed output is published. Chat moderation records share the message's 30-day post-match retention rather than a separate retention period.
- Check constraints do not enforce cricket rules, authorization, abuse moderation, delivery order, consistent event publishing or rate limits. These need application logic and integration tests.

## Local PostgreSQL on Windows

For development with PostgreSQL 18 installed in the standard Windows location and Node.js 24, run these commands from the project folder.

| Command | Purpose |
| --- | --- |
| `node scripts/local-postgres.mjs start` | Create the isolated cluster on first use or restart it after a reboot. Verify the application login. |
| `node scripts/local-postgres.mjs status` | Test the database name, login, port and non-superuser status. |
| `node scripts/local-postgres.mjs copy-password` | Copy the application password for pgAdmin. Clear the clipboard after pasting. |
| `node scripts/local-postgres.mjs stop` | Shut down just the project cluster. Close active work first. |

In pgAdmin choose **Servers → Register → Server**. Set the name to **Krikbuzz Local**. In **Connection**, set the host to `127.0.0.1`, port to `5433`, maintenance database to `krikbuzz` and username to `krikbuzz`. Paste the copied password and save. Skip registration if this connection is already visible.

After [running the migration](../README.md#run-the-accounts-feature), open **Databases → krikbuzz → Schemas → public**. Right-click **Tables → Refresh**. The `users` table holds app profiles, `admin_audit` records moderator grants and revocations, and `_prisma_migrations` tracks applied changes. To inspect profiles, right-click **users → View/Edit Data → All Rows**. An empty list is expected before the first successful login. Leave the separate `postgres` database alone.

The development data, administrator password and application connection file live under `%LOCALAPPDATA%\Krikbuzz\postgres18` outside the project. Keep this directory private. The application connection file is `database.env`. Use its `DATABASE_URL` in the server environment. Leave the administrator credential private to the cluster. This setup runs on demand and does not change any existing server on port 5432.

## AWS option

Amazon RDS for PostgreSQL can host the same database. Begin locally and select an eligible small Single-AZ RDS instance for a demo only after checking the region, actual free-plan eligibility, storage, backups, credits and projected charges. Single-AZ is not highly available. Production requires appropriate backups, recovery tests, encryption, private networking and a sized availability plan. Do not post passwords or AWS access keys in chat; access can later be granted using a scoped role or configured profile.

The selected AWS region is Mumbai (`ap-south-1`). Check plan eligibility and costs before provisioning. This design creates no AWS resources.
