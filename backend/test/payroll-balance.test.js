import assert from 'node:assert/strict';
import test from 'node:test';
import { payrollBalance } from '../src/utils/payroll.js';

test('ortiqcha to‘lov keyingi oy oyligini kamaytiradi', () => {
  const november = payrollBalance(4_000_000, 5_000_000);
  assert.equal(november.overpaid, 1_000_000);
  const december = payrollBalance(4_000_000, 1_000_000, november.overpaid);
  assert.deepEqual(december, { advanceUsed: 1_000_000, remaining: 2_000_000, overpaid: 0 });
});

test('ishlatilmagan avans undan keyingi oyga ham o‘tadi', () => {
  const december = payrollBalance(4_000_000, 1_000_000, 5_000_000);
  assert.equal(december.overpaid, 2_000_000);
  assert.equal(payrollBalance(4_000_000, 0, december.overpaid).remaining, 2_000_000);
});
