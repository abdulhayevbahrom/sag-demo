import assert from 'node:assert/strict';
import test from 'node:test';
import { settings } from '../src/validations/management.js';
import { checkEmployeeAccess, clearEmployeeAccessHoursCache, withinEmployeeAccessWindow } from '../src/middlewares/auth.js';
import { Settings } from '../src/models/management.js';

const atTashkent = time => new Date(`2026-12-12T${time}:00+05:00`);

test('employee access uses Tashkent time and excludes the ending minute', () => {
  assert.equal(withinEmployeeAccessWindow(atTashkent('06:59')), false);
  assert.equal(withinEmployeeAccessWindow(atTashkent('07:00')), true);
  assert.equal(withinEmployeeAccessWindow(atTashkent('16:59')), true);
  assert.equal(withinEmployeeAccessWindow(atTashkent('17:00')), false);
});

test('employee access permits a window crossing midnight', () => {
  assert.equal(withinEmployeeAccessWindow(atTashkent('23:00'), '22:00', '06:00'), true);
  assert.equal(withinEmployeeAccessWindow(atTashkent('05:59'), '22:00', '06:00'), true);
  assert.equal(withinEmployeeAccessWindow(atTashkent('06:00'), '22:00', '06:00'), false);
});

test('settings require valid, distinct access times', () => {
  assert.equal(settings.safeParse({ employeeAccessStart: '07:00', employeeAccessEnd: '17:00' }).success, true);
  assert.equal(settings.safeParse({ employeeAccessStart: '25:00' }).success, false);
  assert.equal(settings.safeParse({ employeeAccessStart: '07:00', employeeAccessEnd: '07:00' }).success, false);
});

test('server rejects employees outside the configured window and exempts admin', async t => {
  clearEmployeeAccessHoursCache();
  t.mock.method(Settings, 'findOne', () => ({ select() { return this; }, async lean() { return { employeeAccessStart: '07:00', employeeAccessEnd: '17:00' }; } }));
  const shop = 'a'.repeat(24);
  await checkEmployeeAccess({ role: 'seller', shop }, atTashkent('12:00'));
  await assert.rejects(checkEmployeeAccess({ role: 'warehouse', shop }, atTashkent('18:00')), { status: 403 });
  await checkEmployeeAccess({ role: 'admin', shop }, atTashkent('18:00'));
  clearEmployeeAccessHoursCache();
});
