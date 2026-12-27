# Single-host release

The repository includes a Node API, a static frontend served by Caddy, and PostgreSQL. Compose keeps database and API ports internal. Caddy handles HTTPS and WebSocket upgrades. This recipe requires an existing Linux host with Docker Compose and a DNS hostname pointed at it.

1. Allow inbound TCP 80 and 443 to the host. Restrict administrative access to your own identity or network.
2. Copy the repository and create a private server-side `.env` using `.env.example`. Set `PUBLIC_HOST` to the hostname, `WEB_ORIGIN=https://<hostname>`, and `COGNITO_REDIRECT_URI=https://<hostname>/api/auth/callback`. Register that exact callback and sign-out URL in Cognito.
3. Set a generated `POSTGRES_PASSWORD` and the corresponding `DATABASE_URL=postgresql://krikbuzz:<URL-encoded-password>@db:5432/krikbuzz`. Supply application-specific Cognito settings and a workload role with the required Cognito and Bedrock permissions. Use the production secret store or a server file readable only by the operator.
4. Set `AI_DAILY_CALL_LIMIT` to a budgeted integer. It counts attempted Bedrock calls across API processes in PostgreSQL, by UTC day. A zero limit keeps commentary and Ask on their fallbacks and makes chat moderation unavailable. Request quotas measure calls, not currency. Set billing alerts separately.
5. Run `docker compose up --build -d`. The API applies migrations before serving. Verify `/api/health`, both match pages, the exact production sign-in flow, chat moderation and `KRIKBUZZ_TEST_ORIGIN=https://<hostname> node scripts/check-live.mjs`.
6. For multiple API instances, supply the same database and `REDIS_URL` on all instances. Redis signals committed balls and distributes chat/commentary events. Each hub reads balls in sequence from PostgreSQL and polls for missed signals. Use a private Redis endpoint and TLS across hosts.

## Backup and recovery

Before schema or hosting changes, take a private backup with `docker compose exec -T db pg_dump -U krikbuzz -d krikbuzz -Fc > krikbuzz.dump` in a Linux shell. Keep an encrypted copy outside the host and test recovery in a separate database with `pg_restore --exit-on-error`. Stop writes before switching the API to a restored database. Named volumes persist across normal restarts. For an application rollback, use the previous image with a compatible database schema.

Public DNS, AWS hosting, live OAuth callbacks, device push and load-generator verification on the public link are deployment checks. The repository contains no hosted URL.
