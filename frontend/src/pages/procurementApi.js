import { api } from '../api.js';
const tags = ['Suppliers', 'Procurement', 'Payables', 'MoneyAccounts', 'Products', 'Stock', 'Cash', 'Reports', 'Dashboard', 'Audit'];
const query = (build, url, providesTags) => build.query({ query: params => ({ url, params }), providesTags });
const detail = (build, url, providesTags) => build.query({ query: id => `${url}/${id}`, providesTags });
const mutation = (build, url, method = 'POST') => build.mutation({
  query: input => ({ url: typeof url === 'function' ? url(input.id) : url, method, body: typeof url === 'function' ? input.body : input }),
  invalidatesTags: (_result, error) => error ? [] : tags,
});
const base = 'procurement';
export const procurementApi = api.injectEndpoints({ endpoints: build => ({
  suppliers: query(build, `${base}/suppliers`, ['Suppliers']),
  supplierOptions: query(build, `${base}/suppliers/options`, ['Suppliers']),
  supplierDetail: detail(build, `${base}/suppliers`, ['Suppliers', 'Procurement']),
  supplierStatement: build.query({ query: ({ id, page, kind, from, to, search, status, paymentStatus }) => ({ url: `${base}/suppliers/${id}/statement`, params: { page, kind, from, to, search, status, paymentStatus } }), providesTags: ['Suppliers', 'Procurement'] }),
  createSupplier: mutation(build, `${base}/suppliers`),
  updateSupplier: mutation(build, id => `${base}/suppliers/${id}`, 'PATCH'),
  receiptDocuments: query(build, `${base}/receipts`, ['Procurement']),
  receiptProducts: query(build, `${base}/receipts/products`, ['Procurement']),
  exchangeRate: query(build, 'exchange-rate', ['Settings']),
  receiptDocument: detail(build, `${base}/receipts`, ['Procurement', 'Suppliers']),
  createReceiptDocument: mutation(build, `${base}/receipts`),
  updateReceiptDocument: mutation(build, id => `${base}/receipts/${id}`, 'PATCH'),
  cancelReceiptDocument: mutation(build, id => `${base}/receipts/${id}/cancel`),
  supplierPayments: query(build, `${base}/payments`, ['Suppliers', 'Procurement']),
  createSupplierPayment: mutation(build, `${base}/payments`),
  reverseSupplierPayment: mutation(build, id => `${base}/payments/${id}/reverse`),
  updateSupplierPayment: mutation(build, id => `${base}/payments/${id}`, 'PATCH'),
  deleteSupplierPayment: mutation(build, id => `${base}/payments/${id}`, 'DELETE'),
  moneyAccounts: query(build, `${base}/accounts`, ['MoneyAccounts']),
  createMoneyAccount: mutation(build, `${base}/accounts`),
  fundMoneyAccount: mutation(build, id => `${base}/accounts/${id}/fund`),
  moneyAccountEntries: build.query({ query: ({ id, page }) => ({ url: `${base}/accounts/${id}/entries`, params: { page } }), providesTags: ['MoneyAccounts'] }),
  legacyReceipts: query(build, `${base}/legacy`, ['Procurement']),
  importLegacyReceipt: mutation(build, id => `${base}/legacy/${id}/import`),
}) });
export const {
  useSuppliersQuery, useSupplierOptionsQuery, useSupplierDetailQuery, useSupplierStatementQuery, useCreateSupplierMutation, useUpdateSupplierMutation,
  useReceiptDocumentsQuery, useReceiptProductsQuery, useReceiptDocumentQuery, useCreateReceiptDocumentMutation, useUpdateReceiptDocumentMutation, useCancelReceiptDocumentMutation,
  useExchangeRateQuery,
  useSupplierPaymentsQuery, useCreateSupplierPaymentMutation, useReverseSupplierPaymentMutation, useUpdateSupplierPaymentMutation, useDeleteSupplierPaymentMutation,
  useMoneyAccountsQuery, useCreateMoneyAccountMutation, useFundMoneyAccountMutation, useMoneyAccountEntriesQuery,
  useLegacyReceiptsQuery, useImportLegacyReceiptMutation,
} = procurementApi;
