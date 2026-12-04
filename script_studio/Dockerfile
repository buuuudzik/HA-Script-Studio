FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./web
COPY event-triggers.mjs builtin-libraries.mjs backup-format.mjs light-value.mjs ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app
COPY config.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY *.mjs DOCS.md DOCS.en.md ./
COPY web/index.html web/style.css ./web/
COPY --from=build /app/dist/app.js ./web/app.js
CMD ["node", "--experimental-vm-modules", "server.mjs"]
