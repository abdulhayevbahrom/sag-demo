import { config } from '../config.js';
import { Settings } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { runInShop } from '../utils/tenant.js';
import { localDate, validDay } from '../utils/dates.js';
import { HttpError } from '../utils/http.js';
import { logger } from '../utils/logger.js';
import { makeReport } from './reports.js';

export const telegramConfigured = () => Boolean(config.telegramToken && config.telegramChats.length);

const number = value => new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 3 }).format(Number(value) || 0);
const money = value => `${number(value)} so‘m`;
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const menu = { keyboard: [[{ text: 'Kunlik' }, { text: 'Oylik' }]], resize_keyboard: true, is_persistent: true };
const months = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];

async function telegram(method, payload, signal) {
  let response;
  try {
    response = await fetch(`https://api.telegram.org/bot${config.telegramToken}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: signal ?? AbortSignal.timeout(30_000)
    });
  } catch {
    throw new HttpError(503, 'Telegram bilan bog‘lanib bo‘lmadi.');
  }
  if (!response.ok) throw new HttpError(503, `Telegram ${method} so‘rovini qabul qilmadi.`);
  const data = await response.json();
  if (!data.ok) throw new HttpError(503, `Telegram ${method} so‘rovini qabul qilmadi.`);
  return data.result;
}

export function monthPeriod(month) {
  if (!/^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${last}` };
}

export function monthKeyboard() {
  const current = localDate().slice(0, 7);
  const [year, month] = current.split('-').map(Number);
  const buttons = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - index, 1));
    const value = date.toISOString().slice(0, 7);
    return { text: `${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`, callback_data: `month:${value}` };
  });
  return { inline_keyboard: Array.from({ length: 6 }, (_, index) => buttons.slice(index * 2, index * 2 + 2)) };
}

export function formatTelegramReport(settings, dates, summary, label) {
  const monthly = label === 'Oylik hisobot';
  const month = Number(dates.from.slice(5, 7));
  const year = dates.from.slice(0, 4);
  const period = monthly
    ? `${months[month - 1]}${year === localDate().slice(0, 4) ? '' : ` ${year}`}`
    : `${dates.from}.`;
  return [
    `<b>${escapeHtml(settings.shopName)} · ${escapeHtml(label)}</b>`,
    `<b>${period}</b>`,
    '',
    `🛍 Savdolar soni: <b>${number(summary.salesCount)} ta</b>`,
    `💰 Sotildi: <b>${money(summary.netSales)}</b>`,
    `📦 Sotilgan mahsulotlar tannarxi: <b>${money(summary.cost)}</b>`,
    `📈 Foyda: <b>${money(summary.grossProfit)}</b>`,
    `↩️ Qaytarishlar: <b>${money(summary.returns)}</b>`,
    `💳 Olingan to‘lovlar: <b>${money(summary.received)}</b>`,
    `📊 Umumiy qarzlar: <b>${money(summary.outstanding)}</b>`,
    `👤 Mijozlardan qarzlar: <b>${money(summary.customerDebt)}</b>`,
    `🏢 Tashkilotdan qarzlar: <b>${money(summary.organizationDebt)}</b>`,
    `💸 Xarajat: <b>${money(summary.expenses)}</b>`
  ].join('\n');
}

export async function sendTelegramReport(settings, period, label = 'Savdo hisoboti', chatId) {
  if (!telegramConfigured()) throw new HttpError(422, 'Telegram bot sozlamalari to‘ldirilmagan.');
  const { summary, period: dates } = await makeReport({ role: 'admin' }, period, { view: 'telegram' });
  const message = formatTelegramReport(settings, dates, summary, label);
  const recipients = chatId === undefined ? config.telegramChats : [chatId];
  const results = await Promise.allSettled(recipients.map(recipient =>
    telegram('sendMessage', { chat_id: recipient, text: message, parse_mode: 'HTML', reply_markup: menu })));
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
}

async function handleUpdate(update) {
  const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  if (!config.telegramChats.includes(String(chatId))) return;
  const text = update.message?.text?.trim();
  const callback = update.callback_query;
  if (callback) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    const period = callback.data?.startsWith('month:') && monthPeriod(callback.data.slice(6));
    if (!period) return;
    const settings = await Settings.findOne().lean();
    await sendTelegramReport(settings, period, 'Oylik hisobot', chatId);
    return;
  }
  if (text === '/start' || text === '/menu') {
    await telegram('sendMessage', { chat_id: chatId, text: 'Hisobot turini tanlang:', reply_markup: menu });
  } else if (text === 'Oylik') {
    await telegram('sendMessage', { chat_id: chatId, text: 'Oyni tanlang yoki YYYY-MM shaklida kiriting:', reply_markup: monthKeyboard() });
  } else if (text === 'Kunlik') {
    const today = localDate();
    const settings = await Settings.findOne().lean();
    await sendTelegramReport(settings, { from: today, to: today }, 'Kunlik hisobot', chatId);
  } else if (text && monthPeriod(text)) {
    const settings = await Settings.findOne().lean();
    await sendTelegramReport(settings, monthPeriod(text), 'Oylik hisobot', chatId);
  } else if (text && validDay(text)) {
    const settings = await Settings.findOne().lean();
    await sendTelegramReport(settings, { from: text, to: text }, 'Kunlik hisobot', chatId);
  } else if (text) {
    await telegram('sendMessage', { chat_id: chatId, text: 'Kunlik hisobot uchun sanani YYYY-MM-DD shaklida kiriting yoki tugmalardan birini tanlang.', reply_markup: menu });
  }
}

export function startTelegramBot() {
  if (!telegramConfigured()) return () => {};
  let stopped = false;
  let controller;
  const loop = async () => {
    while (!stopped) {
      try {
        // Bot bitta token bilan ishlaydi va asosiy do‘konga bog‘langan.
        const primary = await Shop.findOne({ primary: true }).select('_id').lean();
        if (!primary) { await new Promise(resolve => setTimeout(resolve, 30_000)); continue; }
        const settings = await runInShop(primary._id, () => Settings.findOne().select('+telegramUpdateOffset').lean());
        controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30_000).unref();
        let updates;
        try {
          updates = await telegram('getUpdates', {
            offset: settings?.telegramUpdateOffset ?? 0,
            timeout: 20,
            allowed_updates: ['message', 'callback_query']
          }, controller.signal);
        } finally { clearTimeout(timeout); }
        for (const update of updates) {
          try {
            await runInShop(primary._id, () => handleUpdate(update));
          } catch (error) {
            logger.error('Telegram xabarini qayta ishlash xatosi', { error });
          }
          await runInShop(primary._id, () => Settings.updateOne({}, { $max: { telegramUpdateOffset: update.update_id + 1 } }));
        }
      } catch (error) {
        if (!stopped) {
          logger.error('Telegram bot xatosi', { error });
          await new Promise(resolve => setTimeout(resolve, 5_000));
        }
      }
    }
  };
  void loop();
  return () => { stopped = true; controller?.abort(); };
}
