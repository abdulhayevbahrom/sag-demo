import test from 'node:test';
import assert from 'node:assert/strict';
import { schemas } from '../src/validations/commerce.js';
import { changeStock, serialize } from '../src/utils/commerce.js';
import { Product } from '../src/models/commerce.js';

test('mahsulotni arxivlash o‘lchov birligini o‘zgartirmaydi', () => {
  assert.deepEqual(schemas.productUpdate.parse({ active: false }), { active: false });
});

test('kirim to‘lovi jami qiymatdan oshmaydi', () => {
  assert.equal(schemas.receipt.safeParse({ quantity: 2, cost: 100_000, paidAmount: 200_001, paymentMethod: 'cash' }).success, false);
  assert.equal(schemas.receipt.safeParse({ quantity: 2, cost: 100_000, paidAmount: 50_000, paymentMethod: 'cash' }).success, true);
});

test('foizli xodim narxi yangilanadi va tan narxi xodimga yuborilmaydi', () => {
  const product = { cost: 100_000, price: 150_000, stock: 2, reserved: 0, rolls: [],
    employeePriceMode: 'percent', employeePriceValue: 20 };
  changeStock(product, null, 1);
  assert.equal(product.employeePrice, 120_000);
  const employeeView = serialize(product, { user: { role: 'seller' } }, 'product');
  assert.equal(employeeView.employeePrice, 120_000);
  assert.equal('cost' in employeeView, false);
  assert.equal('employeePriceValue' in employeeView, false);
  assert.equal('employeePriceMode' in employeeView, false);
});

test('mahsulot sxemasida olib tashlangan maydonlar va boshlang‘ich kirim yo‘q', () => {
  const removed = ['sku', 'collection', 'manufacturer', 'bonusEarn'];
  for (const field of removed) assert.equal(Product.schema.path(field), undefined);
  assert.equal(schemas.product.safeParse({ name: 'Atlas', price: 100_000 }).success, true);
  assert.equal(schemas.product.parse({ name: 'Atlas', price: 100_000, cost: 50_000 }).cost, 50_000);
  assert.equal(schemas.product.safeParse({ name: 'Atlas', price: 100_000, openingStock: { quantity: 1, cost: 50_000 } }).success, true);
  assert.equal('openingStock' in schemas.product.parse({ name: 'Atlas', price: 100_000, openingStock: { quantity: 1, cost: 50_000 } }), false);
});

test('shtrix-kod faqat to‘rt raqamdan iborat yoki avtomatik bo‘sh bo‘ladi', () => {
  const base = { name: 'Atlas', price: 100_000 };
  assert.equal(schemas.product.safeParse({ ...base, barcode: '' }).success, true);
  assert.equal(schemas.product.safeParse({ ...base, barcode: '0007' }).success, true);
  for (const barcode of ['123', '12345', 'AB12', '12 3']) {
    assert.equal(schemas.product.safeParse({ ...base, barcode }).success, false);
  }
  assert.equal(Product.schema.path('barcode').options.match.test('0007'), true);
  assert.equal(Product.schema.path('barcode').options.match.test('12345'), false);
});
