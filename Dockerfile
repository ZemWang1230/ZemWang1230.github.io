FROM node:22-alpine AS development
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /srv/blog
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
RUN mkdir -p .next && chown node:node . .next
USER node
EXPOSE 4173
CMD ["npm", "run", "dev:container"]

FROM development AS preview
RUN npm run check && npm run build && npm run check:export
CMD ["./node_modules/.bin/serve", "out", "-l", "tcp://0.0.0.0:4173"]
