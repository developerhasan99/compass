# Railway builds this automatically (same setup as Ribbon).
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts=false

COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev && npm cache clean --force

EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
