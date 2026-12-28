# Single-host release

The repository includes a Node API, a static frontend served by Caddy, and PostgreSQL. Compose keeps database and API ports internal. Caddy handles HTTPS and WebSocket upgrades. This recipe requires an existing Linux host with Docker Compose and a DNS hostname pointed at it.

1. Allow inbound TCP 80 and 443 to the host. Restrict administrative access to your own identity or network.
2. Copy the repository and create a private server-side `.env` using `.env.example`. Set `PUBLIC_HOST` to the hostname, `WEB_ORIGIN=https://<hostname>`, and `COGNITO_REDIRECT_URI=https://<hostname>/api/auth/callback`. Register that exact callback and sign-out URL in Cognito.
3. Set a generated `POSTGRES_PASSWORD` and the corresponding `DATABASE_URL=postgresql://krikbuzz:<URL-encoded-password>@db:5432/krikbuzz`. Supply application-specific Cognito settings and a workload role with the required Cognito and Bedrock permissions. Use the production secret store or a server file readable only by the operator.
4. Set `AI_DAILY_CALL_LIMIT` to a budgeted integer. It counts attempted Bedrock calls across API processes in PostgreSQL, by UTC day. A zero limit keeps commentary and Ask on their fallbacks and makes chat moderation unavailable. Request quotas measure calls, not currency. Set billing alerts separately. With a 500-call cap, background jobs may reserve calls while total usage is below 200. Ask can reserve up to a shared total of 350. Chat can use the remaining allowance up to 500. This reserves capacity for moderation even under heavy background load. Each match samples AI commentary at most once per 40 minutes when capped. The accelerated fixture uses scorecard recaps. Other balls always get a description from the stored simulation. Chat returns 503 when moderation is unavailable.
5. Run `docker compose up --build -d`. The API applies migrations before serving. Verify `/api/health`, all match pages, the exact production sign-in flow, chat moderation and `KRIKBUZZ_TEST_ORIGIN=https://<hostname> node scripts/check-live.mjs`.
6. For multiple API instances, supply the same database and `REDIS_URL` on all instances. Redis signals committed balls and distributes chat/commentary events. Each hub reads balls in sequence from PostgreSQL and polls for missed signals. Use a private Redis endpoint and TLS across hosts.

## Backup and recovery

Before schema or hosting changes, take a private backup with `docker compose exec -T db pg_dump -U krikbuzz -d krikbuzz -Fc > krikbuzz.dump` in a Linux shell. Keep an encrypted copy outside the host and test recovery in a separate database with `pg_restore --exit-on-error`. Stop writes before switching the API to a restored database. Named volumes persist across normal restarts. For an application rollback, use the previous image with a compatible database schema.

## Network boundary

Publish only ports 80 and 443. The API has no host port mapping. Compose sets `BEHIND_CADDY=true` to identify fans by the nearest forwarded address from Caddy. Leave that flag unset for direct access. Keep PostgreSQL and the Docker socket private. Use a managed role for Bedrock. Keep workload keys, temporary deployment files and database backups outside version control.

## Mumbai pilot

The pilot uses one EC2 host, an encrypted disk, an Elastic IP and Docker Compose under `/opt/krikbuzz`. The source comes from a Git archive. The browser bundle comes from a matching local `npm run build`. Both archives are private and checked against their SHA-256 digests on the host. The host runs Prisma generation and copies the prebuilt frontend into Caddy. This saves compiler work on the small instance. A Git push alone does not redeploy the host.

For future releases, keep the existing server environment and volumes. Verify the source revision and built bundle, back up the database, then replace the application images. Check `docker compose ps`, the API and Caddy logs, HTTPS, and the live replay test. Avoid `docker compose down -v`, which would discard persisted data. The boot script uses an installation marker to skip rebuilding a successful release on restart.

The first pilot update applies `app.ts` and `matches/ask.ts` from revision `8c674f7` as read-only mounts in the server's `compose.override.yaml`. When upgrading with a full image, retire those two mounts and update the startup configuration so they cannot shadow the new release. Keep the encrypted disk attached. The original swap setup can report a cloud-init warning on restart when swap is already active. Verify health and containers separately.

The 28 December frontend release adds a read-only mount from `/opt/krikbuzz-web/<bundle-digest>` to `/srv/web` in the web service. The previous Compose override is saved as `.prior-<bundle-digest>` beside the Compose file. Preserve the API mounts on frontend-only updates. When shipping a complete image, retire the web mount too or it will hide the new frontend. Check the asset name served by `/matches` as well as API health.

The host is a single point of failure. Before expanding the audience, measure socket memory and outbound bandwidth under representative load. A 1 KB update to 100,000 sockets is about 100 MB per delivery before protocol overhead. A reconnect burst adds database replay traffic. Split the WebSocket hubs across instances, configure the Redis relay and shared PostgreSQL, and benchmark reconnection under failure before promising that capacity.
