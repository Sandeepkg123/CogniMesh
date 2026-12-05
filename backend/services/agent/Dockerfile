FROM node:22-alpine

WORKDIR /app


COPY package*.json ./
RUN npm ci

COPY ./services/agent/package*.json ./services/agent/
RUN cd services/agent && npm ci --include=optional \
    && node -e "require('@napi-rs/canvas')"

COPY services/agent ./services/agent
COPY shared ./shared

WORKDIR /app/services/agent

EXPOSE 8003

ENV NODE_ENV=production

# Run as the unprivileged user from the base image, and run node directly so
# it receives SIGTERM instead of npm.
USER node

CMD ["node", "index.js"]
