import { processOneTask } from './modules/orders/outbox.js';
import { disconnectDb } from './db.js';
import { config } from './platform/config.js';

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true; });

if (!config.ERP_GATEWAY_URL || !config.ERP_GATEWAY_TOKEN || new URL(config.ERP_GATEWAY_URL).protocol !== 'https:') throw new Error('HTTPS ERP gateway configuration is required for worker startup');
try {
  while (!stopping) {
    try {
      if (!await processOneTask()) await new Promise(resolve => setTimeout(resolve, 1000));
    } catch {
      console.error(JSON.stringify({ event: 'outbox_worker_unavailable' }));
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
} finally { await disconnectDb(); }
