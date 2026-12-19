import assert from 'node:assert/strict';
import test from 'node:test';
import { groupReportDays, reportRange, reportRangeError } from '../../frontend/src/pages/report-utils.js';

test('report presets handle year boundaries, leap months and rolling seven days', () => {
  assert.deepEqual(reportRange('yesterday', '2026-01-01'), { from: '2025-12-31', to: '2025-12-31' });
  assert.deepEqual(reportRange('lastMonth', '2024-03-12'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(reportRange('lastMonth', '2026-01-12'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(reportRange('week', '2026-01-03'), { from: '2025-12-28', to: '2026-01-03' });
  assert.deepEqual(reportRange('year', '2026-11-29'), { from: '2026-01-01', to: '2026-11-29' });
});

test('report range validation matches the inclusive server limit and rejects impossible dates', () => {
  assert.equal(reportRangeError({ from: '2024-01-01', to: '2024-12-31' }), null);
  assert.ok(reportRangeError({ from: '2024-01-01', to: '2025-01-01' }));
  for (const from of ['', '2026-02-30', '2026-13-01', 'invalid', '2026-12-02']) assert.ok(reportRangeError({ from, to: '2026-12-01' }));
});

test('weekly chart buckets start on Monday and retain partial weeks and financial totals', () => {
  const rows = [
    { date: '2026-11-29', sales: 100, cost: 60, expenses: 5, profit: 35, collections: 80 },
    { date: '2026-11-30', sales: -50, cost: -30, expenses: 10, profit: -30, collections: -20 },
    { date: '2026-12-01', sales: 90, cost: 40, expenses: 5, profit: 45, collections: 90 },
  ];
  const weeks = groupReportDays(rows, 'week');
  assert.equal(weeks.length, 2);
  assert.deepEqual(weeks.map(row => [row.date, row.to]), [['2026-11-29', '2026-11-29'], ['2026-11-30', '2026-12-01']]);
  for (const field of ['sales', 'cost', 'expenses', 'profit', 'collections']) assert.equal(weeks.reduce((sum, row) => sum + row[field], 0), rows.reduce((sum, row) => sum + row[field], 0));
  assert.equal(groupReportDays(rows, 'day'), rows);
  assert.equal(rows[1].sales, -50);
  assert.deepEqual(groupReportDays([], 'month'), []);
});

test('monthly chart buckets keep years separate and sum return-only days', () => {
  const result = groupReportDays([
    { date: '2025-01-01', sales: 200, returns: 0 }, { date: '2025-01-31', sales: -50, returns: 50 }, { date: '2026-01-01', sales: 100, returns: 0 }
  ], 'month');
  assert.equal(result.length, 2);
  assert.equal(result[0].sales, 150);
  assert.equal(result[0].returns, 50);
  assert.equal(result[0].to, '2025-01-31');
  assert.equal(result[1].sales, 100);
});
