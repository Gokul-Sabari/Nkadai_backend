import { disconnectDb } from './db.js';
import { erpSyncConfig, processShopifyOrder } from './modules/shopify/sync.js';
import { shopifyConfig } from './modules/shopify/client.js';

shopifyConfig(); erpSyncConfig();
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true; });
try {
  while (!stopping) {
    try { if (!await processShopifyOrder()) await new Promise(resolve => setTimeout(resolve, 1000)); }
    catch { console.error('Shopify worker unavailable'); await new Promise(resolve => setTimeout(resolve, 5000)); }
  }
} finally { await disconnectDb(); }
