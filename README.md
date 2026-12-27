# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre in development for fans who cannot watch the broadcast.

**Current build** — Local accounts, profile preferences, server-side permissions and the health endpoint. The development Cognito pool and pre-signup Lambda support immediate fan signup with separate email verification. Email and Google sign-in, password recovery, session restoration and alias persistence were verified. The three match simulations share one match centre. Production deployment is pending.

## Start here for the demo

Open [Matches](http://localhost:5173/matches) and choose a simulation. The India v New Zealand Test follows its saved clock with 20–40 seconds per delivery during play, scheduled breaks and a scripted India win. Bengaluru Blazers v Hyderabad Hawks (`five-over`) runs five overs per side with 20–40 seconds between balls. Mumbai Harbour v Chennai Coast (`demo`) keeps the competition feed under three seconds per delivery. All three use the same live score, chat, predictions, leaderboard, Ask, commentary and offline scorecard components.

Deployment, backups and production callbacks are covered in [the deployment guide](docs/DEPLOYMENT.md).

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
