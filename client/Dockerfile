FROM node:22-bookworm-slim
WORKDIR /app
# Vite writes its config/dependency caches as the runtime user.
RUN chown node:node /app
USER node
COPY --chown=node:node client/package.json client/package-lock.json ./
RUN npm ci --ignore-scripts
COPY --chown=node:node client/index.html client/vite.config.js ./
COPY --chown=node:node client/src ./src
# Fail the build if this user cannot load config or write Vite's cache directory.
RUN node --input-type=module -e "import { access } from 'node:fs/promises'; import { constants } from 'node:fs'; import { loadConfigFromFile } from 'vite'; await access('/app', constants.W_OK); await access('/app/node_modules', constants.W_OK); await loadConfigFromFile({ command: 'serve', mode: 'development' });"
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
