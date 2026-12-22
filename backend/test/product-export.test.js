import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { exportProducts, productPage } from '../src/controllers/commerce-stock.js';
import { Product, Reservation } from '../src/models/commerce.js';
import mongoose from 'mongoose';
import { Settings } from '../src/models/management.js';
import { enterShop } from '../src/utils/tenant.js';

// Modellar so‘rovlari do‘kon kontekstini talab qiladi; bu sinov bazasiz ishlaydi, shuning uchun soxta do‘kon beriladi.
enterShop(new mongoose.Types.ObjectId());

function fileContent(workbook, target) {
  let offset = 0;
  while (offset < workbook.length && workbook.readUInt32LE(offset) === 0x04034b50) {
    const packed = workbook.readUInt32LE(offset + 18);
    const nameLength = workbook.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + workbook.readUInt16LE(offset + 28);
    if (workbook.subarray(offset + 30, offset + 30 + nameLength).toString() === target) {
      return inflateRawSync(workbook.subarray(start, start + packed)).toString();
    }
    offset = start + packed;
  }
  throw new Error('Excel fayli topilmadi');
}

test('mahsulot eksporti barcha filtrlangan qatorlarni oladi va tannarxni faqat adminga ko‘rsatadi', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([{ Rate: '12000', Date: '13.12.2026' }]), { status: 200 }));
  t.mock.method(Settings, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  t.mock.method(Reservation, 'find', () => ({ sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } }));
  let pipeline;
  t.mock.method(Product, 'aggregate', value => {
    pipeline = value;
    return { async collation() { return [{ name: 'Atlas', barcode: '1234', width: 2, length: 3, unit: 'dona', stock: 5, reserved: 1, cost: 12100, price: 200, active: true, categoryItem: [{ name: 'Gilam', squareMeterPrice: 200 }] }]; } };
  });
  const run = async role => {
    let file;
    const res = { type() { return this; }, attachment() { return this; }, send(value) { file = value; return this; } };
    await exportProducts({ query: { stock: 'available', type: 'dona' }, user: { role } }, res);
    return { sheet: fileContent(file, 'xl/worksheets/sheet1.xml'), styles: fileContent(file, 'xl/styles.xml') };
  };
  const seller = await run('seller');
  assert.equal(pipeline[0].$match.active, true);
  assert.equal(pipeline[0].$match.unit, 'dona');
  assert.equal(pipeline.some(stage => '$skip' in stage || '$limit' in stage), false);
  assert.deepEqual(pipeline.find(stage => stage.$sort)?.$sort, { categoryMissing: 1, categorySort: 1, name: 1, sizeSort: -1, width: -1, length: -1, _id: 1 });
  assert.match(seller.sheet, /Atlas/);
  assert.doesNotMatch(seller.sheet, /Tan narxi/);
  assert.doesNotMatch(seller.sheet, /Jami tannarx/);
  assert.match(seller.sheet, /<c r="A4" s="7"><v>1<\/v><\/c>/);
  assert.match(seller.styles, /<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"\/>/);
  const admin = await run('admin');
  assert.match(admin.sheet, /Tan narxi \(USD\)/);
  assert.match(admin.sheet, /<c r="N4" s="7"><v>1<\/v><\/c>/);
  assert.match(admin.sheet, /<c r="J5" s="9" t="inlineStr"><is><t>Gilam — jami<\/t><\/is><\/c>/);
  assert.match(admin.sheet, /<c r="M5" s="8"><v>24<\/v><\/c><c r="N5" s="8"><v>5<\/v><\/c>/);
  assert.match(admin.sheet, /<c r="K7" s="9" t="inlineStr"><is><t>Barcha tannarx \(USD\)<\/t><\/is><\/c>/);
  assert.match(admin.sheet, /<c r="N7" s="8"><v>5<\/v><\/c>/);
  assert.doesNotMatch(admin.sheet, /so‘m|Jami sotuv qiymati|1 USD kursi/);
});

