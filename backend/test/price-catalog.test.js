import test from 'node:test';
import assert from 'node:assert/strict';
import { priceCatalogItem } from '../src/validations/price-catalog.js';

test('kategoriya turi va o‘lchamidan qat’i nazar narxlarni saqlaydi', () => {
  const category = priceCatalogItem.parse({ name: 'Praga', squareMeterPrice: 50_000, meterPrice: 150_000 });
  assert.equal(category.name, 'Praga');
  assert.equal(category.meterPrice, 150_000);
  const promotion = priceCatalogItem.parse({ name: 'Praga', squareMeterPrice: 50_000,
    promotionSquareMeterPrice: 35_000 });
  assert.equal(promotion.promotionSquareMeterPrice, 35_000);
  assert.equal(priceCatalogItem.safeParse({ name: 'Praga', squareMeterPrice: -1 }).success, false);
  assert.equal(priceCatalogItem.safeParse({ name: '', squareMeterPrice: 50_000 }).success, false);
});
