ARG BASE=node
ARG BASE_VERSION=26.15.1-bookworm
FROM ${BASE}:${BASE_VERSION} AS build

LABEL org.opencontainers.image.source="https://github.com/constructive-io/constructive"
ARG BASE
ARG BASE_VERSION
ENV BASE_VERSION=${BASE_VERSION}

WORKDIR /app

# System deps for building native modules and tools used by the monorepo
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
      ca-certificates curl git python3 make g++; \
    update-ca-certificates || true; \
    npm install -g pnpm@11.29.1; \
    rm -rf /var/lib/apt/lists/*

# Fetch all dependencies into the pnpm store (cached unless lockfile changes).
# This layer avoids re-downloading packages when only source code changes.
# Include pnpm-workspace.yaml so pnpm fetch applies workspace policy settings.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

# Copy full repo and install from local store + build
COPY . .
RUN set -eux; \
    test ! -e .git; \
    CI=true pnpm install --frozen-lockfile --offline; \
    pnpm run build

################################################################################
FROM ${BASE}:${BASE_VERSION} AS constructive

LABEL org.opencontainers.image.source="https://github.com/constructive-io/constructive"
WORKDIR /app

# Runtime deps (psql optional but handy for debugging)
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates postgresql-client; \
    update-ca-certificates || true; \
    npm install -g pnpm@11.29.1; \
    rm -rf /var/lib/apt/lists/*

# Copy built repo from builder
COPY --from=build /app /app

# Lightweight shims to expose CLI on PATH. `exec` makes node the container's
# PID 1: a bash PID 1 ignores SIGTERM, so the server never saw the signal.
RUN set -eux; \
    install -d /usr/local/bin; \
    printf '#!/usr/bin/env bash\nexec node /app/packages/cli/dist/index.js "$@"\n' > /usr/local/bin/cnc; \
    printf '#!/usr/bin/env bash\nexec node /app/packages/cli/dist/index.js "$@"\n' > /usr/local/bin/constructive; \
    printf '#!/usr/bin/env bash\nexec node /app/pgpm/pgpm/dist/index.js "$@"\n' > /usr/local/bin/pgpm; \
    chmod +x /usr/local/bin/cnc /usr/local/bin/constructive /usr/local/bin/pgpm

# The commit the image is built from, answered by the server's GET /version.
# Declared last so that a new commit rebuilds no other layer; without the
# argument it is empty and the route answers null.
ARG SERVER_COMMIT=
ENV SERVER_COMMIT=${SERVER_COMMIT}

ENTRYPOINT ["/usr/local/bin/constructive"]
CMD ["--help"]
