import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { createMongoCustomerStore } from './store.js';
import { createCustomerService } from './service.js';

export function createCustomerModule({
  store = createMongoCustomerStore(),
  clock,
  onSessionsRevoked,
} = {}) {
  const service = createCustomerService({ store, clock, onSessionsRevoked });
  const router = Router();
  router.use(requireAuth('admin', 'customer'));
  router.get('/', async (req, res) =>
    res.json(await service.list(req.user, req.query)),
  );
  router.post('/', requireAuth('admin'), async (req, res) =>
    res.status(201).json({ data: await service.create(req.user, req.body) }),
  );
  router.get('/:id', async (req, res) =>
    res.json({ data: await service.get(req.user, req.params.id, req.query) }),
  );
  router.patch('/:id', async (req, res) =>
    res.json({ data: await service.update(req.user, req.params.id, req.body) }),
  );
  router.delete('/:id', async (req, res) => {
    await service.archive(req.user, req.params.id, req.body);
    res.status(204).end();
  });
  return { service, store, router };
}
