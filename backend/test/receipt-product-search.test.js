import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptProductSearchFilters } from '../src/controllers/procurement.js';

test('receipt product search combines name, size and color', () => {
  const filters = receiptProductSearchFilters('Nova 3,5×4 moviy');
  assert.deepEqual(filters[0], { 'lines.width': 3.5, 'lines.length': 4 });
  assert.equal(filters[1].$or[0]['lines.name'].$regex, 'Nova');
  assert.equal(filters[2].$or[2]['product.color'].$regex, 'moviy');
});

test('receipt product search escapes regex characters', () => {
  assert.equal(receiptProductSearchFilters('a.b')[0].$or[0]['lines.name'].$regex, 'a\\.b');
});
