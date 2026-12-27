FROM node:24-bookworm-slim AS build
WORKDIR /srv/krikbuzz
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json .npmrc ./
RUN npm ci
COPY . .
RUN DATABASE_URL=postgresql://build@localhost/build npm run db:generate && npm run build

FROM build AS api
ENV NODE_ENV=production HOST=0.0.0.0
USER node
CMD ["npm","run","api"]

FROM caddy:2-alpine AS web
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /srv/krikbuzz/apps/frontend/dist /srv/web
