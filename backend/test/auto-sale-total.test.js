import assert from 'node:assert/strict';
import test from 'node:test';
import { autoSaleTotal } from '../src/controllers/commerce-sales.js';

test('avtomatik sotuv summasi katalog narxi va o‘lchamdan hisoblanadi', () => {
  const category = { squareMeterPrice: 100_000, meterPrice: null, promotionSquareMeterPrice: 80_000 };
  const roll = { unit: 'metr', width: 3 };
  assert.equal(autoSaleTotal(roll, category, { quantity: 4, saleWidth: 3, areaQuantity: 12 }), 1_200_000);
  assert.equal(autoSaleTotal(roll, category, { quantity: 4, saleWidth: 2, areaQuantity: 8 }), 800_000);
  assert.equal(autoSaleTotal({ unit: 'dona', width: 2, length: 3 }, category, { quantity: 2 }), 1_200_000);
  assert.equal(autoSaleTotal(roll, category, { quantity: 4, saleWidth: 3, areaQuantity: 12 }, { discountPercent: 10 }), 1_080_000);
});

test('metr narxi bor bo‘lsa uzunlik va en nisbati bo‘yicha hisoblanadi', () => {
  const category = { squareMeterPrice: 100_000, meterPrice: 300_000 };
  const roll = { unit: 'metr', width: 3 };
  assert.equal(autoSaleTotal(roll, category, { quantity: 4, saleWidth: 3 }), 1_200_000);
  assert.equal(autoSaleTotal(roll, category, { quantity: 4, saleWidth: 1.5 }), 600_000);
});

test('aksiya bo‘lagi aksiya narxi bo‘yicha, paxta va narxsiz mahsulot hisoblanmaydi', () => {
  const category = { squareMeterPrice: 100_000, promotionSquareMeterPrice: 80_000 };
  assert.equal(autoSaleTotal({ unit: 'dona', width: 2, length: 3, promotionPiece: true }, category, { quantity: 1 }), 480_000);
  assert.equal(autoSaleTotal({ unit: 'kg' }, category, { quantity: 25 }), null);
  assert.equal(autoSaleTotal({ unit: 'dona', width: 2, length: 3 }, null, { quantity: 1 }), null);
  assert.equal(autoSaleTotal({ unit: 'dona', width: 2, length: 3 }, {}, { quantity: 1 }), null);
});
