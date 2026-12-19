import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveSections, validSections } from '../src/sections.js';
import { sectionAccess } from '../src/middlewares/sections.js';
import { allow } from '../src/middlewares/auth.js';

test('eski xodimlar rolidagi bo‘limlarga kira oladi, yangi ruxsatlar esa cheklanadi', () => {
  assert.ok(effectiveSections({ role: 'seller' }).includes('/sotuv/yangi'));
  assert.deepEqual(effectiveSections({ role: 'seller', sections: ['/sotuv/yangi', '/oylik'] }), ['/sotuv/yangi', '/oylik']);
  assert.equal(validSections('seller', ['/sotuv/yangi', '/oylik']), true);
  assert.equal(validSections('warehouse', ['/mahsulotlar']), true);
});

test('API bo‘lim ruxsatini tekshiradi va umumiy o‘qish yo‘llarini qo‘llaydi', () => {
  const check = (method, path, sections) => sectionAccess({ method, path, user: { sections } }, {}, () => {});
  assert.doesNotThrow(() => check('GET', '/products', ['/sotuv/yangi']));
  assert.throws(() => check('POST', '/products', ['/sotuv/yangi']), { status: 403 });
  assert.throws(() => check('POST', '/employees', ['/hisobotlar']), { status: 403 });
  assert.doesNotThrow(() => check('GET', '/employees', ['/hisobotlar']));
  assert.throws(() => check('GET', '/expenses', ['/sotuv/yangi']), { status: 403 });
});

test('admin tomonidan ochilgan bo‘limga boshqa roldagi xodim kira oladi', () => {
  const req = { method: 'GET', path: '/payroll', user: { role: 'seller', sections: ['/oylik'] } };
  sectionAccess(req, {}, () => {});
  assert.doesNotThrow(() => allow('admin')(req, {}, () => {}));
  assert.throws(() => allow('admin')({ user: { role: 'seller', sections: ['/mahsulotlar'] }, authorizedSections: ['/mahsulotlar'] }, {}, () => {}), { status: 403 });
});
