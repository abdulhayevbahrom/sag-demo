import { deflateRawSync } from 'node:zlib';

const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const column = index => { let result = ''; for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result; return result; };
const crcTable = Array.from({ length: 256 }, (_, i) => { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(bytes) { let c = -1; for (const byte of bytes) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function zip(files) {
  const chunks = [], directory = []; let offset = 0;
  for (const [name, xml] of Object.entries(files)) {
    const filename = Buffer.from(name), body = Buffer.from(xml), packed = deflateRawSync(body);
    const local = Buffer.alloc(30), central = Buffer.alloc(46), crc = crc32(body);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(filename.length, 26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(body.length, 24); central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42);
    chunks.push(local, filename, packed); directory.push(central, filename); offset += local.length + filename.length + packed.length;
  }
  const centralSize = directory.reduce((sum, part) => sum + part.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...directory, end]);
}

function cell(value, col, row, style = 0) {
  const ref = `${column(col)}${row}`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}" s="${style || 3}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
}
export function receiptWorkbook(documents) {
  const headers = ['№', 'Kategoriya', 'Mahsulot', 'Rangi', 'Eni (m)', 'Belgi', 'Bo‘yi (m)', '1 m² narxi', 'Miqdor', '×', '1 birlik narxi', '=', 'Jami', 'Maydon (m²)'];
  const rows = [headers.map(value => ({ value, style: 3 }))];
  let amountTotal = 0;
  let areaTotal = 0;
  const groups = new Map();
  for (const document of documents) {
    (document.lines ?? []).forEach(line => {
      const row = rows.length + 1;
      const width = Number(line.width) || 0;
      const length = Number(line.length) || 0;
      const quantity = Number(line.quantity) || 0;
      const rate = Number(line.originalCost) || 0;
      const roll = line.unit === 'metr';
      const purchase = document.kind === 'purchase';
      const unit = purchase ? Math.round(width * (roll ? 1 : length) * rate * (roll ? 1000 : 100)) / (roll ? 1000 : 100) : rate;
      const amount = Math.round(unit * quantity * 100) / 100;
      const area = width ? Math.round(width * (roll ? 1 : length) * quantity * 1000) / 1000 : 0;
      const category = line.product?.category?.name || 'Kategoriyasiz';
      const groupKey = JSON.stringify([category, width, roll ? null : length, line.unit]);
      if (!groups.has(groupKey)) groups.set(groupKey, { category, size: roll ? `${width} m (rulon)` : `${width} × ${length}`, unit: roll ? 'm' : 'dona', quantity: 0, area: 0, amount: 0, sourceRows: [] });
      const group = groups.get(groupKey);
      group.quantity += quantity;
      group.area += area;
      group.amount += amount;
      group.sourceRows.push(row);
      amountTotal += amount;
      areaTotal += area;
      const nameStyle = 4 + [...String(line.name || line.product?.name || '')].reduce((sum, char) => sum + char.codePointAt(0), 0) % 5;
      rows.push([
        { value: row - 1, style: 0 },
        { value: line.product?.category?.name || '', style: 0 },
        { value: line.name || line.product?.name || '', style: nameStyle },
        { value: line.product?.color || '', style: 0 },
        { value: width || '', style: 0 },
        { value: roll ? 'лик' : 'х', style: 0 },
        { value: roll ? '' : length || '', style: 0 },
        { value: rate, style: 0 },
        { value: quantity, style: 0 },
        { value: 'х', style: 0 },
        { formula: purchase ? roll ? `ROUND(E${row}*H${row},3)` : `ROUND(E${row}*G${row}*H${row},2)` : `H${row}`, value: unit, style: 0 },
        { value: '   =', style: 0 },
        { formula: `ROUND(I${row}*K${row},2)`, value: amount, style: 0 },
        { formula: width ? roll ? `E${row}*I${row}` : `E${row}*G${row}*I${row}` : null, value: width ? area : '', style: 0 },
      ]);
    });
  }
  const last = rows.length;
  rows.push([...Array.from({ length: 12 }, () => ({ value: '', style: 0 })),
    { formula: last >= 2 ? `SUM(M2:M${last})` : null, value: Math.round(amountTotal * 100) / 100, style: 9 },
    { formula: last >= 2 ? `SUM(N2:N${last})` : null, value: Math.round(areaTotal * 1000) / 1000, style: 9 }]);
  for (let index = 0; index < 5; index++) rows.push([]);
  rows.push([{ value: 'Kategoriya va o‘lcham bo‘yicha jami', style: 1 }]);
  rows.push(['Kategoriya', 'O‘lchami', 'Miqdori', 'Birlik', 'Jami m²', 'Jami narx'].map(value => ({ value, style: 3 })));
  for (const group of [...groups.values()].sort((a, b) => a.category.localeCompare(b.category, 'uz') || a.size.localeCompare(b.size, 'uz', { numeric: true }))) {
    rows.push([
      { value: group.category, style: 0 }, { value: group.size, style: 0 },
      { formula: group.sourceRows.map(row => `I${row}`).join('+') || null, value: Math.round(group.quantity * 1000) / 1000, style: 0 },
      { value: group.unit, style: 0 },
      { formula: group.sourceRows.map(row => `N${row}`).join('+') || null, value: Math.round(group.area * 1000) / 1000, style: 0 },
      { formula: group.sourceRows.map(row => `M${row}`).join('+') || null, value: Math.round(group.amount * 100) / 100, style: 0 },
    ]);
  }
  return receiptSampleWorkbook(rows);
}

function receiptSampleWorkbook(rows) {
  const widths = [8, 22, 28, 18, 12, 8, 12, 16, 13, 6, 18, 6, 18, 18];
  const sheetRows = rows.map((cells, index) => `<row r="${index + 1}">${cells.map((entry, col) => {
    const ref = `${column(col)}${index + 1}`;
    const style = entry.style === 0 && index > 0 ? ([5, 9, 11].includes(col) ? 10 : [0, 4, 6, 7, 8, 10, 12, 13].includes(col) ? 11 : 0) : entry.style;
    if (entry.formula) return `<c r="${ref}" s="${style}"><f>${escape(entry.formula)}</f><v>${entry.value}</v></c>`;
    if (typeof entry.value === 'number' && Number.isFinite(entry.value)) return `<c r="${ref}" s="${style}"><v>${entry.value}</v></c>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${escape(entry.value)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
  const palette = ['FF5B2877', 'FF25613F', 'FF92502A', 'FF2F6093', 'FF8A3C69'];
  const fonts = ['<font><sz val="10"/><name val="Arial"/></font>', '<font><b/><sz val="13"/><name val="Arial"/><color rgb="FF3D254B"/></font>', '<font><sz val="10"/><name val="Arial"/><color rgb="FF665A6D"/></font>', '<font><b/><sz val="10"/><name val="Arial"/></font>', ...palette.map(color => `<font><b/><sz val="10"/><name val="Arial"/><color rgb="${color}"/></font>`), '<font><b/><sz val="10"/><name val="Arial"/></font>'];
  const xfs = [0, 1, 2, 3, ...Array.from({ length: 5 }, (_, i) => i + 4), 9, 0, 0].map((fontId, i) => {
    const align = i === 3 || (i >= 4 && i <= 8) || i === 10 ? 'center' : i === 9 || i === 11 ? 'right' : 'left';
    return `<xf numFmtId="${i === 9 ? 2 : 0}" fontId="${fontId}" fillId="${i === 3 ? 2 : 0}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center"/></xf>`;
  }).join('');
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5F1F8"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="hair"/><right style="hair"/><top style="hair"/><bottom style="hair"/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${xfs}</cellXfs></styleSheet>`;
  return zip({ '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`, '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`, 'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Kirimlar" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`, 'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`, 'xl/styles.xml': styles, 'xl/worksheets/sheet1.xml': sheet });
}

export function styledWorkbook(rows, widths, sheetName, { naturalNumbers = false, centerColumns = [] } = {}) {
  const sheetRows = rows.map((row, index) => { const { values, style = 0 } = row; return `<row r="${index + 1}"${values.length ? '' : ' ht="9" customHeight="1"'}>${values.map((value, col) => value == null && (col === 2 || col === 3 || col === 4 || col === 5) ? '' : cell(value, col, index + 1, row.meta ? (col === 0 || col === 6 ? 6 : 0) : row.rightLabel?.from === col ? 9 : style === 0 && centerColumns.includes(col) ? 7 : style)).join('')}</row>`; }).join('');
  const merges = rows.flatMap((row, index) => row.merge ? [`<mergeCell ref="A${index + 1}:L${index + 1}"/>`] : row.meta ? [`<mergeCell ref="B${index + 1}:F${index + 1}"/>`, `<mergeCell ref="H${index + 1}:L${index + 1}"/>`] : row.rightLabel ? [`<mergeCell ref="${column(row.rightLabel.from)}${index + 1}:${column(row.rightLabel.to)}${index + 1}"/>`] : []);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>`;
  const numberFormat = naturalNumbers ? 0 : 4;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF5B2877"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5B2877"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDE1F4"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="${numberFormat}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="${numberFormat}" fontId="2" fillId="3" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0"/><xf numFmtId="${numberFormat}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="${numberFormat}" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf></cellXfs></styleSheet>`;
  return zip({ '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`, '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`, 'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`, 'xl/styles.xml': styles, 'xl/worksheets/sheet1.xml': sheet });
}
