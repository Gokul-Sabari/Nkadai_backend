import { randomUUID, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { RequestHandler } from 'express';
import { config } from './config.js';
import { AppError } from './errors.js';

let draining = false;
let active = 0;
const counts = { requests: 0, rejected: 0, serverErrors: 0, durationMs: 0 };
export function setDraining() { draining = true; }
export function isDraining() { return draining; }

export const requestContext: RequestHandler = (req, res, next) => {
  res.locals.requestId = randomUUID();
  res.set({ 'X-Request-Id': res.locals.requestId, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  const started = performance.now();
  counts.requests++;
  // Query strings are left out because they can carry personal data.
  const path = req.originalUrl.split('?', 1)[0];
  res.once('finish', () => {
    const durationMs = performance.now() - started;
    counts.durationMs += durationMs;
    if (res.statusCode >= 500) counts.serverErrors++;
    console.log(JSON.stringify({ event: 'request', method: req.method, path, status: res.statusCode, durationMs: Math.round(durationMs), requestId: res.locals.requestId }));
  });
  next();
};

export function bulkhead(limit: number): RequestHandler {
  let inflight = 0;
  return (_req, res, next) => {
    if (draining || inflight >= limit) {
      counts.rejected++;
      res.set('Retry-After', '1').status(503).json({ error: 'Server is busy; retry with backoff', code: 'OVERLOADED', requestId: res.locals.requestId });
      return;
    }
    inflight++; active++;
    let released = false;
    const release = () => { if (!released) { released = true; inflight--; active--; } };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
}

export const requireAdmin: RequestHandler = (req, _res, next) => {
  const secret = config.ADMIN_API_TOKEN;
  const provided = req.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!secret || secret.length < 32) { next(new AppError(503, 'ADMIN_DISABLED', 'Administration is not configured')); return; }
  const a = Buffer.from(provided), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) { next(new AppError(401, 'UNAUTHORIZED', 'Administrator credential required')); return; }
  next();
};

export function metrics() {
  return { ...counts, active, draining, uptimeSeconds: process.uptime(), memoryBytes: process.memoryUsage().rss };
}
