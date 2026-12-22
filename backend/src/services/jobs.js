import { randomUUID } from 'node:crypto';
import { releaseExpiredReservations } from '../utils/commerce.js';
import { changed } from '../utils/http.js';
import { JobRun, Settings } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { runInShop } from '../utils/tenant.js';
import { localDate } from '../utils/dates.js';
import { sendTelegramReport, telegramConfigured } from './telegram.js';
import { logger } from '../utils/logger.js';

const id = randomUUID();
let running = false;

async function once(key, job) {
  const now = new Date();
  let run;
  try {
    run = await JobRun.findOneAndUpdate({
      _id: key, completed: { $ne: true },
      $or: [{ leaseUntil: { $lte: now } }, { leaseUntil: { $exists: false } }]
    }, {
      $set: { owner: id, leaseUntil: new Date(+now + 15 * 60_000), expiresAt: new Date(+now + 400 * 86_400_000) }
    }, { upsert: true, returnDocument: 'after' });
  } catch (error) {
    if (error.code === 11000) return;
    throw error;
  }
  if (!run) return;
  try {
    await job();
    await JobRun.updateOne({ _id: key, owner: id }, { $set: { completed: true } });
  } catch (error) {
    // Retry on a later scheduler tick, even when another worker handled the attempt.
    await JobRun.updateOne({ _id: key, owner: id }, { $set: { leaseUntil: new Date(Date.now() + 10 * 60_000) } });
    logger.error('Rejalashtirilgan ish xatosi', { job: key, error });
  }
}

async function tick(app) {
  if (running) return;
  running = true;
  try {
    const shops = await Shop.find({ status: { $ne: 'blocked' } }).select('primary').lean();
    const now = new Date();
    const today = localDate(now);
    const hour = (now.getUTCHours() + 5) % 24;
    for (const shop of shops) {
      try {
        await runInShop(shop._id, async () => {
          if (await releaseExpiredReservations()) changed({ app }, ['Products', 'Stock', 'Reservations', 'Dashboard', 'Audit'], String(shop._id));
          // Telegram bot serverdagi bitta token bilan ishlaydi: faqat asosiy do‘kon uchun.
          if (!shop.primary || !telegramConfigured()) return;
          const settings = await Settings.findOne().lean();
          if (!settings?.telegramEnabled || hour < settings.telegramHour) return;
          await once(`telegram:daily:${shop._id}:${today}`, () =>
            sendTelegramReport(settings, { from: today, to: today }, 'Kunlik hisobot'));
        });
      } catch (error) {
        logger.error('Do‘kon rejalashtiruvchisi xatosi', { shop: String(shop._id), error });
      }
    }
  } catch (error) {
    logger.error('Rejalashtiruvchi xatosi', { error });
  } finally {
    running = false;
  }
}

export function startJobs(app) {
  void tick(app);
  return setInterval(() => tick(app), 60_000).unref();
}