test('rulon eksportida uzunlik, rulon soni, o‘lcham belgisi va ustun kengliklari to‘g‘ri', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([{ Rate: '12000', Date: '13.12.2026' }]), { status: 200 }));
  t.mock.method(Settings, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  t.mock.method(Reservation, 'find', () => ({ sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } }));
  t.mock.method(Product, 'aggregate', () => ({ async collation() { return [{ name: 'Atlas', barcode: '1234', width: 3, unit: 'metr', stock: 13, reserved: 2,
    rolls: [{ stock: 7 }, { stock: 6 }, { stock: 0 }], price: 200, active: true, categoryItem: [{ name: 'Uzun nomli kategoriya', meterPrice: 50 }] }]; } }));
  let file;
  await exportProducts({ query: {}, user: { role: 'seller' } }, { type() { return this; }, attachment() { return this; }, send(value) { file = value; } });
  const sheet = fileContent(file, 'xl/worksheets/sheet1.xml');
  const styles = fileContent(file, 'xl/styles.xml');
  assert.match(sheet, /<c r="F4" s="7"><v>3<\/v><\/c><c r="G4" s="7" t="inlineStr"><is><t>×<\/t><\/is><\/c><c r="H4" s="7"><v>13<\/v><\/c>/);
  assert.match(sheet, /<c r="J4" s="7"><v>2<\/v><\/c>/);
  assert.match(sheet, /<col min="1" max="1" width="6"/);
  assert.match(sheet, /<col min="2" max="2" width="28"/);
  assert.match(styles, /<alignment horizontal="center" vertical="center"\/>/);
});

test('kategoriyalar orasida bo‘sh qator, har birida m² va USD jami, oxirida umumiy USD jami bor', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([{ Rate: '12000', Date: '13.12.2026' }]), { status: 200 }));
  t.mock.method(Settings, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  t.mock.method(Reservation, 'find', () => ({ sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } }));
  t.mock.method(Product, 'aggregate', () => ({ async collation() { return [
    { category: 'a', categoryItem: [{ name: 'A' }], name: 'Atlas', width: 2, length: 3, unit: 'dona', stock: 2, reserved: 0, cost: 12100, price: 0 },
    { category: 'b', categoryItem: [{ name: 'B' }], name: 'Buxoro', width: 3, length: 4, unit: 'dona', stock: 1, reserved: 0, cost: 24200, price: 0 },
  ]; } }));
  let file;
  await exportProducts({ query: {}, user: { role: 'admin' } }, { type() { return this; }, attachment() { return this; }, send(value) { file = value; } });
  const sheet = fileContent(file, 'xl/worksheets/sheet1.xml');
  assert.match(sheet, /<row r="5">.*?<c r="J5" s="9" t="inlineStr"><is><t>A — jami<\/t><\/is><\/c>.*?<c r="M5" s="8"><v>12<\/v><\/c><c r="N5" s="8"><v>2<\/v><\/c>/);
  assert.match(sheet, /<row r="6" ht="9" customHeight="1"><\/row><row r="7">/);
  assert.match(sheet, /<row r="8">.*?<c r="J8" s="9" t="inlineStr"><is><t>B — jami<\/t><\/is><\/c>.*?<c r="M8" s="8"><v>12<\/v><\/c><c r="N8" s="8"><v>2<\/v><\/c>/);
  assert.match(sheet, /<c r="K10" s="9" t="inlineStr"><is><t>Barcha tannarx \(USD\)<\/t><\/is><\/c>.*?<c r="N10" s="8"><v>4<\/v><\/c>/);
  assert.match(sheet, /<mergeCell ref="J5:L5"\/><mergeCell ref="J8:L8"\/><mergeCell ref="K10:M10"\/>/);
});

test('mahsulotlar ro‘yxati eksport bilan bir xil kategoriya, nom va o‘lcham tartibidan foydalanadi', async t => {
  let pipeline;
  t.mock.method(Product, 'aggregate', value => {
    pipeline = value;
    return { async collation() { return []; } };
  });
  let result;
  await productPage({ query: {}, user: { role: 'admin' } }, { json(value) { result = value; } });
  assert.deepEqual(result, { items: [], nextPage: null });
  assert.deepEqual(pipeline.find(stage => stage.$sort)?.$sort, { categoryMissing: 1, categorySort: 1, name: 1, sizeSort: -1, width: -1, length: -1, _id: 1 });
});
