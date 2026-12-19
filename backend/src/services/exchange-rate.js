import { Settings } from '../models/management.js';
import { HttpError } from '../utils/http.js';

export const defaultUsdMarkup = 100;

// Markaziy bank kursiga ustama qo‘shib, yuqoriga 100 so‘mlikkacha yaxlitlanadi.
export function sellingRate(official, markup = defaultUsdMarkup) {
  return Math.ceil((official + markup) / 100) * 100;
}

let cached;
async function officialRate() {
  if (cached && Date.now() - cached.fetchedAt < 60 * 60 * 1000) return cached;
  try {
    const response = await fetch('https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`CBU: ${response.status}`);
    const [record] = await response.json();
    const official = Number(record?.Rate);
    if (!Number.isFinite(official) || official <= 0) throw new Error('CBU kursi noto‘g‘ri');
    cached = { official, date: record.Date, fetchedAt: Date.now() };
    return cached;
  } catch {
    if (cached && Date.now() - cached.fetchedAt < 24 * 60 * 60 * 1000) return cached;
    throw new HttpError(503, 'Markaziy bank kursini olib bo‘lmadi. Keyinroq qayta urinib ko‘ring.');
  }
}

export async function usdRate() {
  const [base, settings] = await Promise.all([officialRate(), Settings.findById('shop').select('usdMarkup').lean()]);
  const markup = settings?.usdMarkup ?? defaultUsdMarkup;
  return { official: base.official, markup, rate: sellingRate(base.official, markup), date: base.date, fetchedAt: base.fetchedAt,
    stale: Date.now() - base.fetchedAt >= 60 * 60 * 1000 };
}
