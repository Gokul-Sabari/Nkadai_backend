import { app } from './app.js';
import { disconnectDb } from './db.js';
import { config } from './platform/config.js';
import { setDraining } from './platform/http.js';

const port = config.PORT;

const server = app.listen(port, () => console.log(`Listening on port ${port}`));
server.requestTimeout = 30000;
server.headersTimeout = 15000;
server.keepAliveTimeout = 65000;
server.maxRequestsPerSocket = 1000;

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    setDraining();
    const deadline = setTimeout(() => { server.closeAllConnections(); process.exitCode = 1; }, config.SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    server.close(() => { void disconnectDb().finally(() => { clearTimeout(deadline); }); });
    server.closeIdleConnections();
  });
}
