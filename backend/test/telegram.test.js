import assert from 'node:assert/strict';
import test from 'node:test';
import { localDate } from '../src/utils/dates.js';
import { parseTelegramChatIds } from '../src/config.js';
import { formatTelegramReport, monthKeyboard, monthPeriod } from '../src/services/telegram.js';

test('Telegram chat IDs accept comma-separated individual and group chats', () => {
  assert.deepEqual(parseTelegramChatIds('123456789, -1001234567890, 123456789'), ['123456789', '-1001234567890']);
  assert.deepEqual(parseTelegramChatIds(''), []);
  assert.throws(() => parseTelegramChatIds('123456789;987654321'), /TELEGRAM_CHAT_ID/);
});

test('monthly Telegram selections cover leap years and reject invalid months', () => {
  assert.deepEqual(monthPeriod('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(monthPeriod('2025-02'), { from: '2025-02-01', to: '2025-02-28' });
  assert.equal(monthPeriod('2025-13'), null);
  assert.equal(monthPeriod('2025-2'), null);
});

test('monthly Telegram keyboard starts with the current Tashkent month', () => {
  const rows = monthKeyboard().inline_keyboard;
  assert.equal(rows.length, 6);
  assert.equal(rows.flat().length, 12);
  assert.equal(rows[0][0].callback_data, `month:${localDate().slice(0, 7)}`);
  assert.equal(new Set(rows.flat().map(button => button.callback_data)).size, 12);
});

test('Telegram reports format dashboard values, periods, and HTML safely', () => {
  const summary = { salesCount: 1234, netSales: 2350000, cost: 1500000, grossProfit: 850000,
    returns: 15000, received: 2000000, outstanding: 300000, customerDebt: 200000,
    organizationDebt: 100000, expenses: 35000 };
  const settings = { shopName: 'SAG <Gilam>' };
  const daily = formatTelegramReport(settings, { from: '2026-10-26', to: '2026-10-26' }, summary, 'Kunlik hisobot');
  assert.match(daily, /2026-10-26\.<\/b>/);
  assert.match(daily, /SAG &lt;Gilam&gt;/);
  assert.match(daily, /Savdolar soni: <b>1\s234 ta<\/b>/);
  assert.match(daily, /Foyda: <b>850\s000 so‘m<\/b>/);
  assert.match(daily, /Mijozlardan qarzlar: <b>200\s000 so‘m<\/b>/);
  const monthly = formatTelegramReport(settings, { from: '2026-11-01', to: '2026-11-30' }, summary, 'Oylik hisobot');
  assert.match(monthly, /Noyabr<\/b>/);
  assert.doesNotMatch(monthly, /2026-11-01 —/);
});
