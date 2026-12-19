import test from 'node:test';
import assert from 'node:assert/strict';
import { sellingRate } from '../src/services/exchange-rate.js';

test('dollar sotuv kursi: ustama qo‘shiladi va 100 so‘mgacha yuqoriga yaxlitlanadi', () => {
  assert.equal(sellingRate(12650), 12800);
  assert.equal(sellingRate(12700), 12800);
  assert.equal(sellingRate(12701), 12900);
  assert.equal(sellingRate(12650, 0), 12700);
  assert.equal(sellingRate(12650, 250), 12900);
  assert.equal(sellingRate(12651, 250), 13000);
});
