# Krikbuzz Live

Krikbuzz Live is a mobile-first match centre for fans following cricket without video. All scores come from simulations.

## Start here for the demo

[Open Krikbuzz Live](https://krikbuzz.13-203-32-87.sslip.io/matches) · [Watch the accelerated demo](https://krikbuzz.13-203-32-87.sslip.io/matches/demo) · [Check API health](https://krikbuzz.13-203-32-87.sslip.io/api/health)

Open [Matches](http://localhost:5173/matches) locally. Choose the scripted India v New Zealand Test, Mumbai Harbour v Chennai Coast (`coast-cup`) or Bengaluru Blazers v Hyderabad Hawks (`five-over`). The Test has scheduled breaks and a scripted India win. Five-over games pause for changes of ends, wickets and innings breaks.

For a quick walkthrough, use [the accelerated match](http://localhost:5173/matches/demo). The `demo` ID is always available separately for judging. It plays a ball about every two seconds and loops without resetting its sequence.

**Try Replay ball** below the score. The ball travels from the bowler to the crease, then toward the simulated fielding position. The server stores the direction, delivery and stroke together so the caption, commentary and replay agree. Reduced motion keeps the landing point and route visible.

**Try Fan chat** with two signed-in fans on the same fixture. Tap Six, Four, Wicket, No-ball or Wide to preview a sticker. Tap the preview to remove it. Press Send to share the artwork alone or with a message. Chat uses the same moderation and rate limits for both.

## What the judges can verify

On 27 December 2026, 50 simultaneous clients connected to the Mumbai pilot over WSS. All 150 expected deliveries arrived in sequence. The largest measured latency upper bound was **76 ms**. Reconnect returned two missed deliveries and then the next live one. This was one run from one location. The pilot runs on a single host.

To repeat the measurement, set `KRIKBUZZ_TEST_ORIGIN` to `https://krikbuzz.13-203-32-87.sslip.io` and run `node scripts/check-live.mjs`. Six requests to the health endpoint bound the difference between the server and client clocks before the test.

| Check | Expected result |
| --- | --- |
| Disconnect and reconnect | The client supplies the last sequence it applied. The server buffers new deliveries during ordered PostgreSQL replay, then drains the buffer. |
| Ask “Who is the top scorer?” | The answer comes from stored batter runs. A question about the last over is refused because that scope is unsupported. |
| Predict during the current over | The next over accepts one pick per account. Even a wide or no-ball locks the over once it starts. |
| Call the simulation endpoint as a fan | The server denies the request. Admin actions are audited. |

The pilot allows 500 Bedrock requests per UTC day across all matches. Every ball gets immediate cricket commentary from the recorded action. The model can select a validated alternative cue on sampled deliveries. PostgreSQL supplies all numbers for Ask. The [deployment guide](docs/DEPLOYMENT.md) explains how the allowance prioritizes chat moderation and what happens when it runs out.

The React client lives in `apps/frontend`. The Fastify server lives in `apps/backend`, with match and prediction routes in their own folders. Shared cricket rules live in `packages/cricket`, and the database schema and migrations in `packages/database`. Run the npm commands from the repository root.

Open the [live scorecard](http://localhost:5173/matches/demo) after starting both servers. Two fictional teams play five-over matches on a loop. The client loads a snapshot, follows committed deliveries over WebSocket and resumes from its last sequence after a disconnect. Run `node scripts/check-live.mjs` to test 50 local clients and ordered replay. Each ball is published immediately with deterministic commentary; when `BEDROCK_COMMENTARY_MODEL_ID` is configured, an asynchronous Bedrock call can replace that line after factual validation. “Ask the match” uses Bedrock only to interpret supported questions; names and statistics are computed from PostgreSQL, and a grounded parser remains available when Bedrock is unavailable. Unsupported match, historical and future scopes are refused. Fans can submit one runs bucket per upcoming over. The leaderboard updates when the over is settled. Fan chat is persisted and broadcast per match and cycle; sending requires a configured Bedrock Guardrail.

| Directory | Contents |
| --- | --- |
| [apps/frontend](apps/frontend) | React entry point, account screens in `accounts/`, scorecard in `matches/` |
| [apps/backend](apps/backend) | Fastify startup, authentication and permission checks |
| [apps/backend/matches](apps/backend/matches) | HTTP routes, PostgreSQL queries and simulator lifecycle |
| [packages/cricket](packages/cricket) | Delivery rules, simulated teams and shared score types |
| [packages/database](packages/database) | Prisma schema, SQL migrations and database connection |
| [infra](infra) | Cognito pre-signup Lambda source |
| [scripts](scripts) | Local setup and verification tools |
| [tests](tests) | API, scoring and PostgreSQL tests, plus Playwright tests in `browser/` |
| [docs](docs) | PRD, feature status, architecture, AWS setup and design decisions |

The match API exposes `GET /api/matches` and `GET /api/matches/demo/balls?since=0`. Use the last received sequence as `since` to fetch subsequent deliveries in order.

### Try the matchday extras

Open `/matches/demo` online, wait for a delivery, then switch the browser offline and reload. The saved scorecard includes the delivery time. Scoring shots and wickets have compact animations that follow the device's reduced-motion setting. On browsers offering speech recognition, **Dictate question** fills the Ask field for review.

After the sixth migration is applied, the API records a recap at each innings boundary. To enable device wicket alerts, generate a VAPID pair once with `npx web-push generate-vapid-keys`. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and a contact such as `VAPID_SUBJECT=mailto:ops@example.com` in the server environment and restart the API. Use HTTPS or localhost, sign in, select **Get wicket alerts**, and grant browser notification permission. Keep the private key on the server.

## Run the accounts feature

Use Node.js 24 and npm from the repository root. Follow the [local PostgreSQL instructions](docs/DATABASE.md#local-postgresql-on-windows) and [Cognito setup](docs/AUTH_SETUP.md). On Windows the API reads the app connection from the local database helper when `DATABASE_URL` is empty. For a different installation, set `DATABASE_URL` to a dedicated development database.

```powershell
node scripts/local-postgres.mjs start
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd run api
```

Run `npm.cmd run web` in a second terminal. Open [Krikbuzz Live](http://localhost:5173/) and [API health](http://localhost:3000/api/health). The Vite development proxy forwards `/api` to Fastify. Keep the hostname `localhost` on both ports for the callback and cookies.

To enable chat posting, configure an Amazon Bedrock Guardrail with content filters, then set `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION` in the API environment. The API also needs AWS credentials from the SDK credential chain with `bedrock:ApplyGuardrail` permission. Without the guardrail configuration, message posting fails closed with a retryable service error; tests use a simulated moderation adapter and do not call Bedrock.

To enable AI commentary and question interpretation, set `BEDROCK_COMMENTARY_MODEL_ID` to a Bedrock model available in `AWS_REGION` and grant the API role `bedrock:InvokeModel` for that model. Ball delivery does not wait for inference; a timeout, unavailable model, invalid commentary or concurrency limit keeps deterministic commentary. Ask never uses generated facts: Bedrock classifies the question and PostgreSQL supplies every name and statistic. If Bedrock is unavailable, the endpoint uses a limited grounded parser and refuses unsupported scopes.

## Verify changes

| Command | What it checks |
| --- | --- |
| `npm.cmd test` | API contract, cookie and OAuth checks, role restrictions, throttling and signup trigger with test identities |
| `npm.cmd run test:db` | Two temporary profiles on the local Krikbuzz server, alias persistence, admin audit and bans. The test removes its own rows. |
| `npm.cmd run test:web` | Sign-in, account creation and keyboard use in local Chrome with simulated authentication |
| `npm.cmd run build` | TypeScript checks and production web bundle |
| `node scripts/check-cognito.mjs` | Public Cognito configuration and Google redirect |

## For judges and contributors

- [Product requirements](docs/PRD.md): audience, features, user stories and success criteria.
- [Feature checklist](docs/FEATURES.md): the planned features and their build status.
- [Technology stack](docs/TECH_STACK.md): selected tools and the reasons for choosing them.
- [Development sign-in setup](docs/AUTH_SETUP.md) covers the Mumbai Cognito user pool, local callback and Google sign-in settings.
- [Architecture](docs/ARCHITECTURE.md): project structure, data and API flows, security and performance.
- [Database design and proposed SQL](docs/DATABASE.md): tables, relationships, constraints, indexes and AWS considerations.
- [Architecture decision](docs/decisions/0001-realtime-and-data-sources.md): why durable replay and interchangeable providers matter.

The simulator runs inside the API process. Real-provider integrations remain planned.
