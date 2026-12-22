import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const envFile = path.join(backendDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

function integer(name, fallback, maximum) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 0 || value > maximum) {
    throw new Error(`${name} qiymati noto‘g‘ri.`);
  }
  return value;
}

export function parseTelegramChatIds(value = '') {
  const ids = String(value).split(',').map(id => id.trim()).filter(Boolean);
  if (ids.some(id => !/^-?\d+$/.test(id))) throw new Error('TELEGRAM_CHAT_ID qiymati noto‘g‘ri. IDlarni vergul bilan ajrating.');
  return [...new Set(ids)];
}

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: integer('PORT', 4000, 65535),
  trustProxyHops: integer('TRUST_PROXY_HOPS', 0, 10),
  // Bir nechta frontend manzili bo'lsa, vergul bilan ajrating (Vercel'ning bir nechta domeni bo'lishi mumkin).
  frontendOrigins: (process.env.FRONTEND_ORIGIN || '').split(',').map(item => item.trim().replace(/\/+$/, '')).filter(Boolean),
  trialDays: integer('TRIAL_DAYS', 10, 365),
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChats: parseTelegramChatIds(process.env.TELEGRAM_CHAT_ID),
  frontendDir: path.join(backendDir, '../frontend/dist')
};

export function assertConfig() {
  if (!config.mongoUri) throw new Error('backend/.env faylida MONGODB_URI ni belgilang.');
  if ((config.jwtSecret || '').length < 32) throw new Error('JWT_SECRET kamida 32 belgidan iborat bo‘lsin.');
}
