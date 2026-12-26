# One image, one process: the Node server also serves the built web app.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/ndr.sqlite
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY fixtures ./fixtures
# The stand-in for the hours in which the sandbox is down (server/src/tms/standIn.ts).
COPY tools/fake-tms.ts ./tools/fake-tms.ts
COPY --from=build /app/web/dist ./web/dist
# /data must be a persistent disk from the host: it holds the SQLite file (conversations, timeline, outbox).
# There is no VOLUME line on purpose: Railway mounts its own volume there and rejects the instruction.
RUN mkdir -p /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "server/src/index.ts"]
