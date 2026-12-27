# Product requirements: Krikbuzz Live

**Status:** agreed direction; implementation and unresolved decisions remain open.

## Problem and audience

Fans who cannot watch cricket need an accessible, low-data way to follow a match, understand what happened while disconnected and participate with other fans. The primary audience is live cricket followers on mobile. Administrators need controls to operate the demo and manage the community.

## Product scope

- Live scorecard: runs, wickets, legal overs, run rate, batters, bowler and recent deliveries; target and required rate when available.
- Persisted, sequenced ball-by-ball feed; replay after a network interruption.
- An always-live, server-driven match with ID `demo`: generate at least one delivery every three seconds, continue through innings and restart indefinitely. Clearly label simulated data.
- Email/password signup and login, Google sign-in, and server-enforced fan and admin roles. No phone or OTP login is required.
- Return a fan token and user profile immediately after successful signup. Verify email ownership separately before email recovery or account linking. Fans can explicitly link Google after proving control of both identities.
- Support password recovery, session refresh and logout. Limit signup, login, verification and recovery attempts. Only admins grant or revoke chat moderation permissions. These permissions never grant simulator access.
- Predictions for the next over: buckets `0-5`, `6-10`, `11+`; one per fan per innings and over; lock when its first delivery is accepted, including a wide or no-ball. Award 10 points for the correct bucket, 3 for an adjacent bucket and 0 otherwise. No prizes or money.
- Match chat with a limit of five messages per ten seconds per account and AI-assisted moderation; abusive messages are rejected with HTTP 422. Users may display a profile name or a persistent pseudonymous alias. The account remains identifiable to authorized moderators.
- Retain chat during a match and for 30 days after it ends, then delete it automatically. Each completed demo cycle is treated as a match for this policy. Authorized human moderators can review and remove messages and restrict repeat offenders; admins manage access. Moderation-record retention remains to be decided.
- AI commentary grounded in each ball, generated asynchronously; delivery must not wait for AI. Ask the Match answers from stored facts and refuses unsupported questions or numbers.
- Admin dashboard for demo controls and moderation, protected on the server. Additional match and provider management are planned but their exact controls remain to be specified.
- Mobile-first, score-first UI with loading, empty, error and reconnect states; keyboard and screen-reader basics.

## User stories

1. As a fan, I can see the current score and follow each ball without watching video.
2. As a fan who loses connection, I can recover missed balls in order.
3. As a fan, I can predict the next over, earn points and see the leaderboard.
4. As a fan, I can chat under my chosen display name or alias and ask questions about available match facts.
5. As an admin, I can operate the simulation and moderate chat.

## Real-match sources

Proposed priority: RapidAPI Cricbuzz feed, CricketData.org/CricAPI, then SportScore. Verify licensing, coverage, rate limits and the availability of individual delivery events before enabling each provider publicly. SportScore's terms require visible, crawlable attribution wherever its data is rendered; its documented API cache is 60 seconds. Snapshot-only data must be labelled as such; missing balls must never be fabricated. The simulator operates independently.

## Required acceptance criteria

- Health, authentication, matches, balls, predictions, leaderboard, chat, ask, admin simulate and native WebSocket paths conform to the original assignment contract; see [API contract](ARCHITECTURE.md#api-contract).
- For a 50-client test, each connected client receives every demo ball within one second of server publication. Reconnecting clients receive all persisted balls after their last sequence in order before live delivery.
- Score calculations distinguish legal deliveries from extras. Predictions cannot be duplicated or entered after an over begins, and score once when the over completes.
- Chat enforces the stated rate limit and rejects abusive content. AI-generated text never delays a ball; questions lacking stored evidence are refused.
- Only admins can use the simulation endpoint. Test authentication, authorization, replay, scoring, moderation and accessible core flows.

## Scope and open decisions

The MVP includes the mandatory assignment features, Google login and a dedicated admin dashboard. External feeds are optional integrations and require verification. Push notifications, offline PWA and voice are future bonus options. Scoring for incomplete overs, ties, demo resets, source corrections, moderation appeals and identity-switch timing remain product decisions; do not silently invent them. The simulator must keep `seq` increasing across demo cycles and distinguish cycles so predictions and scores never collide.
