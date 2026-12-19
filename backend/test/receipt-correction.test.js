import test from 'node:test';
import assert from 'node:assert/strict';
import { canCorrectReceiptQuantity } from '../src/services/receipt-correction.js';

test('sotuvdan keyin ortiqcha kiritilgan kirim miqdorini tuzatadi', () => {
  assert.equal(canCorrectReceiptQuantity({ newQuantity: 10, delta: -2, currentStock: 9, reserved: 0,
    later: [{ type: 'sale', quantity: -3, stockAfter: 9 }] }), true);
});

test('tarixdagi sotuv mavjud qoldiqdan oshib ketadigan tuzatishni rad etadi', () => {
  assert.equal(canCorrectReceiptQuantity({ newQuantity: 2, delta: -10, currentStock: 9, reserved: 0,
    later: [{ type: 'sale', quantity: -3, stockAfter: 9 }] }), false);
});

test('rulonning sotilgan qismidan kam kirimga tuzatishni rad etadi', () => {
  assert.equal(canCorrectReceiptQuantity({ newQuantity: 2, delta: -8, currentStock: 20, reserved: 0, rollId: 'r1', rollStock: 7, rollReserved: 0,
    later: [{ type: 'sale', roll: 'r1', quantity: -3, stockAfter: 20 }] }), false);
});
