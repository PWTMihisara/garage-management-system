import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { createAuthService } from './service.js';
import { createMongoAuthStore } from './store.js';

export function createAuthModule({
  config,
  store = createMongoAuthStore(),
  clock,
  passwords,
}) {
  const auth = createAuthService({ config, store, clock, passwords });
  const router = Router();
  router.get('/csrf', async (req, res) =>
    res.json({ data: await auth.csrf(req, res) }),
  );
  router.post('/register', async (req, res) =>
    res.status(201).json({ data: await auth.register(req, res) }),
  );
  router.post('/login', async (req, res) =>
    res.json({ data: await auth.login(req, res) }),
  );
  router.get('/me', requireAuth(), (req, res) => res.json({ data: req.user }));
  router.post('/logout', requireAuth(), async (req, res) => {
    await auth.logout(req, res);
    res.status(204).end();
  });
  router.get('/mechanics', requireAuth('admin'), async (_req, res) =>
    res.json({ data: await auth.mechanics() }),
  );
  return {
    auth,
    store,
    router,
    middleware: [auth.sessionMiddleware, auth.protectMutation],
  };
}
