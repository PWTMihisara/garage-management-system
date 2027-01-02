import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { createJobService } from './service.js';
import { createMongoJobStore } from './store.js';

export function createJobModule({ store = createMongoJobStore() } = {}) {
  const service = createJobService({ store });
  const router = Router();
  router.use(requireAuth('admin', 'customer', 'mechanic'));
  router.get('/', async (req, res) =>
    res.json(await service.list(req.user, req.query)),
  );
  router.post('/', async (req, res) =>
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
