import test from 'node:test';
import assert from 'node:assert/strict';
import { attendanceValue } from '../src/validations/management.js';

test('davomat ulushi 0 dan 1 gacha, ikki xonali kasr bilan saqlanadi', () => {
  for (const value of [0, 0.25, 0.5, 0.75, 1]) assert.equal(attendanceValue.parse({ value }).value, value);
  for (const value of [-0.1, 1.1, 0.333]) assert.equal(attendanceValue.safeParse({ value }).success, false);
});
