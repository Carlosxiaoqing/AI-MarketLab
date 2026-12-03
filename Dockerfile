FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts server.ts ./
COPY src ./src
COPY backend ./backend
COPY scripts/build.mjs ./scripts/build.mjs
RUN npm run lint && npm run build
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist-server ./dist-server
FROM runtime AS web
COPY --from=build /app/dist ./dist
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", "dist-server/server.js"]
FROM docker:28-cli AS docker-client
FROM runtime AS worker
COPY --from=docker-client /usr/local/bin/docker /usr/local/bin/docker
ENV DOCKER_CONFIG=/tmp/docker-config
EXPOSE 7000
CMD ["node", "dist-server/worker.js"]
