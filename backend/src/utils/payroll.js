export function payrollBalance(total, paid, carryIn = 0) {
  return {
    advanceUsed: Math.min(carryIn, Math.max(0, total - paid)),
    remaining: Math.max(0, total - paid - carryIn),
    overpaid: Math.max(0, paid + carryIn - total)
  };
}
