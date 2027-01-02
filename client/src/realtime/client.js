import { io } from 'socket.io-client';

export async function createRealtimeClient({ request, ioFactory = io }) {
  const response = await request('/auth/csrf');
  return ioFactory('/', {
    path: '/api/socket.io',
    transports: ['websocket'],
    withCredentials: true,
    auth: { csrfToken: response.data.csrfToken },
  });
}

export function applyJobStatusEvent(job, event) {
  if (!job || event.jobId !== job.id || event.version <= job.version)
    return { kind: 'ignore', job };
  if (event.version !== job.version + 1) return { kind: 'refresh', job };
  return {
    kind: 'updated',
    job: {
      ...job,
      status: event.status,
      version: event.version,
      updatedAt: event.updatedAt,
    },
  };
}

export function bindJobRealtime(
  socket,
  { getVisibleJobs, onReconnect, onStatus, onRevoked },
) {
  const connected = () => {
    onReconnect();
    for (const job of getVisibleJobs())
      socket.emit('job:subscribe', { jobId: job.id });
  };
  socket.on('connect', connected);
  socket.on('job.status.updated', onStatus);
  socket.on('job:access.revoked', onRevoked);
  return () => {
    socket.off('connect', connected);
    socket.off('job.status.updated', onStatus);
    socket.off('job:access.revoked', onRevoked);
  };
}
