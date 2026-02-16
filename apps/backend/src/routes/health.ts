import { Router, type Router as RouterType } from 'express';

const router: RouterType = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'video-review-api',
  });
});

export default router;
