import mongoose from 'mongoose';
import { Settings } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { currentShop } from '../utils/tenant.js';
import { telegramConfigured } from '../services/telegram.js';
import { audit, auditDiff, changed, HttpError } from '../utils/http.js';
import { settings as settingsSchema } from '../validations/management.js';
import { usdRate } from '../services/exchange-rate.js';

export async function exchangeRate(_req, res) { res.json(await usdRate()); }

export async function ensureSettings() {
  const existing = await Settings.findOne();
  if (existing) return existing;
  const shop = await Shop.findById(currentShop()).select('name phone').lean();
  return Settings.findOneAndUpdate({}, { $setOnInsert: { shopName: shop?.name, shopPhone: shop?.phone ?? '' } }, {
    upsert: true, returnDocument: 'after', setDefaultsOnInsert: true
  });
}

function publicSettings({ shopName, shopPhone, shopAddress, autoPrintReceipt, campaignBonusPerSquareMeter, usdMarkup, rollRemnantMeters, salePriceMode, telegramEnabled, telegramHour }) {
  return { shopName, shopPhone: shopPhone ?? '', shopAddress: shopAddress ?? '', autoPrintReceipt: autoPrintReceipt !== false,
    campaignBonusPerSquareMeter: campaignBonusPerSquareMeter ?? 500, usdMarkup: usdMarkup ?? 100, rollRemnantMeters: rollRemnantMeters ?? 3, salePriceMode: salePriceMode ?? 'manual', telegramEnabled, telegramHour, telegramConfigured: telegramConfigured() };
}

export async function receiptSettings(_req, res) {
  const { shopName, shopPhone, shopAddress, autoPrintReceipt, salePriceMode } = await ensureSettings();
  res.json({ shopName, shopPhone: shopPhone ?? '', shopAddress: shopAddress ?? '', autoPrintReceipt: autoPrintReceipt !== false, salePriceMode: salePriceMode ?? 'manual' });
}

export async function settings(req, res) {
  const row = await ensureSettings();
  const exchangeRate = await usdRate().catch(() => null);
  res.json({ ...publicSettings(row), exchangeRate });
}

export async function updateSettings(req, res) {
  const values = settingsSchema.parse(req.body);
  if (values.telegramEnabled && !(telegramConfigured() && (await Shop.exists({ _id: currentShop(), primary: true })))) {
    throw new HttpError(422, 'Telegram hisobotlari bu do‘kon uchun yoqilmagan. Administrator bilan bog‘laning.');
  }
  const row = await mongoose.connection.transaction(async session => {
    const before = await Settings.findOne().session(session).lean();
    const saved = await Settings.findOneAndUpdate({}, { $set: values }, { session, returnDocument: 'after' });
    await audit(req, 'settings.update', 'shop', auditDiff(before, saved.toObject(), Object.keys(values)), session);
    return saved;
  });
  changed(req, ['Settings', 'Audit']);
  res.json(publicSettings(row));
}
