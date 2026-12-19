import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { receiptWorkbook } from '../src/services/receipt-excel.js';

function worksheet(workbook) {
  let offset = 0;
  while (offset < workbook.length && workbook.readUInt32LE(offset) === 0x04034b50) {
    const packed = workbook.readUInt32LE(offset + 18);
    const nameLength = workbook.readUInt16LE(offset + 26);
    const extraLength = workbook.readUInt16LE(offset + 28);
    const name = workbook.subarray(offset + 30, offset + 30 + nameLength).toString();
    const start = offset + 30 + nameLength + extraLength;
    if (name === 'xl/worksheets/sheet1.xml') return inflateRawSync(workbook.subarray(start, start + packed)).toString();
    offset = start + packed;
  }
  throw new Error('Excel jadvali topilmadi');
}

test('kirim Excelida tartib raqami, rang va kategoriya-o‘lcham jamlanmasi bor', () => {
  const lines = [
    ['qora', 3], ['seriy', 4], ['qizil', 5],
  ].map(([color, quantity]) => ({ name: `3x4 ${color}`, product: { color, category: { name: 'Prada' } }, width: 3, length: 4, unit: 'dona', quantity, originalCost: 10 }));
  const xml = worksheet(receiptWorkbook([{ kind: 'purchase', lines }]));
  assert.match(xml, /<c r="A2"[^>]*><v>1<\/v><\/c>/);
  assert.match(xml, /<c r="A4"[^>]*><v>3<\/v><\/c>/);
  assert.match(xml, /<c r="D2"[^>]*>.*?qora.*?<\/c>/);
  assert.match(xml, /<f>SUM\(M2:M4\)<\/f>/);
  for (let row = 6; row <= 10; row++) assert.match(xml, new RegExp(`<row r="${row}"><\\/row>`));
  assert.match(xml, /Kategoriya va o‘lcham bo‘yicha jami/);
  assert.match(xml, /<f>I2\+I3\+I4<\/f><v>12<\/v>/);
  assert.match(xml, /Jami m²/);
  assert.match(xml, /Jami narx/);
  assert.match(xml, /<f>N2\+N3\+N4<\/f><v>144<\/v>/);
  assert.match(xml, /<f>M2\+M3\+M4<\/f><v>1440<\/v>/);
});

test('rulonlar eni bo‘yicha metrda jamlanadi', () => {
  const lines = [20, 15].map(quantity => ({ name: 'Rulon', product: { category: { name: 'Kardinal' } }, width: 3.5, unit: 'metr', quantity, originalCost: 10 }));
  const xml = worksheet(receiptWorkbook([{ kind: 'purchase', lines }]));
  assert.match(xml, /3\.5 m \(rulon\)/);
  assert.match(xml, /<f>I2\+I3<\/f><v>35<\/v>/);
  assert.match(xml, /<f>N2\+N3<\/f><v>122\.5<\/v>/);
  assert.match(xml, /<f>M2\+M3<\/f><v>1225<\/v>/);
});
