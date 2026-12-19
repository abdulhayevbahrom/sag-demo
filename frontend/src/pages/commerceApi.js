import { api } from '../api.js';

const get = (build, path, tags) => build.query({
  query: (params) => params && Object.keys(params).length ? { url: path, params } : path,
  providesTags: tags,
});
const post = (build, path, tags, method = 'POST') => build.mutation({
  query: (input) => typeof path === 'function'
    ? { url: path(input.id), method, body: input.body }
    : { url: path, method, body: input },
  invalidatesTags: (_result, error) => error ? [] : tags,
});
const dashboard = ['Reports', 'Dashboard', 'Audit'];
const stock = ['Products', 'Stock', ...dashboard];
const sale = ['Sales', 'Debts', 'Products', 'Stock', 'Customers', 'Reservations', 'Cash', 'Payroll', ...dashboard];

export const commerceApi = api.injectEndpoints({
  endpoints: (build) => ({
    products: get(build, 'products', ['Products']),
    productsPage: build.infiniteQuery({
      query: ({ queryArg, pageParam }) => ({ url: 'products/page', params: { ...queryArg, page: pageParam } }),
      infiniteQueryOptions: {
        initialPageParam: 1,
        getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
      },
      providesTags: ['Products', 'Campaigns'],
    }),
    addProduct: post(build, 'products', stock),
    editProduct: post(build, (id) => `products/${id}`, stock, 'PATCH'),
    addPromotionPiece: post(build, (id) => `products/${id}/promotion-piece`, [...stock, 'Campaigns']),
    movements: get(build, 'stock/movements', ['Stock']),
    productRolls: build.query({ query: (id) => `products/${id}/rolls`, providesTags: ['Products', 'Stock'] }),
    rollMovements: build.query({ query: ({ id, roll }) => `products/${id}/rolls/${roll}/movements`, providesTags: ['Stock'] }),
    counts: get(build, 'stock/counts', ['Stock']),
    addCount: post(build, 'stock/counts', ['Stock', 'Audit']),
    approveCount: post(build, (id) => `stock/counts/${id}/approve`, stock),
    cancelCount: post(build, (id) => `stock/counts/${id}/cancel`, ['Stock', 'Audit']),
    reservations: get(build, 'reservations', ['Reservations']),
    addReservation: post(build, 'reservations', ['Reservations', 'Products', 'Cash', ...dashboard]),
    editReservation: post(build, (id) => `reservations/${id}`, ['Reservations', 'Products', 'Stock', 'Dashboard', 'Reports', 'Audit'], 'PATCH'),
    refundReservation: post(build, (id) => `reservations/${id}/deposit-refund`, ['Reservations', 'Cash', ...dashboard]),
    cancelReservation: post(build, (id) => `reservations/${id}/cancel`, ['Reservations', 'Products', 'Audit']),
    customers: get(build, 'customers', ['Customers']),
    customersPage: get(build, 'customers/page', ['Customers']),
    organizations: get(build, 'organizations', ['Organizations']),
    addOrganization: post(build, 'organizations', ['Organizations', 'Audit']),
    addCustomer: post(build, 'customers', ['Customers', 'Audit']),
    editCustomer: post(build, (id) => `customers/${id}`, ['Customers', 'Sales', 'Debts', 'Reservations', 'Audit'], 'PATCH'),
    deleteCustomer: post(build, (id) => `customers/${id}`, ['Customers', 'Sales', 'Debts', 'Reservations', 'Audit'], 'DELETE'),
    customerBonuses: build.query({ query: (id) => `customers/${id}/bonuses`, providesTags: ['Customers'] }),
    campaigns: get(build, 'campaigns', ['Campaigns', 'Products']),
    addCampaign: post(build, 'campaigns', ['Campaigns', 'Products', 'Audit']),
    editCampaign: post(build, (id) => `campaigns/${id}`, ['Campaigns', 'Products', 'Audit'], 'PATCH'),
    sales: get(build, 'sales', ['Sales']),
    salesPage: get(build, 'sales/page', ['Sales']),
    soldItemsPage: get(build, 'sales/items/page', ['Sales', 'Products']),
    soldProducts: get(build, 'sales/products-summary', ['Sales']),
    salePayments: build.query({ query: (id) => `sales/${id}/payments`, providesTags: ['Sales', 'Debts', 'Cash'] }),
    saleReturns: build.query({ query: (id) => `sales/${id}/returns`, providesTags: ['Sales'] }),
    addSale: post(build, 'sales', sale),
    returnSale: post(build, (id) => `sales/${id}/returns`, sale),
    debts: get(build, 'debts', ['Debts']),
    debtsPage: get(build, 'debts/page', ['Debts']),
    debtPayments: build.query({ query: (id) => `debts/${id}/payments`, providesTags: ['Debts', 'Sales', 'Cash'] }),
    debtPayment: post(build, (id) => `debts/${id}/payments`, ['Debts', 'Sales', 'Cash', ...dashboard]),
    expenses: get(build, 'expenses', ['Expenses']),
    addExpense: post(build, 'expenses', ['Expenses', 'Cash', ...dashboard]),
    editExpense: post(build, (id) => `expenses/${id}`, ['Expenses', 'Cash', ...dashboard], 'PATCH'),
    deleteExpense: post(build, (id) => `expenses/${id}`, ['Expenses', 'Cash', ...dashboard], 'DELETE'),
  }),
});

export const {
  useProductsQuery, useProductsPageInfiniteQuery, useAddProductMutation, useEditProductMutation, useAddPromotionPieceMutation,
  useMovementsQuery, useProductRollsQuery, useRollMovementsQuery, useCountsQuery, useAddCountMutation, useApproveCountMutation, useCancelCountMutation,
  useReservationsQuery, useAddReservationMutation, useEditReservationMutation, useCancelReservationMutation, useRefundReservationMutation,
  useCustomersQuery, useCustomersPageQuery, useAddCustomerMutation, useEditCustomerMutation, useDeleteCustomerMutation, useCustomerBonusesQuery,
  useOrganizationsQuery, useAddOrganizationMutation,
  useCampaignsQuery, useAddCampaignMutation, useEditCampaignMutation,
  useSalesQuery, useSalesPageQuery, useSoldItemsPageQuery, useSoldProductsQuery, useSalePaymentsQuery, useSaleReturnsQuery, useAddSaleMutation, useReturnSaleMutation, useDebtsQuery, useDebtsPageQuery, useDebtPaymentsQuery, useDebtPaymentMutation,
  useExpensesQuery, useAddExpenseMutation, useEditExpenseMutation, useDeleteExpenseMutation,
} = commerceApi;
