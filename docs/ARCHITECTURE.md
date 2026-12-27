# Application architecture

The [feature checklist](FEATURES.md) tracks implementation. The accounts API, sign-in UI and first database migration are available locally. The remaining sections describe the planned architecture.

## System overview

```mermaid
flowchart LR
  P[Simulator / provider worker] --> DB[(PostgreSQL: ordered events)]
  DB --> O[Outbox publisher]
  O --> R[(Redis: cache and pub/sub)]
  R --> W[WebSocket hubs]
  W --> C[React clients]
  C --> A[Fastify REST API]
  A --> DB
  A --> R
  A --> I[Cognito]
  A --> AI[Bedrock]
  DB --> J[Commentary worker]
  J --> AI
```

The simulator and provider adapters are separate producers of normalized data. PostgreSQL holds authoritative application history; Redis accelerates reads and fan-out, but cannot replace replay storage. Real-provider snapshots are not treated as complete delivery events unless the source supplies enough evidence.

## Proposed project structure

```text
apps/
  frontend/            React pages, components, accessibility and API client
  backend/             Fastify routes, auth, match and WebSocket services
  worker/              simulator, provider polling and commentary jobs
packages/
  domain/              cricket rules, event types, predictions and scoring
  contracts/           shared request/response and WebSocket schemas
  database/            Prisma schema and migrations
  providers/           simulator, RapidAPI, CricAPI and SportScore adapters
tests/                 contract, integration, browser and load tests
docs/                  product and architecture documentation
```

## Frontend and backend flow

The browser loads a match snapshot and connects to `/ws` with its last applied ball sequence and demo cycle. Ball events remain strictly sequenced; chat and commentary update events carry no ball sequence and are filtered by the subscriber's current cycle. The ball is published with deterministic commentary immediately. A bounded asynchronous Bedrock worker receives only that delivery's fields and its valid cue choices. The server rejects cues unavailable for that outcome, renders the line with names and numbers from the stored delivery, persists it, then publishes the update. Reconnect replay overlays persisted AI commentary onto stored balls. Ask uses Bedrock only to classify question intent and scope; SQL computes every name and statistic from PostgreSQL. Unsupported sub-scopes such as individual overs, historical events and future predictions are refused even if the interpreter drops that part of the question.

## Database structure

| Entity | Important fields / constraints |
| --- | --- |
| User | Internal ID, unique Cognito subject, email verification status, name, alias, role, account status and separate chat moderation permission. |
| Match and match cycle | Match ID, source and status; cycle ID distinguishes repeated `demo` matches. |
| Innings | Cycle ID, innings number, teams, status, score and legal-ball count. |
| Ball event | Match ID, cycle ID, monotonic sequence, innings, over, delivery details, extras, wickets, source identifiers and timestamp. Unique `(match_id, seq)`; source IDs unique when reliable. |
| Ball commentary | `(match_id, seq)`, cycle, one-line text, `ai` or deterministic `fallback` source, and creation time. Unique per delivery. |
| Prediction | User, cycle, innings, over, bucket, points and scoring status. Unique `(user_id, cycle_id, innings, over)`. |
| Chat message | Match and cycle, account, public display snapshot, text, moderation status and time. Purge all statuses 30 days after cycle completion. |
| Chat post limit | Per-account timestamps used for an atomic PostgreSQL sliding ten-second rate window. Old entries are removed during a post check. |
| Outbox / commentary job | Event ID, payload, processing status and retry metadata. |
| Admin audit | Actor, action, target and timestamp; avoid logging secrets or unnecessary personal data. |

Allocate a match's next sequence inside the same database transaction as ball, score update and outbox insertion. Enforce a single active simulator writer per match using a lease or database lock; restarts and demo cycles never reset `seq`. Update prediction lock and scoring transactionally and idempotently, including deliveries that are wides or no-balls. Corrections require explicit versioned correction events and replay/recalculation rules; exact product handling is still open.

