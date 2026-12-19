import { HttpError } from './http.js';

const dayMs = 86_400_000;
const offsetMs = 5 * 3_600_000;
const dayRegex = /^[2-9]\d{3}-\d\d-\d\d$/;

export function localDate(date = new Date()) {
  return new Date(date.getTime() + offsetMs).toISOString().slice(0, 10);
}

export function validDay(value) {
  if (typeof value !== 'string' || !dayRegex.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftDay(value, days) {
  const date = new Date(value + 'T00:00:00Z');
  return new Date(date.getTime() + days * dayMs).toISOString().slice(0, 10);
}

export function dateRange(params = {}) {
  const to = params.to ?? localDate();
  const from = params.from ?? (validDay(to) ? shiftDay(to, -6) : to);
  if (!validDay(from) || !validDay(to) || from > to) throw new HttpError(422, 'Hisobot sanalarini tekshiring.');
  const start = new Date(from + 'T00:00:00+05:00');
  const end = new Date(to + 'T00:00:00+05:00');
  end.setTime(end.getTime() + dayMs);
  if (end - start > 366 * dayMs) throw new HttpError(422, 'Hisobot uchun ko‘pi bilan 366 kun tanlang.');
  return { from, to, start, end };
}

export function monthRange(month) {
  const start = new Date(month + '-01T00:00:00+05:00');
  const [year, number] = month.split('-').map(Number);
  const end = new Date(Date.UTC(year, number, 1) - offsetMs);
  return { start, end };
}
