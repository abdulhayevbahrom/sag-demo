import assert from 'node:assert/strict';
import test from 'node:test';
import { schemas } from '../src/validations/commerce.js';
import { allocatePromotionRolls } from '../src/controllers/commerce-stock.js';

test('aksiyaga faqat miqdor yuboriladi', () => {
  assert.deepEqual(schemas.promotionPiece.parse({ quantity: 3 }), { quantity: 3 });
  assert.equal(schemas.promotionPiece.safeParse({ quantity: 0 }).success, false);
  assert.equal(schemas.promotionPiece.safeParse({ quantity: 1.0001 }).success, false);
});

test('rulon miqdori erkin qoldiqdan avtomatik ajratiladi', () => {
  const product = { cost: 100, rolls: [
    { label: 'A', stock: 2, reserved: 0.5, cost: 80 },
    { label: 'B', stock: 3, reserved: 0, cost: 120 },
  ] };
  const result = allocatePromotionRolls(product, 2.25);
  assert.deepEqual(result.map((item) => [item.roll.label, item.quantity, item.cost]), [
    ['A', 1.5, 80], ['B', 0.75, 120],
  ]);
  assert.throws(() => allocatePromotionRolls(product, 5));
});
