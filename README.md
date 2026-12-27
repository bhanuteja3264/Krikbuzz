# Krikbuzz Live

Krikbuzz Live is a mobile-friendly cricket match centre. Follow a ball-by-ball score, replay shots on a field map, chat with other fans, and predict the next over.

> **Deployed application:** [Open Krikbuzz Live](https://krikbuzz.13-203-32-87.sslip.io/matches)

## Try a match

- [Browse all matches](https://krikbuzz.13-203-32-87.sslip.io/matches) and filter by Test or five-over format.
- [Open the India v New Zealand Test](https://krikbuzz.13-203-32-87.sslip.io/matches/ind-nz-test). It uses a scripted five-day schedule, with up to 90 overs per full day and deliveries paced 20–40 seconds apart. The simulated result is an India win; Mohammed Siraj and Ravindra Jadeja are in India's XI.
- [Open the accelerated demo](https://krikbuzz.13-203-32-87.sslip.io/matches/demo) to see match events arrive more quickly.

## What you can do

- Follow runs, wickets, overs, batters, bowlers and ball-by-ball commentary.
- Replay a delivery and see its path and landing area on the field map.
- Join moderated fan chat and attach six, four, wicket, no-ball or wide stickers.
- Predict the next over and earn leaderboard points. Predictions have no prizes or monetary value.
- Ask questions about recorded match events. Answers use match data, and unsupported questions are declined.
- Open the last saved scorecard offline on supported browsers.

To send chat messages or predictions, sign in from the match page.

## Important

Krikbuzz Live is a demonstration. **Every match and score is simulated; this application is not an official live-score service and is not connected to a live cricket data provider.** The India v New Zealand Test is scripted to demonstrate Test-match pacing and rules.

## For contributors

The web app is built with React and TypeScript. The API uses Fastify, and PostgreSQL stores match and fan data. The [deployment guide](docs/DEPLOYMENT.md) covers hosting and configuration.

From the repository root, install dependencies and run the checks:

```sh
npm ci
npm test
npm run test:web
npm run build
```

Local development also requires PostgreSQL and the configured authentication providers. See [local database setup](docs/DATABASE.md), [sign-in setup](docs/AUTH_SETUP.md), and the [architecture overview](docs/ARCHITECTURE.md).

## More information

- [Feature checklist and verification notes](docs/FEATURES.md)
- [Product requirements](docs/PRD.md)
- [Technology choices](docs/TECH_STACK.md)
- [Database design](docs/DATABASE.md)
