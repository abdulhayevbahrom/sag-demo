import mongoose from 'mongoose';
import { createApp } from './app.js';
import { assertConfig, config } from './config.js';
import { ensureSettings } from './controllers/settings.js';
import { startJobs } from './services/jobs.js';
import { startTelegramBot } from './services/telegram.js';
import { migratePriceCatalog } from './services/price-catalog-migration.js';
import { migrateAttendanceSection } from './services/attendance-migration.js';
import { connectDatabase } from './utils/database.js';
import { logger } from './utils/logger.js';

try {
  assertConfig();
  await connectDatabase();
  await Promise.all([ensureSettings().then(migrateAttendanceSection), migratePriceCatalog()]);
  const { app, server, io } = createApp();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  const jobTimer = startJobs(app);
  const stopTelegramBot = startTelegramBot();
  logger.info(`SAG API http://${config.host}:${server.address().port}`);

  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearInterval(jobTimer);
    stopTelegramBot();
    const closing = io.close();
    const force = setTimeout(() => server.closeAllConnections(), 2_000).unref();
    server.closeIdleConnections();
    try {
      await closing;
      await mongoose.disconnect();
    } finally {
      clearTimeout(force);
    }
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  const known = /^(?:backend\/\.env|JWT_SECRET|MongoDB replica set)/.test(error.message);
  logger.error(known ? error.message : 'SAG server ishga tushmadi', known ? {} : { error });
  await mongoose.disconnect();
  process.exitCode = 1;
}
