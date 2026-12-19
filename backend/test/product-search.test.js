import test from 'node:test';
import assert from 'node:assert/strict';
import { productSearchConditions } from '../src/services/product-search.js';

test('name, size and color must all match the same product', () => {
  const conditions = productSearchConditions('Atlas 2x3 qizil');
  assert.deepEqual(conditions[0], { width: 2, length: 3 });
  assert.equal(conditions.length, 3);
  assert.equal(conditions[1].$or[0].name.$regex, 'Atlas');
  assert.equal(conditions[2].$or[2].color.$regex, 'qizil');
});

test('comma decimals, width only and regex characters are handled', () => {
  assert.deepEqual(productSearchConditions('qora 2,5 × 3,5')[0], { width: 2.5, length: 3.5 });
  assert.deepEqual(productSearchConditions('eni 2,5 oq')[0], { width: 2.5 });
  assert.equal(productSearchConditions('Atlas (premium)')[1].$or[0].name.$regex, '\\(premium\\)');
});

test('roll width can follow the name without the word eni', () => {
  assert.deepEqual(productSearchConditions('Azia 1.5')[1], { width: 1.5 });
  assert.deepEqual(productSearchConditions('Azia 1,5 qizil')[1], { width: 1.5 });
  assert.equal(productSearchConditions('Azia 1,5 qizil')[2].$or[2].color.$regex, 'qizil');
  assert.equal(productSearchConditions('Azia 6495')[1].$or[1].barcode.$regex, '6495');
  assert.equal(productSearchConditions('6495')[0].$or[1].barcode.$regex, '6495');
});

test('category name matches search words alongside product details', () => {
  const categories = [{ _id: 'category-1', name: 'Eron gilamlari' }, { _id: 'category-2', name: 'Turk gilamlari' }];
  const conditions = productSearchConditions('Eron 2x3 qizil', categories);
  assert.deepEqual(conditions[1].$or[3], { category: { $in: ['category-1'] } });
  assert.equal(conditions[2].$or.length, 3);
  assert.deepEqual(productSearchConditions('gilamlari', categories)[0].$or[3], { category: { $in: ['category-1', 'category-2'] } });
});
