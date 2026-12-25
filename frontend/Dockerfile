# Production image for the website: build the React app, then serve it with Caddy.
# Build context: the frontend folder.

# The build output is the same for every CPU type, so this stage always runs natively.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
