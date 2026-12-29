const http = require('http');
const env = require('./config/env');
const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const { initSockets, closeSockets } = require('./sockets');
const { startJobs } = require('./services/reminderJob');
const logger = require('./utils/logger');
const lifecycle = require('./utils/lifecycle');

async function main() {
  await connectDB(env.mongoUri);
  const server = http.createServer(app);
  initSockets(server);
  const stopJobs = startJobs();
  server.listen(env.port, () => {
    lifecycle.setReady(true);
    logger.info(`SmartClinic API listening on port ${env.port}`);
  });

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    // 1. Fail readiness immediately so load balancers stop routing new traffic here.
    lifecycle.beginShutdown();
    logger.info(`${signal} received: draining HTTP connections`);
    // 2. Stop scheduling new background work.
    stopJobs();

    // 3. Stop accepting new connections; keep existing requests alive while they finish.
    const closed = new Promise((resolve) => {
      try {
        server.close(() => resolve(true));
      } catch {
        resolve(true);
      }
    });
    // Idle keep-alive sockets can be dropped immediately; active requests are untouched.
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
    // Close realtime/WebSocket connections so they do not hold the HTTP server open.
    await closeSockets().catch(() => {});

    let timer;
    const timedOut = await Promise.race([
      closed.then(() => false),
      new Promise((resolve) => { timer = setTimeout(() => resolve(true), env.shutdownTimeoutMs); }),
    ]);
    clearTimeout(timer);

    if (timedOut) {
      logger.error(`Graceful shutdown timed out after ${env.shutdownTimeoutMs}ms; forcing connection close`);
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await Promise.race([
        closed,
        new Promise((resolve) => setTimeout(resolve, 250)),
      ]);
    }

    // 4. Only after HTTP work is drained, release MongoDB and exit.
    await disconnectDB().catch(() => {});
    logger.info('Shutdown complete');
    process.exit(timedOut ? 1 : 0);
  };

  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
}

main().catch((err) => {
  console.error(`Startup failed: ${err.message}`);
  process.exit(1);
});
