# Noolagam sync server — a single, small container.
# No npm install, no build step: Node's built-in TypeScript support and
# built-in sqlite module mean the server runs directly from source.
FROM node:22-alpine

WORKDIR /srv/noolagam

# Only the server source and the one shared domain module it reuses for
# merge/conflict logic (so client and server never disagree on the rules).
COPY server/package.json ./server/package.json
COPY server/src ./server/src
COPY app/src/domain/sync.ts ./app/src/domain/sync.ts
COPY app/src/db/types.ts ./app/src/db/types.ts

ENV NOOLAGAM_DATA_PATH=/srv/noolagam/data/noolagam-sync.sqlite
ENV PORT=8787

EXPOSE 8787
VOLUME ["/srv/noolagam/data"]

WORKDIR /srv/noolagam/server
CMD ["node", "src/index.ts"]
