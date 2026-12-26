import express from 'express';
import { AuthError } from './modules/auth/errors.js';

export function createApp({
  checkDatabase = async () => false,
  routes = [],
  middleware = [],
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ data: { status: 'ok' } });
  });
  app.get('/api/v1/ready', async (_req, res) => {
    let ready = false;
    try {
      ready = (await checkDatabase()) === true;
    } catch {
      // Readiness is deliberately public and never returns a driver error.
    }
    if (!ready) {
      return res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'The database is not ready. Please try again shortly.',
        },
      });
    }
    res.json({ data: { status: 'ready' } });
  });

  if (middleware.length) app.use('/api/v1', ...middleware);

  // Feature owners export an Express router; composition stays in index.js.
  for (const { path, router } of routes) {
    if (!/^\/[a-z][a-z0-9-]*$/.test(path)) {
      throw new Error('Module paths must be one lowercase URL segment.');
    }
    if (['/health', '/ready'].includes(path)) {
      throw new Error(
        'Module paths cannot replace health or readiness routes.',
      );
    }
    app.use(`/api/v1${path}`, router);
  }
  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested route was not found.',
      },
    });
  });
  app.use((error, _req, res, _next) => {
    if (error instanceof AuthError) {
      if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
      return res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Send a valid JSON body.' },
      });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body is too large.',
        },
      });
    }
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
  });
  return app;
}