## Data flow and replay

1. A single active simulator or provider worker validates an event. Reliable provider event identities are stored for deduplication; ambiguous cross-provider events require reconciliation, not guessed equivalence.
2. One transaction allocates `seq`, saves the event and score, updates prediction state and inserts an outbox entry. Commit happens before publication.
3. An outbox publisher sends the committed event to Redis; hubs fan it out to local clients. Publication and consumers are idempotent because retries may duplicate messages. A separate commentary worker writes asynchronous updates tied to the ball sequence.
4. On reconnect, the hub subscribes and buffers live events, reads a consistent durable high-water mark, replays all stored events after `since` through that mark in sequence, then drains buffered events above it, deduplicating by sequence before switching to live. Detect gaps and fetch missing events from PostgreSQL; Redis disconnections also trigger recovery. Bound replay buffers and reconnect slow clients rather than dropping events silently.
5. `demo` loops after each simulated match and persists a new cycle. Predictions are scoped to the cycle even though the public match ID stays `demo`.

Provider failover is based on health, freshness and source-specific match context, not simply ten seconds with no ball. Different providers may disagree or lag: compare state before switching, retain source provenance and surface uncertainty. The SportScore API may provide only snapshots; never reconstruct unseen deliveries from a score change.

## API contract

These routes are required by the assignment. Additional response fields and statuses below are design intentions where not specified by the contract.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Return `{ "status": "ok" }`. |
| `POST /api/auth/signup` | Accept `{email,password,name}`, return `{token,user}`. |
| `POST /api/auth/login` | Accept `{email,password}`, return `{token,user}`. |
| `GET /api/matches` | List available matches. |
| `GET /api/matches/:id/balls?since=<seq>` | Return `{balls:[...]}` after `seq`, ordered. |
| `WS /ws?matchId=<id>&since=<seq>` | Replay then live; balls contain `type: "ball"` and integer `seq`. Commentary updates use `type: "commentary"` and do not advance the ball cursor. |
| `POST /api/matches/:id/predictions` | Authenticated `{innings,over,bucket}`; bucket `0-5`, `6-10` or `11+`. |
| `GET /api/matches/:id/leaderboard` | Match leaderboard. |
| `GET /api/matches/:id/chat` | Read up to 50 approved messages from the active cycle. |
| `POST /api/matches/:id/chat` | Authenticated `{text}`; 5 valid submissions per ten seconds; Guardrail runs before persistence/publication; abuse returns HTTP 422; unavailable moderation returns retryable HTTP 503. |
| `GET /api/matches/:id/chat/moderation` | Moderator-only review of the active or requested cycle. |
| `DELETE /api/matches/:id/chat/:messageId` | Moderator-only removal; preserves the record until cycle retention expires. |
| `PATCH /api/moderation/users/:id/chat-mute` | Moderator-only temporary mute or unmute. Admins independently grant moderator permission. |
| `POST /api/matches/:id/ask` | Accept `{question,cycle?}`; compute supported top-scorer questions from stored deliveries; return `{answer,cycle,innings,source}`. Unsupported questions return 422; missing cycle data returns retryable 503. |
| `POST /api/matches/:id/simulate` | Admin only. |

Document and test over numbering, initial `since` and malformed input handling. Verify that both password endpoints return a usable bearer token and user profile without an intervening verification prompt.

## Authentication and authorization

The [development user pool](AUTH_SETUP.md) uses a confidential web client. Fastify keeps its secret server-side and handles the OAuth callback.

