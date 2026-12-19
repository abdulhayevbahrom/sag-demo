import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

// Bitta qatorli JSON log: har bir yozuvda vaqt, daraja va (mavjud bo‘lsa) so‘rov identifikatori bor.
const context = new AsyncLocalStorage();
const production = process.env.NODE_ENV === 'production';
const levels = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = levels[process.env.LOG_LEVEL] ?? levels.info;

export function describeError(error) {
  if (!error) return undefined;
  return {
    name: error.name, code: error.code, status: error.status,
    message: String(error.message ?? '').slice(0, 300),
    ...(production ? {} : { stack: String(error.stack ?? '').split('\n').slice(0, 6).join('\n') })
  };
}

function write(level, message, fields) {
  if (levels[level] < threshold) return;
  const { error, ...rest } = fields ?? {};
  const line = JSON.stringify({ time: new Date().toISOString(), level, message, requestId: context.getStore()?.requestId, ...rest, error: describeError(error) });
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
}

export const logger = {
  debug: (message, fields) => write('debug', message, fields),
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields)
};

export function requestContext(req, res, next) {
  const incoming = req.get('x-request-id');
  const requestId = /^[\w-]{8,64}$/.test(incoming ?? '') ? incoming : randomUUID();
  req.id = requestId;
  res.set('X-Request-Id', requestId);
  context.run({ requestId }, next);
}
