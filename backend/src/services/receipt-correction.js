const roundQty = value => Math.round(value * 1000) / 1000;

export function canCorrectReceiptQuantity({ newQuantity, delta, currentStock, reserved, later, rollId, rollStock, rollReserved = 0 }) {
  const stock = roundQty(currentStock + delta);
  if (stock < reserved || stock < 0 || stock > 1_000_000) return false;
  let rollBalance = newQuantity;
  for (const movement of later) {
    const shifted = roundQty(movement.stockAfter + delta);
    if (shifted < 0 || shifted > 1_000_000) return false;
    if (rollId && String(movement.roll) === String(rollId)) {
      rollBalance = roundQty(rollBalance + movement.quantity);
      if (rollBalance < 0) return false;
    }
  }
  return !rollId || rollStock != null && roundQty(rollStock + delta) >= rollReserved && roundQty(rollStock + delta) >= 0;
}
