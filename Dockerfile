FROM node:22-alpine
WORKDIR /app
COPY . .
ENV NODE_ENV=production DB_PATH=/data/docsy.db PORT=3000
EXPOSE 3000
CMD ["node", "--no-warnings", "server.js"]
