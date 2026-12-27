import { Router } from 'express';

export const health = Router();

// Liveness only. Database and Redis checks run separately.
health.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store').status(200).json({ status: 'ok' });
});
