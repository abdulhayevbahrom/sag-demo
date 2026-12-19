import { fail, safeMoney } from '../utils/commerce.js';

export function appendUnpaidPurchase(supplier, amount) {
  if (supplier.openingBalance < 0 || supplier.totalPayments !== 0 || supplier.advance !== 0) return null;
  return {
    balance: safeMoney(supplier.balance + amount),
    outstanding: safeMoney(supplier.outstanding + amount),
    totalPurchases: safeMoney(supplier.totalPurchases + amount),
  };
}

// A single supplier is locked by the caller. Settlement is rebuilt from posted
// documents and payments so advances always have an identifiable origin.
export function calculateSettlement(openingBalance, documents, payments) {
  const obligations = [
    ...(openingBalance > 0 ? [{ key: 'opening', total: openingBalance, settled: 0 }] : []),
    ...documents.map(doc => ({ key: String(doc._id), total: doc.total, settled: 0 })),
  ];
  const credits = [
    ...(openingBalance < 0 ? [{ key: 'opening', amount: -openingBalance, preferredAllocations: [] }] : []),
    ...payments.map(payment => ({ ...payment, key: String(payment._id) })),
  ].map(credit => ({ ...credit, remaining: credit.amount, allocations: [] }));
  const byId = new Map(obligations.map(obligation => [obligation.key, obligation]));
  function apply(credit, obligation, limit = credit.remaining) {
    const amount = Math.min(credit.remaining, obligation.total - obligation.settled, limit);
    if (amount <= 0) return;
    obligation.settled += amount;
    credit.remaining -= amount;
    const existing = credit.allocations.find(entry => obligation.key === 'opening' ? entry.opening : entry.document === obligation.key);
    if (existing) existing.amount += amount;
    else credit.allocations.push({ ...(obligation.key === 'opening' ? { opening: true } : { document: obligation.key }), amount });
  }
  // Preserve explicitly selected purchases before distributing remaining credit.
  for (const credit of credits) for (const target of credit.preferredAllocations ?? []) {
    const obligation = byId.get(String(target.document));
    if (obligation) apply(credit, obligation, target.amount);
  }
  for (const credit of credits) for (const obligation of obligations) apply(credit, obligation);
  const totalPurchases = safeMoney(documents.reduce((sum, doc) => sum + doc.total, 0));
  const totalPayments = safeMoney(payments.reduce((sum, payment) => sum + payment.amount, 0));
  const outstanding = safeMoney(obligations.reduce((sum, doc) => sum + doc.total - doc.settled, 0));
  const advance = safeMoney(credits.reduce((sum, credit) => sum + credit.remaining, 0));
  const balance = openingBalance + totalPurchases - totalPayments;
  if (!Number.isSafeInteger(balance) || balance !== outstanding - advance) fail(409, 'Yetkazib beruvchi hisobi mos kelmadi.');
  return { obligations, credits, totalPurchases, totalPayments, outstanding, advance, balance };
}
