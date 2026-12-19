const dayMs = 86_400_000;
const day = value => new Date(`${value}T00:00:00Z`);
const iso = date => date.toISOString().slice(0, 10);
const shift = (value, days) => iso(new Date(+day(value) + days * dayMs));

export const reportPresets = { today: 'Bugun', yesterday: 'Kecha', week: '7 kun', month: 'Shu oy', lastMonth: 'O‘tgan oy', year: 'Shu yil' };
export const reportUnits = { dona: 'dona', metr: 'm', m2: 'm²', piece: 'dona', meter: 'm', sqm: 'm²' };

export function reportRange(preset, today) {
  const monthStart = today.slice(0, 7) + '-01';
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') return { from: shift(today, -1), to: shift(today, -1) };
  if (preset === 'week') return { from: shift(today, -6), to: today };
  if (preset === 'year') return { from: today.slice(0, 4) + '-01-01', to: today };
  if (preset === 'lastMonth') {
    const last = shift(monthStart, -1);
    return { from: last.slice(0, 7) + '-01', to: last };
  }
  return { from: monthStart, to: today };
}

export function reportRangeError({ from, to }) {
  for (const value of [from, to]) {
    if (!/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value || '') || Number.isNaN(+day(value)) || iso(day(value)) !== value) {
      return 'Boshlanish va tugash sanalarini to‘g‘ri tanlang.';
    }
  }
  if (from > to) return 'Boshlanish sanasi tugash sanasidan keyin bo‘lmasin.';
  if (+day(to) - +day(from) >= 366 * dayMs) return 'Bir hisobotda ko‘pi bilan 366 kunni tanlang.';
  return null;
}

export function groupReportDays(series, group) {
  if (group === 'day') return series;
  const buckets = new Map();
  for (const row of series) {
    const date = day(row.date);
    const key = group === 'month' ? row.date.slice(0, 7) : shift(row.date, -((date.getUTCDay() + 6) % 7));
    let bucket = buckets.get(key);
    if (!bucket) { bucket = { date: row.date, to: row.date }; buckets.set(key, bucket); }
    bucket.to = row.date;
    for (const [field, value] of Object.entries(row)) {
      if (typeof value === 'number') bucket[field] = (bucket[field] || 0) + value;
    }
  }
  return [...buckets.values()];
}
