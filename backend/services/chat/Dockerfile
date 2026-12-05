FROM node:22-alpine

WORKDIR /app


COPY package*.json ./
RUN npm ci

COPY ./services/chat/package*.json ./services/chat/
RUN cd services/chat && npm ci

COPY services/chat ./services/chat
COPY shared ./shared

WORKDIR /app/services/chat

EXPOSE 8002

ENV NODE_ENV=production

# Run as the unprivileged user from the base image, and run node directly so
# it receives SIGTERM instead of npm.
USER node

CMD ["node", "index.js"]
