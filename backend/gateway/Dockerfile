FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY gateway/package*.json ./gateway/
RUN cd gateway && npm ci

COPY gateway ./gateway
COPY shared ./shared

WORKDIR /app/gateway

EXPOSE 8000

ENV NODE_ENV=production

# Run as the unprivileged user from the base image, and run node directly so
# it receives SIGTERM instead of npm.
USER node

CMD ["node", "index.js"]
