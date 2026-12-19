const roundCents = value => Math.round((value + Number.EPSILON) * 100) / 100;

export function receiptPricing(areaPerUnit, quantity, squareMeterPrice, exchangeRate = 1) {
  const unitPrice = roundCents(areaPerUnit * squareMeterPrice);
  const originalTotal = roundCents(unitPrice * quantity);
  return { unitPrice, originalTotal, total: Math.round(originalTotal * exchangeRate) };
}
