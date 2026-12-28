# Krikbuzz Live — feature checklist

Checked items have local test coverage. Open items include features waiting for external validation. The remaining sections describe planned work.

## Pilot update · 28 December 2026

The same AWS address serves the full-screen intro, match break times in IST and navigation to Matches after a successful profile save. Screen readers retain the connection status. A visible warning appears when scores are delayed or the connection drops.

The build, 59 unit/API tests, two PostgreSQL tests, the isolated live contract and 22 browser tests passed. On the public demo, all 50 clients received three consecutive balls with a maximum delay upper bound of 61 ms. Reconnecting replayed the two missed balls before the next live delivery. The mobile check verified the new bundle, the scheduled Test restart, the shot replay control and a successful top-scorer question.

## Pilot verification · 27 December 2026

The [match list](https://krikbuzz.13-203-32-87.sslip.io/matches) offers three paced simulations. [The accelerated demo](https://krikbuzz.13-203-32-87.sslip.io/matches/demo) remains available separately. A mobile browser connected to all four routes. The sign-in link reflects the session. Five stickers share one renderer across selection, preview and received messages.

The build, 59 unit/API tests, two PostgreSQL tests and 20 browser tests passed. The AWS test delivered three balls each to 50 WSS clients with a 76 ms maximum delay upper bound, then replayed two missed deliveries before live play. Unauthenticated writes to simulation, predictions and chat returned 401. The default top-scorer question returned 200 and the last-over variant returned 422.

The live Guardrail accepted a clean test message and blocked an abusive one through the backend moderation adapter. The host recorded four AI commentary rows during its startup check. Full signed-in production chat and delivery of a push to a physical device still need separate verification. The Google sign-in redirect used the registered HTTPS callback. This check stopped before Google account consent.

## 1. Accounts and access

Verified with the development Cognito pool on 25 December 2026. A fan confirmed their email, signed in with a password and retained their session and selected alias across page refreshes. They also reset their password by email and signed in with the new password. Google sign-in with a different address returned the fan to Krikbuzz. PostgreSQL stored separate profiles for the two verified identities.

Signing out in one tab and refreshing both tabs returned both to the login screen. Automated tests check that the API clears the cookie and sends Cognito a revocation request using a simulated provider. [Rejection of a revoked token by live Cognito](AUTH_SETUP.md#6-test-with-your-own-account) remains unverified.

After the [pre-signup handler](AUTH_SETUP.md#5-enable-immediate-signup-for-the-competition-contract) was connected to the development pool, a fresh registration opened the fan profile immediately. The profile retained its unverified email status pending separate proof of ownership.

- [x] 1.1 Sign up with email, password and name and receive a usable fan token and user profile immediately.
- [x] 1.2 Log in with email and password and receive the required token and user response.
- [x] 1.3 Sign in with Google.
- [x] 1.4 Enforce fan and admin permissions on the server.
- [x] 1.5 Let fans choose a profile display name or a persistent anonymous alias while retaining their account identity for moderation.
- [x] 1.6 Handle account status, banned users, login errors and secure sessions.
- [x] 1.7 Verify email ownership after signup and support password reset with a verified address.
- [x] 1.8 Refresh sessions securely and revoke the refresh token on logout.
- [ ] 1.9 Link Google to an existing account only with explicit consent and proof of both identities.
  - The opt-in implementation passed simulated API and browser tests. [Google origin settings, a scoped API role and a live linking check](AUTH_SETUP.md#7-link-google-to-a-verified-password-account) remain pending.
- [x] 1.10 Rate-limit signup, login, verification and recovery attempts within a single API process.
- [x] 1.11 Let admins grant and revoke chat moderation rights independently of admin access.

## 2. Match discovery and scorecard

- [x] 2.1 Browse `/matches`, filter by format and open a match. The cards update from each fixture’s WebSocket. `five-over` schedules balls 20–40 seconds apart. `demo` remains the competition speed feed.
- [x] 2.2 Show match status, teams and innings.
- [x] 2.3 Show runs, wickets, legal overs and current run rate.
- [x] 2.4 Show current batters, bowler and recent deliveries.
- [x] 2.5 Show target and required run rate when available.
- [x] 2.6 Handle wides, no-balls, other extras and wickets correctly.
- [x] 2.7 Provide a ball-by-ball feed with delivery details and commentary.

## 3. Always-live demo simulator

- [x] 3.1 Run the match with ID `demo` on the server and generate at least one delivery every three seconds.
- [x] 3.2 Simulate cricket outcomes, innings, wickets and overs using legal-delivery rules.
- [x] 3.3 Complete and restart demo cycles indefinitely, keeping each cycle distinguishable.
- [x] 3.4 Store every delivery and keep the match sequence increasing across cycles and restarts.
- [x] 3.5 Prevent concurrent simulator workers from creating duplicate deliveries.

## 4. Realtime and recovery

The separate `ind-nz-test` fixture uses published 2026 squads, two batting opportunities per side, a declaration, a fourth-innings chase, six legal deliveries per completed over and 90 scheduled overs per full day. It includes wides, no-balls, session breaks and overnight intervals. Its fictional toss/innings order is fixed; weather, injuries, reviews and over-rate adjustments are outside this scenario. Snapshot, delivery history and WebSocket replay use the same persisted clock and deterministic fixture. The Test shows the playing XIs inline. Its elapsed balls are committed to the common delivery store so all four innings support chat, predictions, replay, recaps, alerts and grounded questions.

- [x] 4.1 Broadcast each stored ball as a native WebSocket `ball` message with its sequence number.
- [x] 4.2 Deliver each new ball to all connected fans; test the required 50-client, under-one-second target.
- [x] 4.3 Reconnect using the last seen sequence and replay all missed balls in order before live updates.
- [x] 4.4 Detect duplicate or missing events and display connection and recovery states.
- [ ] 4.5 Share events across multiple WebSocket servers using Redis while retaining durable replay in PostgreSQL.

## 5. Predictions and leaderboard

- [x] 5.1 Let fans predict the next over using `0-5`, `6-10` or `11+`.
- [x] 5.2 Allow one prediction per fan per over and demo cycle.
- [x] 5.3 Lock predictions when the first delivery of the over is accepted, including a wide or no-ball.
- [x] 5.4 Score a completed over: 10 points for the correct bucket, 3 for an adjacent bucket, otherwise 0.
- [x] 5.5 Show and update the match leaderboard in realtime; predictions are points-only with no prizes or money.

## 6. Fan chat and moderation

- [x] 6.1 Provide realtime chat for each match, with authenticated posting and the chosen public identity.
- [x] 6.2 Limit each account to five valid submission attempts per ten seconds, atomically in PostgreSQL, and return `429` with `Retry-After`.
- [x] 6.3 Apply an Amazon Bedrock Guardrail before publication; store blocked submissions for moderator review and reject them with HTTP 422. Provider errors fail closed with retryable HTTP 503.
- [x] 6.4 Store messages in PostgreSQL and load the latest 50 approved messages for the active demo cycle.
- [x] 6.5 Purge approved, blocked and removed messages 30 days after the final innings ends. Each demo cycle is independent.
- [x] 6.6 Let chat moderators review messages, remove approved messages and set or clear temporary chat mutes. Admins grant and revoke moderator access.
- [x] 6.7 Keep blocked and removed bodies with their chat record until the same 30-day post-match purge. Moderation review is available through moderator-only APIs. Failed provider calls do not create or publish a message.

The automated API and browser tests use simulated moderation (a deterministic test adapter); they do not prove that the configured live Bedrock Guardrail blocks real abuse. A real-provider test remains pending until a Guardrail ID/version and AWS credentials with `bedrock:ApplyGuardrail` permission are configured. Every syntactically valid posting attempt, including a blocked message or provider error, consumes one rate-limit slot.

## 7. AI match features

- [x] 7.1 Select an allowed commentary cue asynchronously from the individual delivery's facts when a Bedrock model is configured.
- [x] 7.2 Publish the ball before any model request; include deterministic commentary immediately and replace it only with a server-rendered line from a delivery-valid cue.
- [x] 7.3 Let fans ask questions; Bedrock interprets the full question and scope, with a grounded parser fallback when the provider is unavailable.
- [x] 7.4 Compute top scorers from PostgreSQL, honor demo cycle and optional innings scope, preserve ties, and refuse historical, future, other-match and unsupported questions.
- [x] 7.5 Apply a five-second model timeout, one request per delivery, at most two concurrent requests, a 32-token response ceiling, fallback, and periodic usage/error logs.
- [x] 7.6 Reject cues that do not match the delivery; render all names and numbers from the stored ball so free-form fabricated claims are never stored or broadcast.

Provider-mocked verification: tests use fake interpreters/commentary providers, synthetic stored deliveries, and simulated provider failures. They cover ties, innings filters, unavailable data, last-over refusal even when an interpreter drops that scope, immediate ball publication and fabricated commentary fallback. **Real Bedrock verification: not run** because the local API has no commentary model configured. The proxy integration check uses real PostgreSQL; verify cue selection and question interpretation after configuring `BEDROCK_COMMENTARY_MODEL_ID` and AWS credentials with `bedrock:InvokeModel`.

## 8. Admin dashboard

- [x] 8.1 Protect the dashboard and simulation API using server-side admin authorization.
- [x] 8.2 Provide demo simulator controls and match-state visibility.
- [x] 8.3 Let authorized staff review moderation activity, remove chat messages and manage user restrictions.
- [x] 8.4 Record sensitive administrative actions for audit.
- [x] 8.5 Allow staff to choose a fixture for review and advance either five-over simulation. The scripted Test follows its shared clock. Provider controls are deferred with Feature 11.

The `/admin` dashboard shows the live demo cycle, innings, score, overs, and latest delivery. Its match snapshot and `POST /api/matches/:id/simulate` are admin-only; manual and automatic delivery share the PostgreSQL advisory lock and sequence transaction. A request that collides with an automatic delivery reports that no manual delivery was added. Chat moderators can use the dashboard's moderation review, removal, and timed mute/unmute controls; administrators can use those controls even without a separate moderator grant. Successful simulations, removals, and mute changes are recorded in `AdminAudit`. Anonymous users and fans cannot access staff data or actions.

## 9. User experience and accessibility

- [x] 9.1 Build a responsive, mobile-first interface with the score and feed prominent.
- [x] 9.2 Provide loading, empty, error, stale-data and reconnect states.
- [x] 9.3 Support keyboard navigation, accessible labels, focus handling and screen-reader basics.
- [ ] 9.4 Clearly distinguish simulated matches and provider snapshots from verified ball-by-ball data.

Verified with Playwright at a 320px viewport using mocked API/WebSocket responses: the page has no horizontal overflow; the score, current over, connection status and latest delivery are visible; taking the browser offline keeps the last score visible and announces “Connection interrupted. Reconnecting” through a polite status region. After reconnect, the client requests from the last received sequence and renders replayed deliveries without gaps or duplicates (verified feed order: 13, 12, 11, 10). Keyboard checks exercised the skip link and focus target, next-over prediction, Ask, chat submission, and admin simulation/removal/mute controls with Enter. The complete browser suite passed (11/11); unit/API tests passed (48/48), and the build passed. These are browser-level simulated network/provider checks, not a live-provider verification. The demo is labeled simulated; provider-snapshot differentiation remains pending because no real-match provider is implemented.

## 10. API, security and operational foundations

Run `npm run test:demo` with local PostgreSQL to exercise the simulator over HTTP and WebSocket. The suite creates and removes its own schema, uses test identity and moderation adapters, checks the opening-wide prediction lock, and replays more than 256 stored deliveries. It also measures delivery to 50 simultaneous local clients. For the deployed fan-out check, set `KRIKBUZZ_TEST_ORIGIN` to the public HTTPS origin and run `node scripts/check-live.mjs`.

The simulator is the competition score source. External cricket subscriptions are optional. WebSocket history is read in pages of 256 deliveries; a subscriber that accumulates 512 pending events during replay is asked to reconnect. Ask allows 30 questions per client IP per ten minutes per API process and at most four concurrent model interpretations; additional concurrent questions use the grounded parser. Compose enables one trusted Caddy hop for the private API. Direct deployments ignore forwarded addresses by default.

- [x] 10.1 Exercise the required HTTP and WebSocket contracts locally, using isolated PostgreSQL data and test identity/moderation providers.
- [x] 10.2 Persist users, balls, predictions and chat in PostgreSQL with constraints and indexes.
- [ ] 10.3 Secure tokens, secrets, provider keys, admin access and user-generated content.
- [ ] 10.4 Monitor errors, WebSocket delivery, replay gaps, provider health and AWS/AI spending.
- [x] 10.5 Test cricket rules, contract responses, authorization, replay races, prediction locking and moderation.
- [x] 10.6 Document the single-host deployment, configuration and recovery procedure in [DEPLOYMENT.md](DEPLOYMENT.md). Public checks are recorded above.

## 11. Optional real-match providers (deferred)

The competition build uses the always-live simulator. Provider credentials and subscriptions are optional.

<!-- Deferred provider roadmap

- [ ] 11.1 Add a server-side primary adapter for the RapidAPI Cricbuzz feed.
- [ ] 11.2 Add CricketData.org/CricAPI as the first fallback.
- [ ] 11.3 Add SportScore as the second fallback, including its required attribution wherever its data appears.
- [ ] 11.4 Normalize, cache and distribute provider data; reconcile duplicates and source changes without inventing missing balls.
- [ ] 11.5 Show source freshness and degraded service when the provider returns delayed or snapshot-only data.

-->

## 12. Matchday extras

- On launch or reload, a centred bowler hits the stumps and three fans cheer. Scores load behind the 3.3-second intro. Tap anywhere or press a key to skip. Reduced motion shows a still for 700 ms. Following a match link skips the intro. Installed apps also replay it after at least 15 seconds in the background.
- **Refresh** on Matches reloads the app. The service worker requests fresh match HTML online and keeps the last saved score for offline use. **Replay ball** repeats only the latest shot.
- The loader uses original SVG artwork and the Web Animations API. The bowler releases at 44% of a 1.9-second loop, the ball bounces at 65% and hits the stumps at 77%. Reduced motion keeps a static scene and hides replay. Five illustrated reactions (6, 4, W, Nb and Wd) use the moderated chat for each match.

- [x] 12.1 Persist the final innings score and three highlights from stored deliveries. Bedrock ranks approved facts when configured. Invalid or unavailable selections use scorecard highlights.
- [x] 12.2 Offer opt-in Web Push wicket alerts to signed-in fans on supported browsers. Set all three VAPID variables in the API environment. Live push delivery to a physical device is pending; automated tests use a simulated push service.
- [x] 12.3 Install the scorecard PWA and reopen the last saved score offline, including its delivery time. The cache contains public score data only.
- [x] 12.4 Dictate an editable Ask question in browsers with speech recognition. The fan reviews and submits the transcript. Browser tests simulate recognition.
- [ ] 12.5 Size public infrastructure for 100,000 concurrent fans. The runner accepts 1–1,000 clients per generator via `KRIKBUZZ_TEST_CLIENTS`. A local 500-client run delivered three ordered balls each with a maximum delay of 51 ms. Production sizing requires distributed generators, deployed TLS, and measurements of connection memory, network egress, event loop delay and replay database load.
- [x] 12.6 All match pages show swings with a different trajectory for fours and sixes, flying bails on wickets and static marks for initial snapshots. Reduced-motion preferences retain the outcome label and disable motion.

- [x] 12.7 Show the batter's off and leg sides, stroke direction and landing point on the field. Replay the same saved shot on demand. Reduced motion keeps a static trajectory.

Feature 10 isolation check: `npm run test:live` verifies its random schema, seed snapshot, opening wide/no-ball locks, duplicate rejection, fan denial on simulation and ordered reconnect. A 50-client local run measured a maximum delay of 32 ms. The socket delay browser tests also cover an open but silent connection, recovery on a fresh ball, and stalled chat history.
