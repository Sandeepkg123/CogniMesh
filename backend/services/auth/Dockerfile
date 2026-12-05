FROM node:22-alpine

WORKDIR /app


COPY package*.json ./
RUN npm ci

COPY ./services/auth/package*.json ./services/auth/
RUN cd services/auth && npm ci

COPY services/auth ./services/auth
COPY shared ./shared

WORKDIR /app/services/auth

EXPOSE 8001

ENV NODE_ENV=production

# Run as the unprivileged user from the base image, and run node directly so
# it receives SIGTERM instead of npm.
USER node

CMD ["node", "index.js"]
