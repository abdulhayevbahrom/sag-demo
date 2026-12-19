import mongoose from 'mongoose';
import { Settings } from '../models/management.js';
import { telegramConfigured } from '../services/telegram.js';
import { audit, auditDiff, changed, HttpError } from '../utils/http.js';
import { settings as settingsSchema } from '../validations/management.js';
import { usdRate } from '../services/exchange-rate.js';
import { clearEmployeeAccessHoursCache } from '../middlewares/auth.js';

export async function exchangeRate(_req, res) { res.json(await usdRate()); }

export async function ensureSettings() {
  return Settings.findOneAndUpdate({ _id: 'shop' }, { $setOnInsert: { _id: 'shop' } }, {
    upsert: true, returnDocument: 'after', setDefaultsOnInsert: true
  });
}

function publicSettings({ shopName, shopPhone, shopAddress, autoPrintReceipt, employeeAccessStart, employeeAccessEnd, campaignBonusPerSquareMeter, usdMarkup, rollRemnantMeters, salePriceMode, telegramEnabled, telegramHour }) {
  return { shopName, shopPhone: shopPhone ?? '', shopAddress: shopAddress ?? '', autoPrintReceipt: autoPrintReceipt !== false,
    employeeAccessStart: employeeAccessStart ?? '07:00', employeeAccessEnd: employeeAccessEnd ?? '17:00',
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
  if (values.telegramEnabled && !telegramConfigured()) {
    throw new HttpError(422, 'Serverda Telegram bot tokeni va chat identifikatorini belgilang.');
  }
  const row = await mongoose.connection.transaction(async session => {
    const before = await Settings.findById('shop').session(session).lean();
    if ((values.employeeAccessStart || values.employeeAccessEnd)
      && (values.employeeAccessStart ?? before?.employeeAccessStart ?? '07:00') === (values.employeeAccessEnd ?? before?.employeeAccessEnd ?? '17:00')) {
      throw new HttpError(422, 'Kirish boshlanishi va tugashi bir xil bo‘lmasin.');
    }
    const saved = await Settings.findByIdAndUpdate('shop', { $set: values }, { session, returnDocument: 'after' });
    await audit(req, 'settings.update', 'shop', auditDiff(before, saved.toObject(), Object.keys(values)), session);
    return saved;
  });
  changed(req, ['Settings', 'Audit']);
  if (values.employeeAccessStart || values.employeeAccessEnd) clearEmployeeAccessHoursCache();
  res.json(publicSettings(row));
}
