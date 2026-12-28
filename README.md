# Krikbuzz Live

**Lost signal on the train? When the connection returns, the scorecard replays the balls you missed before it shows the next live delivery.**

Krikbuzz Live is a mobile cricket match centre for fans following a game without video. Watch the score move, replay a drive through cover, predict the next over and follow the conversation. Every fixture is simulated. You can try the scorecard, replay and Ask without signing in.

[**Open the live demo**](https://krikbuzz.13-203-32-87.sslip.io/matches/demo) · [Browse matches](https://krikbuzz.13-203-32-87.sslip.io/matches) · [Sign in](https://krikbuzz.13-203-32-87.sslip.io/) · [API health](https://krikbuzz.13-203-32-87.sslip.io/api/health)

| Live score | Shot replay | Fan chat |
| :---: | :---: | :---: |
| ![Mumbai Harbour at 45 without loss after 4.4 overs](docs/screens/score.png) | ![A four through cover on the off side](docs/screens/field.png) | ![The moderated chat composer with five cricket stickers](docs/screens/chat.png) |

**50 live clients**  ·  **150/150 ball events in order**  ·  **61 ms delay upper bound**  ·  [Reproduce the test](#verification)

## A two-minute walkthrough

1. **Start with [Mumbai v Chennai, accelerated](https://krikbuzz.13-203-32-87.sslip.io/matches/demo).** This is the competition fixture, ID `demo`. Expect a delivery about every two seconds. Each side has five overs. The next game starts automatically and the sequence keeps increasing.
2. **Watch a boundary and tap Replay ball.** Compare the stroke in the commentary with the line on the field. Both use the same delivery record. A wide or no-ball adds a run without advancing the legal ball count.
3. **Disconnect for a few balls.** In browser DevTools, switch Network to Offline for six seconds, then back online. The last score remains visible. The feed fills the gap in order. Reload while offline after a score has been saved to try the offline scorecard.
4. **Ask two questions.** Try “Who is the top scorer?” and then “Who is the top scorer in the last over?” The first uses recorded batter runs and includes ties. The second returns `422` because the app cannot answer that scope.
5. **[Sign in](https://krikbuzz.13-203-32-87.sslip.io/) and save a display name or alias.** Saving opens Matches. Return to the [accelerated game](https://krikbuzz.13-203-32-87.sslip.io/matches/demo), predict the next over and send a sticker. Open a second browser to see the approved message and leaderboard update.

### Which match should I open?

| Fixture | What to expect |
| --- | --- |
| [Accelerated demo](https://krikbuzz.13-203-32-87.sslip.io/matches/demo) | Always running. Use this direct link for the speed and reconnect tests. |
| [India v New Zealand](https://krikbuzz.13-203-32-87.sslip.io/matches/ind-nz-test) | Scripted Test with an India win, Siraj and Jadeja in the XI, 90 legal overs per full day and scheduled intervals. |
| [Bengaluru v Hyderabad](https://krikbuzz.13-203-32-87.sslip.io/matches/five-over) · [Mumbai v Chennai](https://krikbuzz.13-203-32-87.sslip.io/matches/coast-cup) | Paced five-over games with time for bowlers to change ends, new batters to arrive and sides to switch innings. |

The match list shows the three paced fixtures. During a break, the card and scorecard show the scheduled next delivery in Indian Standard Time. Opening or reloading the site plays a centred, skippable cricket intro while scores load. Fans who prefer reduced motion get a brief still image and a static shot map.

**Already installed on your phone?** Open Matches while online and tap **Refresh** to load the latest version. If you installed an earlier version without that button, close the app completely and reopen it online. The offline score stays saved across updates.

### More to try

- **Innings recap** shows three highlights from recorded deliveries. The accelerated demo uses the scorecard fallback to preserve the AI allowance.
- **Voice Ask** lets you dictate and review a question on browsers supporting speech recognition.
- **Wicket alerts** are opt-in on supported browsers with Web Push configured. Delivery to a physical device remains unverified.
- **[Staff dashboard](https://krikbuzz.13-203-32-87.sslip.io/admin)** provides permission-checked match and moderation controls. Public signup creates a fan account.

## Verification

**AWS Mumbai pilot · 28 December 2026**

Each of 50 clients received three consecutive balls. A reconnect from the first sequence returned both missed balls before the next live one. The slowest measured upper bound was 61 ms. This is one measurement from one location on a single server.

| Check | What it exercises |
| --- | --- |
| `npm test` · 59 passed | Scoring, free hits, chase completion, role enforcement, AI validation and rate limits |
| `npm run test:db` · 2 passed | PostgreSQL persistence, concurrent predictions, profile and moderation state |
| `npm run test:web` · 22 passed | Mobile layouts down to 320 px, keyboard controls, offline recovery, profile redirects, sticker rendering and scheduled breaks |
| `npm run test:live` · passed | Isolated PostgreSQL schema, HTTP contracts, 50 sockets, replay across multiple pages and locking on opening extras |
| `npm run build` · passed | TypeScript checks and the Vite production bundle |

Run the public WebSocket check from a local clone with Node.js 24 and the dependencies installed. No AWS credentials or local database are required for this command.

```sh
KRIKBUZZ_TEST_ORIGIN=https://krikbuzz.13-203-32-87.sslip.io node scripts/check-live.mjs
```

In PowerShell, set `$env:KRIKBUZZ_TEST_ORIGIN = 'https://krikbuzz.13-203-32-87.sslip.io'` and run `node scripts/check-live.mjs`.

The [runner](scripts/check-live.mjs) samples the server clock six times, opens 50 secured WebSockets and checks each sequence and delivery time. It reconnects from an earlier cursor and compares the replay with HTTP history. The timing bound covers the interval from the server's delivery timestamp to receipt by the client script. It excludes browser painting.

## How a delivery reaches the fan

```mermaid
flowchart LR
    S[Simulator] -->|per-match lock| P[(PostgreSQL)]
    P -->|committed ball| H[WebSocket hub]
    H -->|score and events| F[React match centre]
    F -->|HTTP and replay cursor| A[Fastify API]
    A -->|history and statistics| P
    A -->|identity| C[Cognito]
    A -->|moderation and Ask| B[Bedrock]
    P -. delivery data .-> W[Commentary worker]
    W -. cue selection .-> B
    W -. validated update .-> H
```

### How does a returning fan catch up?

The client opens with a snapshot, remembers the last applied `seq` and reconnects with `since=seq`. The [hub](apps/backend/matches/hub.ts) subscribes the socket before reading PostgreSQL. It queues new events while fetching older deliveries in pages of 256, ignores duplicate sequences and then drains the queue. A client that detects a gap reconnects from the last contiguous delivery.

For example, a fan leaves at 41. Balls 42 and 43 are committed while the fan is away. If 44 arrives during replay, the fan receives **42 → 43 → 44**. Chat and commentary updates never advance the delivery cursor. Slow sockets are disconnected when the buffer grows too large and can resume from their last sequence.

### How do we keep predictions fair?

The [prediction handler](apps/backend/predictions/routes.ts) and the simulator share a per-match database lock. The first delivery locks the over, including an opening wide or no-ball. A unique database key covers match, game cycle, innings, over and user. Two simultaneous submissions can earn only one entry.

The buckets are **0–5**, **6–10** and **11+** runs. An exact pick earns 10 points, a neighbouring bucket earns 3 and a miss earns 0. If the over totals 8, a pick of 6–10 earns 10 and either other pick earns 3. The leaderboard is per fixture. Points have no monetary value.

### How do we prevent invented statistics?

| Feature | Where the facts come from | When the provider is unavailable |
| --- | --- | --- |
| [Commentary](apps/backend/matches/commentary.ts) | Every delivery immediately has a description from its stored action. On sampled balls Bedrock chooses a delivery-specific cue asynchronously. The server validates the cue and supplies the names and numbers. | The original line remains. The score never waits for the model. |
| [Ask the match](apps/backend/matches/ask.ts) | Direct top-scorer questions go straight to SQL. Bedrock can classify paraphrases. The server checks scope, sums batter runs without extras and renders the answer. | Supported phrasing uses the local parser. Unsupported scope returns `422` and missing data returns `503`. |
| [Fan chat](apps/backend/chat/routes.ts) | A fan may make five attempts per ten seconds. Bedrock Guardrails checks the message before publication. Staff can review blocked messages, remove posts and mute accounts. | A moderation outage returns `503` with a retry interval. No unchecked message is published. |

The pilot shares **500 Bedrock requests per UTC day** across all matches. Background calls stop at 200 total requests, Ask calls at 350 and moderation at 500. The cap means only a sample of deliveries receives a model-selected line. A live Guardrail check accepted a clean message and blocked an abusive one. Automated provider tests use controlled responses.

### What changes at 100,000 simultaneous fans?

The deployed pilot runs on one EC2 instance. **100,000 concurrent fans have not been tested.** At 1 KB per update, sending one delivery to 100,000 fans means approximately 100 MB of outbound traffic before protocol overhead. Socket memory, serialization, network throughput and slow receivers are the first things to measure. A reconnect surge also puts pressure on history reads. Chat traffic depends on how many fans post.

The [optional Redis relay](apps/backend/matches/relay.ts) signals new commits to multiple hubs. Each hub reads ordered deliveries from shared PostgreSQL, which also supports recovery after a missed signal. The pilot uses one hub. Before increasing capacity, run multiple hubs behind a WebSocket-capable load balancer, separate database resources, share rate limits and measure reconnect storms with distributed clients. Track p99 delivery delay, missed sequences, replay backlog, memory and outbound traffic. See the [deployment guide](docs/DEPLOYMENT.md).

## API contract

Use the same origin for HTTP and WebSocket requests. Protected HTTP calls require `Authorization: Bearer <token>`. The public match ID for evaluation is `demo`.

| Method and path | Request or result |
| --- | --- |
| `GET /api/health` | `{"status":"ok"}` |
| `POST /api/auth/signup` | `{email,password,name}` → `{token,user}` |
| `POST /api/auth/login` | `{email,password}` → `{token,user}` |
| `GET /api/matches` | `{matches}` with latest and recent deliveries |
| `GET /api/matches/:id/balls?since=41` | `{balls}` with every stored delivery after 41, in order |
| `WS /ws?matchId=demo&since=41` | Ordered replay followed by live events. Each ball has `type: "ball"` and an increasing integer `seq`. |
| `POST /api/matches/:id/predictions` | Fan · `{innings,over,bucket}` · `201` accepted, `409` locked or duplicate |
| `GET /api/matches/:id/leaderboard` | `{leaderboard}` with fan names or aliases and points |
| `POST /api/matches/:id/chat` | Fan · `{text}` · `422` blocked, `429` rate limited |
| `POST /api/matches/:id/ask` | `{question}` → `{answer}` with stored-data provenance for supported queries |
| `POST /api/matches/:id/simulate` | Admin only. A fan gets `403`. The scheduled Test follows its own clock. |

## Run locally

Use Node.js 24, npm, PostgreSQL 18 and an Amazon Cognito app client. The pilot uses React, Vite, Fastify, native WebSockets via `ws`, Prisma and Amazon Bedrock. Caddy terminates HTTPS on AWS.

1. Install the pinned dependencies with `npm ci`.
2. Copy [`.env.example`](.env.example) to `.env`. Set `DATABASE_URL` for a dedicated local database and complete the [Cognito setup](docs/AUTH_SETUP.md). Keep credentials outside Git. The Windows helper `node scripts/local-postgres.mjs start` can manage a separate local cluster on port 5433.
3. Run `npm run db:generate` and `npm run db:migrate` from the repository root. Use the [Prisma migrations](packages/database/migrations) for the schema.
4. Start `npm run api` and `npm run web` in separate terminals. Open [localhost:5173/matches](http://localhost:5173/matches). Vite forwards API and socket traffic to port 3000.
5. For chat, configure both Guardrail variables and grant the workload permission to apply that Guardrail. Set `BEDROCK_COMMENTARY_MODEL_ID` for model-assisted commentary and Ask. Use an AWS profile or role. Set `AI_DAILY_CALL_LIMIT` explicitly when enabling paid calls.

The browser suite uses Google Chrome. The database integration suite expects the project-local Windows cluster at `127.0.0.1:5433/krikbuzz`. The live contract harness requires a local PostgreSQL role with permission to create a temporary schema.

## Explore the implementation

[Frontend](apps/frontend) · [Backend](apps/backend) · [Cricket rules](packages/cricket) · [Database](packages/database) · [Tests](tests)

[Architecture](docs/ARCHITECTURE.md) · [Feature checklist](docs/FEATURES.md) · [Deployment and recovery](docs/DEPLOYMENT.md) · [Authentication](docs/AUTH_SETUP.md) · [Database design](docs/DATABASE.md) · [Product brief](docs/PRD.md)
