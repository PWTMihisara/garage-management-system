import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createAuthModule } from './modules/auth/index.js';
import { createAppointmentModule } from './modules/appointments/index.js';
import { createVehicleModule } from './modules/vehicles/index.js';
import { createCustomerModule } from './modules/customers/index.js';
import {
  checkDatabase,
  connectDatabase,
  disconnectDatabase,
} from './config/database.js';

async function start() {
  const config = loadConfig();
  await connectDatabase(config);
  const authentication = createAuthModule({ config });
  await authentication.store.initialize();
  const customers = createCustomerModule({
    onSessionsRevoked: (ids) => {
      for (const id of ids)
        authentication.auth.events.emit('sessionRevoked', id);
    },
  });
  await customers.store.initialize();
  const vehicles = createVehicleModule();
  await vehicles.store.initialize();
  const appointments = createAppointmentModule();
  await appointments.store.initialize();
  const app = createApp({
    checkDatabase,
    middleware: authentication.middleware,
    routes: [
      { path: '/auth', router: authentication.router },
      { path: '/customers', router: customers.router },
      { path: '/vehicles', router: vehicles.router },
      { path: '/appointments', router: appointments.router },
    ],
  });
  // #9 can subscribe to authentication.auth.events and revalidate every socket
  // message via resolveSession; no WebSocket transport is installed yet.
  // The same HTTP server will host Socket.IO under issue #9.
  const server = createServer(app);
  server.on('error', () => {
    console.error(
      'HTTP server failed. Check HOST, PORT and port availability.',
    );
    void disconnectDatabase().finally(() => process.exit(1));
  });
  server.listen(config.port, config.host, () => {
    console.log(`Garage API listening on http://${config.host}:${config.port}`);
  });

  let stopping = false;
  function shutdown() {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    server.close(() => {
      void disconnectDatabase()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
    server.closeIdleConnections();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  // Configuration and connection errors here are sanitized at their source.
  console.error(error.message);
  process.exitCode = 1;
});
