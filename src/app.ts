import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { ZodError } from 'zod';
import { api } from './routes.js';
import { openapi } from './openapi.js';
import { auth } from './auth.js';
import { bulkhead, isDraining, metrics, requestContext, requireAdmin } from './platform/http.js';
import { config } from './platform/config.js';
import { AppError, errorCode } from './platform/errors.js';
import { BoundedCache } from './platform/cache.js';
import { shopifyWebhooks } from './modules/shopify/webhooks.js';
import { shopifyRoutes } from './modules/shopify/routes.js';

export const app = express();
const readinessCache = new BoundedCache(1);

app.disable('x-powered-by');
app.use(requestContext);
app.use('/api', bulkhead(config.MAX_INFLIGHT_REQUESTS));
app.use('/webhooks/shopify', shopifyWebhooks);
app.use(express.json({ limit: '64kb' }));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api/auth', auth);
app.use('/api/admin/shopify', shopifyRoutes);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});
app.get('/ready', async (_req, res) => {
  if (isDraining()) { res.status(503).json({ status: 'draining' }); return; }
  const ready = await readinessCache.get('database', 1000, async () => {
    try { const { getDb } = await import('./db.js'); await getDb().$queryRaw`SELECT 1 AS ready`; return true; }
    catch { return false; }
  });
  res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready' });
});
app.get('/metrics', requireAdmin, (_req, res) => { res.set('Cache-Control', 'no-store').json(metrics()); });

app.get('/openapi.json', (_req, res) => { res.json(openapi); });
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
app.use('/api', api);
app.use((_req, res) => { res.status(404).json({ error: 'Route not found', code: 'NOT_FOUND', requestId: res.locals.requestId }); });
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  void _next;
  if (error instanceof ZodError) { res.status(400).json({ error: 'Invalid request', issues: error.issues }); return; }
  if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
    res.status(400).json({ error: 'Invalid JSON' }); return;
  }
  if (res.headersSent) { _next(error); return; }
  if (error instanceof AppError) { res.status(error.status).json({ error: error.message, code: error.code, requestId: res.locals.requestId }); return; }
  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') { res.status(413).json({ error: 'Request body too large' }); return; }
  const code = errorCode(error);
  if (code === 'P2002') { res.status(409).json({ error: 'Record already exists', code: 'CONFLICT' }); return; }
  if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028', 'P2034', 'ECONNCLOSED', 'ETIMEOUT'].includes(code)) {
    res.set('Retry-After', '2').status(503).json({ error: 'Database temporarily unavailable; retry with backoff', code: 'DEPENDENCY_UNAVAILABLE', requestId: res.locals.requestId }); return;
  }
  // Do not log SQL arguments, bearer tokens, phone numbers or provider bodies.
  console.error(JSON.stringify({ event: 'request_failed', requestId: res.locals.requestId, code }));
  res.status(500).json({ error: 'Internal server error', requestId: res.locals.requestId });
});
