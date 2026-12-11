FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS workspace
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.7.0
WORKDIR /app
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/access/package.json packages/access/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/localization/package.json packages/localization/package.json
FROM workspace AS build
RUN --mount=type=cache,target=/pnpm/store,sharing=locked pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY turbo.json tsconfig.base.json ./
COPY apps/ apps/
COPY packages/ packages/
ENV NEXT_TELEMETRY_DISABLED=1
# Generation/build does not connect to this placeholder database.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm build
# Keep the compiled maintenance commands used by the deployment runbooks.
RUN rm -rf apps/web/.next/cache && find apps/api/dist/scripts -type f \
    ! -name 'bootstrap-platform-admin.*' ! -name 'change-platform-admin-password.*' \
    ! -name 'check-*-integrity.*' ! -name 'check-operations.*' ! -name 'check-localization.*' \
    ! -name 'encrypt-passenger-identities.*' ! -name 'backfill-booking-timing.*' \
    ! -name 'monthly-finance-cutover.*' ! -name 'reconcile-ledger-totals.*' -delete

FROM workspace AS production-dependencies
RUN --mount=type=cache,target=/pnpm/store,sharing=locked pnpm install --prod --frozen-lockfile --store-dir=/pnpm/store

FROM ubuntu:26.04@sha256:d66b366dac61b575bee2aef07e9c26e8070096fbe84a3d4d3eb0da069b5d76db AS runtime
COPY --from=workspace /usr/local/bin/node /usr/local/bin/node
# Install headless Chromium libraries without Xvfb or the headed browser tooling.
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        ca-certificates openssl libstdc++6 \
        fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji \
        libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 \
        libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 \
        libnspr4 libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 \
        libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 libxshmfence1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupmod --new-name node ubuntu \
    && usermod --login node --home /home/node --move-home --shell /usr/sbin/nologin ubuntu
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN --mount=type=bind,from=production-dependencies,source=/app,target=/app \
    node apps/api/node_modules/playwright/cli.js install --only-shell chromium \
    && chmod -R a+rX /ms-playwright
COPY --from=production-dependencies /app/ /app/
COPY --from=build --chown=node:node /app/apps/api/dist/ apps/api/dist/
COPY --from=build /app/apps/api/assets/ apps/api/assets/
COPY --from=build --chown=node:node /app/apps/web/.next/ apps/web/.next/
COPY --from=build /app/apps/web/public/ apps/web/public/
COPY --from=build /app/apps/web/next.config.ts /app/apps/web/tsconfig.json apps/web/
COPY --from=build /app/tsconfig.base.json ./
COPY --from=build /app/packages/access/dist/ packages/access/dist/
COPY --from=build /app/packages/database/dist/ packages/database/dist/
COPY --from=build /app/packages/database/prisma/ packages/database/prisma/
COPY --from=build /app/packages/database/prisma7.config.ts packages/database/
COPY --from=build /app/packages/localization/dist/ packages/localization/dist/
COPY LICENSE ./
# Docker runs Node directly, so the base image's process supervisor is unused.
RUN rm -f /usr/bin/pebble \
    && mkdir -p /app-data/product-images /app-data/private-documents /app-data/legacy-product-images apps/web/public/uploads/products \
    && chmod 700 /app-data/private-documents && chown -R node:node /app-data
USER node
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e 'fetch("http://127.0.0.1:4000/ready",{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "apps/api/dist/server.js"]
