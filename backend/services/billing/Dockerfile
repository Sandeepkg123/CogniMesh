FROM node:22-alpine

WORKDIR /app


COPY package*.json ./
RUN npm ci

COPY ./services/billing/package*.json ./services/billing/
RUN cd services/billing && npm ci

COPY services/billing ./services/billing
COPY shared ./shared

WORKDIR /app/services/billing

EXPOSE 8004

ENV NODE_ENV=production

# Run as the unprivileged user from the base image, and run node directly so
# it receives SIGTERM instead of npm.
USER node

CMD ["node", "index.js"]
