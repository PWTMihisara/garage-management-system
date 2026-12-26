import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { createMongoVehicleStore } from './store.js';
import { createVehicleService } from './service.js';
export function createVehicleModule({
  store = createMongoVehicleStore(),
  clock,
} = {}) {
  const service = createVehicleService({ store, clock });
  const router = Router();
  router.use(requireAuth('admin', 'customer', 'mechanic'));
  router.get('/', requireAuth('admin', 'customer'), async (req, res) =>
    res.json(await service.list(req.user, req.query)),
  );
  router.post('/', requireAuth('admin', 'customer'), async (req, res) =>
    res.status(201).json({ data: await service.create(req.user, req.body) }),
  );
  router.get('/:id/jobs', async (req, res) =>
    res.json(await service.history(req.user, req.params.id, req.query)),
  );
  router.get('/:id', async (req, res) =>
    res.json({ data: await service.get(req.user, req.params.id, req.query) }),
  );
  router.patch('/:id', requireAuth('admin', 'customer'), async (req, res) =>
    res.json({ data: await service.update(req.user, req.params.id, req.body) }),
  );
  router.delete('/:id', requireAuth('admin', 'customer'), async (req, res) => {
    await service.archive(req.user, req.params.id, req.body);
    res.status(204).end();
  });
  return { service, store, router };
}
