FROM node:22-bookworm-slim
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node server/src ./src
USER node
ENV NODE_ENV=development HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
