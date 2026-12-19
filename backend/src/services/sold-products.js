const round = value => Math.round((value + Number.EPSILON) * 1000) / 1000;

export function summarizeSoldProducts(sales) {
  const groups = new Map();
  for (const sale of sales) {
    for (const line of sale.lines ?? []) {
      const quantity = Math.max(0, Number(line.quantity || 0) - Number(line.returnedQuantity || 0));
      if (!quantity) continue;
      const name = String(line.name || 'Nomsiz gilam').trim();
      const category = line.product?.category?.name || '';
      const unit = line.unit || 'dona';
      const width = Number(line.width || 0);
      const length = unit === 'metr' ? null : Number(line.length || 0);
      const key = JSON.stringify([category, name.toLocaleLowerCase('uz'), unit, width, length]);
      const area = Number(line.areaQuantity) > 0 && Number(line.quantity) > 0
        ? Number(line.areaQuantity) * quantity / Number(line.quantity)
        : width * (unit === 'metr' ? quantity : Number(length) * quantity);
      if (!groups.has(key)) groups.set(key, { category, name, unit, width: width || null, length: length || null, quantity: 0, area: 0, saleIds: new Set() });
      const item = groups.get(key);
      item.quantity += quantity;
      item.area += Number.isFinite(area) ? area : 0;
      item.saleIds.add(String(sale._id));
    }
  }
  return [...groups.values()].map(({ saleIds, ...item }) => ({ ...item, quantity: round(item.quantity), area: round(item.area), salesCount: saleIds.size }))
    .sort((a, b) => b.area - a.area || b.quantity - a.quantity || a.name.localeCompare(b.name, 'uz'));
}