1. Throttle signup, login, verification and recovery by account and IP. Validate signup input and assign the fan role on the server. Ignore any client claim to elevated access.
2. For email/password signup, use a [pre sign-up trigger](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-sign-up.html) restricted to the intended app client and native self-signup. Confirm the account while leaving email ownership unverified. Fastify authenticates the new account, creates or retrieves its profile by Cognito subject and returns `{token,user}`. Verify the address separately through a code delivered by Cognito. Only verified addresses qualify for email recovery.
3. Google uses the authorization code flow with PKCE, state and nonce. Require explicit consent, recent authentication to the existing verified account and fresh proof of the Google identity before linking to the same Cognito profile. Matching email text alone grants no access. Resolve conflicting profiles separately.
4. Verify access token signature, issuer, expiry, token use and client ID. Read active status and permissions from PostgreSQL. Chat and predictions require an authenticated account. A chat moderator can review messages and restrict chat. Only admins can grant moderation access, ban an account or run the simulator. Audit sensitive changes.
5. Keep access tokens in browser memory and refresh tokens in HttpOnly cookies with SameSite protection and Secure on HTTPS. Validate the request origin on cookie-based endpoints. Revoke the refresh token and clear the cookie on logout. Existing access tokens can remain valid until expiry, so check bans and permissions on protected requests.

The [optional Google linking flow](AUTH_SETUP.md#7-link-google-to-a-verified-password-account) uses a fresh password sign-in to identify the destination Cognito username. Google Identity Services provides a separate ID token bound to a short-lived nonce and the current session. The API checks both verified addresses and calls Cognito using the Google subject as the source identifier. This preserves the destination Cognito subject and local profile. Previously created standalone profiles stay separate.

## Security and reliability risks

- Store provider and AI credentials in a server-side secret manager; never expose them to the browser. Restrict IAM permissions and protect admin accounts.
- Validate input, enforce message length, escape displayed user text, limit requests and use PostgreSQL advisory locks plus persisted timestamps for atomic chat rate limits. Amazon Bedrock Guardrails runs before message persistence and fan-out. Missing configuration, an unrecognized Guardrail response or provider failure returns HTTP 503 without publishing. Configure `BEDROCK_GUARDRAIL_ID` and `BEDROCK_GUARDRAIL_VERSION`; AWS credentials come from the standard SDK credential chain.
- Commentary sends the current delivery's structured fields and delivery-specific cue choices to Bedrock Converse, with a five-second timeout, one invocation per ball, at most two concurrent calls and a 32-token output cap. Keep the template fallback in the initial ball; model errors never delay ball publication. The server renders accepted cue IDs using only names and numbers from the stored ball, before storage or fan-out. A periodic log summarizes generation, fallback, failure and storage counts. `BEDROCK_COMMENTARY_MODEL_ID` is optional; the runtime uses the AWS credential chain and needs scoped `bedrock:InvokeModel` access. Ask uses that model only for bounded intent/scope interpretation; SQL remains the sole source of answer facts, with a deterministic fallback parser if the model is unavailable.
- Model real cricket carefully: legal deliveries, extras, wickets and correction events affect overs, run rate and prediction totals. Persist enough detail to compute and verify them.
- Pub/sub outages, slow clients, reconnect storms, database contention and duplicate event processing threaten delivery. Measure queue lag, connection counts, publication latency, replay gaps and errors; bound queues and test recovery.
- At 100,000 concurrent connections, outgoing bandwidth, hub connection capacity, Redis distribution, chat volume and recovery traffic can become bottlenecks. This is a design target, not measured capacity; load test and budget separately. The one-second fan-out target begins when our system receives/publishes a ball and does not guarantee provider-to-user latency.
- Confirm provider rights, attribution, coverage, rate limits and fallback behavior. Show stale-data status rather than claiming stale snapshots are live ball-by-ball events.

## Validation plan

Unit-test cricket and prediction rules; integration-test concurrent sequence allocation, locking, scoring and outbox retries; run contract tests for each required endpoint; test ordered replay with new balls arriving during replay and simulated Redis outages. Use Playwright for mobile, keyboard and screen-reader-oriented flows. Use k6 or an equivalent WebSocket test with 50 clients, measuring every delivery and reconnect recovery. Expand to higher concurrency only when infrastructure is sized and costs are agreed.
