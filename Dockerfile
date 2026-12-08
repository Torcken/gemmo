# Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
# SPDX-License-Identifier: Apache-2.0
# Pin the multi-platform index; Dependabot proposes reviewed digest updates.
FROM docker.io/library/node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS builder

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /build

COPY package*.json .npmrc ./
COPY packages/cli/package.json ./packages/cli/
COPY packages/core/package.json ./packages/core/
COPY packages/devtools/package.json ./packages/devtools/
COPY packages/test-utils/package.json ./packages/test-utils/
# Optional native packages provide prebuilt PTYs. Never run dependency installers.
RUN HUSKY=0 npm ci --ignore-scripts --no-audit --no-fund

COPY packages/ ./packages/
COPY scripts/ ./scripts/
COPY docs/ ./docs/
COPY third_party/ ./third_party/
COPY schemas/ ./schemas/
COPY tsconfig*.json esbuild.config.js LICENSE NOTICE README.md ./
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=$GIT_COMMIT

# Root prepack builds the same standalone bundle distributed through npm.
# Private workspace tarballs contain file:../core links and cannot be installed alone.
RUN mkdir /out && npm pack --pack-destination /out \
  && mv /out/gemmo-*.tgz /out/gemmo.tgz

FROM docker.io/library/node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS runtime

# Coding essentials plus the filtered Ollama Unix-socket relay. Compilers, GitHub
# CLI and extra network diagnostics belong in explicitly customized images.
RUN apt-get update && apt-get install -y --no-install-recommends \
  bash ca-certificates curl git jq less procps python3 ripgrep rsync socat unzip \
  && rm -rf /var/lib/apt/lists/*

ARG SANDBOX_NAME=gemmo-sandbox
ARG CLI_VERSION_ARG
ENV SANDBOX=$SANDBOX_NAME
ENV CLI_VERSION=$CLI_VERSION_ARG
ENV NPM_CONFIG_PREFIX=/usr/local/share/npm-global
ENV PATH=$PATH:/usr/local/share/npm-global/bin
RUN mkdir -p /usr/local/share/npm-global /home/node/.gemmo /workspace \
  && chown -R node:node /usr/local/share/npm-global /home/node/.gemmo /workspace

USER node
COPY --from=builder --chown=node:node /out/gemmo.tgz /tmp/gemmo.tgz
# No keyring daemon is provided inside the sandbox. Optional keytar may fall back
# to Gemmo's file storage; PTYs use their prebuilt package without node-gyp.
RUN npm install --global --ignore-scripts --no-audit --no-fund /tmp/gemmo.tgz \
  && gemmo --version \
  && npm cache clean --force \
  && rm /tmp/gemmo.tgz

WORKDIR /workspace
ENTRYPOINT ["/usr/local/share/npm-global/bin/gemmo"]
