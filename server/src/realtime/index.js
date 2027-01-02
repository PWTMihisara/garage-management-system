import { Server } from 'socket.io';
import { equalToken, readCookie } from '../modules/auth/tokens.js';

const jobRoom = (id) => `job:${id}`;
const customerRoom = (id) => `customer:${id}`;
const mechanicRoom = (id) => `mechanic:${id}`;

function denied(message = 'Realtime access denied.') {
  const error = new Error(message);
  error.data = { code: 'UNAUTHORIZED' };
  return error;
}

export function attachRealtime(server, { authentication, jobs, config }) {
  const io = new Server(server, {
    path: '/api/socket.io',
    serveClient: false,
    cors: { origin: config.appOrigins, credentials: true },
  });
  const subscriptions = new Map();

  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (!origin || !config.appOrigins.includes(origin)) return next(denied());
      const raw = readCookie(
        socket.handshake.headers.cookie,
        authentication.cookieName,
      );
      const resolved = await authentication.resolveSession(raw, {
        touch: false,
      });
      if (
        !resolved?.user ||
        !equalToken(
          resolved.session.csrfToken,
          socket.handshake.auth?.csrfToken,
        )
      )
        return next(denied());
      socket.data.identity = resolved.user;
      socket.data.sessionId = resolved.session._id;
      socket.data.rawSession = raw;
      next();
    } catch {
      next(denied());
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.identity;
    if (user.role === 'customer') socket.join(customerRoom(user.customerId));
    if (user.role === 'admin') socket.join('staff:admins');
    if (user.role === 'mechanic') socket.join(mechanicRoom(user.id));
    subscriptions.set(socket.id, new Set());

    socket.use(async (_packet, next) => {
      try {
        const resolved = await authentication.resolveSession(
          socket.data.rawSession,
          { touch: true },
        );
        if (!resolved?.user || resolved.session._id !== socket.data.sessionId)
          return next(denied());
        socket.data.identity = resolved.user;
        next();
      } catch {
        next(denied());
      }
    });

    socket.on('job:subscribe', async (payload, acknowledge = () => {}) => {
      const requestedId =
        typeof payload?.jobId === 'string' ? payload.jobId : '';
      try {
        if (!/^[a-f\d]{24}$/i.test(requestedId)) throw denied();
        const jobId = requestedId.toLowerCase();
        await jobs.service.get(socket.data.identity, jobId, {});
        await socket.join(jobRoom(jobId));
        subscriptions.get(socket.id)?.add(jobId);
        acknowledge({ ok: true, jobId });
      } catch {
        acknowledge({ ok: false, code: 'NOT_AUTHORIZED' });
      }
    });

    socket.on('disconnect', () => subscriptions.delete(socket.id));
  });

  const onRevoked = (id) => {
    for (const socket of io.of('/').sockets.values())
      if (socket.data.sessionId === id) socket.disconnect(true);
  };
  authentication.events.on('sessionRevoked', onRevoked);

  const expiryTimer = setInterval(async () => {
    await Promise.all(
      [...io.of('/').sockets.values()].map(async (socket) => {
        try {
          const resolved = await authentication.resolveSession(
            socket.data.rawSession,
            { touch: false },
          );
          if (!resolved?.user) socket.disconnect(true);
          else socket.data.identity = resolved.user;
        } catch {
          socket.disconnect(true);
        }
      }),
    );
  }, 15000);
  expiryTimer.unref();

  const onAssignmentChanged = ({ jobId }) => {
    void (async () => {
      for (const [socketId, jobIds] of subscriptions) {
        if (!jobIds.has(jobId)) continue;
        const socket = io.of('/').sockets.get(socketId);
        if (!socket) continue;
        try {
          await jobs.service.get(socket.data.identity, jobId, {});
        } catch {
          jobIds.delete(jobId);
          await socket.leave(jobRoom(jobId));
          socket.emit('job:access.revoked', { jobId });
        }
      }
    })().catch(() => {});
  };
  const onStatusUpdated = (event) => {
    void jobs.store
      .realtimeAudience(event.jobId)
      .then((audience) => {
        if (!audience) return;
        io.to('staff:admins')
          .to(customerRoom(audience.customerId))
          .to(mechanicRoom(audience.mechanicId))
          .emit('job.status.updated', event);
      })
      .catch(() => {});
  };
  jobs.service.events.on('assignmentChanged', onAssignmentChanged);
  jobs.service.events.on('statusUpdated', onStatusUpdated);

  return {
    io,
    async close() {
      clearInterval(expiryTimer);
      authentication.events.off('sessionRevoked', onRevoked);
      jobs.service.events.off('assignmentChanged', onAssignmentChanged);
      jobs.service.events.off('statusUpdated', onStatusUpdated);
      await new Promise((resolve) => io.close(resolve));
    },
  };
}
