import { createHistogram, performance } from 'node:perf_hooks';
import { writeFile, mkdir } from 'node:fs/promises';

function integer(name, fallback, max) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error(`Invalid ${name}`);
  return value;
}
const target = new URL(process.env.LOAD_TEST_URL ?? 'http://127.0.0.1:3000/health');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && process.env.ALLOW_REMOTE_LOAD_TEST !== '1') {
  throw new Error('Remote load testing requires ALLOW_REMOTE_LOAD_TEST=1 and authorization for the target');
}
const total = integer('TOTAL_REQUESTS', 10000, 1000000);
const concurrency = integer('CONCURRENCY', 50, 1000);
const timeout = integer('LOAD_TIMEOUT_MS', 10000, 60000);
const latency = createHistogram();
const statuses = {};
let assigned = 0, completed = 0, networkErrors = 0;
const started = performance.now();
const progress = setInterval(() => console.log(JSON.stringify({ completed, total, elapsedSeconds: Math.round((performance.now() - started) / 1000) })), 15000);
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (assigned < total) {
    assigned++;
    const began = performance.now();
    try {
      const response = await fetch(target, { signal: AbortSignal.timeout(timeout), headers: {
        ...(process.env.LOAD_TEST_TOKEN ? { Authorization: `Bearer ${process.env.LOAD_TEST_TOKEN}` } : {}),
        ...(process.env.LOAD_TEST_HOST ? { Host: process.env.LOAD_TEST_HOST } : {}),
      } });
      await response.arrayBuffer();
      statuses[response.status] = (statuses[response.status] ?? 0) + 1;
    } catch { networkErrors++; }
    latency.record(Math.max(1, Math.round((performance.now() - began) * 1000)));
    completed++;
  }
}));
clearInterval(progress);
const durationSeconds = (performance.now() - started) / 1000;
const failed = networkErrors + Object.entries(statuses).filter(([code]) => Number(code) >= 400).reduce((sum, [,count]) => sum + count, 0);
const report = {
  scenario: process.env.LOAD_SCENARIO ?? (target.pathname === '/health' ? 'HEALTH_ONLY_NO_DATABASE' : 'USER_CONFIGURED_ENDPOINT'),
  total, concurrency, durationSeconds, requestsPerSecond: completed / durationSeconds, statuses, networkErrors,
  errorRate: failed / completed, latencyMs: { p50: latency.percentile(50) / 1000, p95: latency.percentile(95) / 1000, p99: latency.percentile(99) / 1000 },
  runtime: process.version,
};
await mkdir('load-results', { recursive: true });
await writeFile('load-results/latest.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (failed) process.exitCode = 1;
