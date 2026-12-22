import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { clearSession } from './auth';

export const tagTypes = [
  'Products', 'Stock', 'Reservations', 'Customers', 'Campaigns', 'Sales', 'Debts', 'Payables', 'Suppliers', 'Procurement', 'MoneyAccounts',
  'Cash', 'Expenses', 'Dashboard', 'Employees', 'Payroll', 'Attendance', 'Reports', 'Audit', 'Settings', 'Prices', 'Catalog', 'Reminders',
];
export function requestKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto?.getRandomValues(new Uint8Array(16));
  if (bytes) return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export const apiBase = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

const rawQuery = fetchBaseQuery({
  baseUrl: apiBase,
  prepareHeaders(headers, { getState }) {
    const token = getState().auth.token;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

export const api = createApi({
  reducerPath: 'sagApi',
  tagTypes,
  baseQuery: async (args, context, options) => {
    const token = context.getState().auth.token;
    const result = await rawQuery(args, context, options);
    if ((result.error?.status === 401 || result.error?.status === 403 && String(result.error?.data?.message ?? '').startsWith('Dasturga kirish vaqti'))
      && token && context.getState().auth.token === token) {
      context.dispatch(clearSession());
      context.dispatch(api.util.resetApiState());
    }
    return result;
  },
  endpoints: build => ({
    login: build.mutation({
      query: body => ({ url: 'auth/login', method: 'POST', body }),
    }),
    register: build.mutation({ query: body => ({ url: 'auth/register', method: 'POST', body }) }),
    logout: build.mutation({ query: () => ({ url: 'auth/logout', method: 'POST' }) }),
    me: build.query({ query: () => 'auth/me' }),
    employees: build.query({ query: () => 'employees', providesTags: ['Employees'] }),
    attendance: build.query({ query: month => ({ url: 'attendance', params: { month } }), providesTags: ['Attendance'] }),
    setAttendance: build.mutation({ query: ({ employee, date, value }) => ({ url: `attendance/${employee}/${date}`, method: 'PUT', body: { value } }), invalidatesTags: (_result, error) => error ? [] : ['Attendance', 'Audit'] }),
    clearAttendance: build.mutation({ query: ({ employee, date }) => ({ url: `attendance/${employee}/${date}`, method: 'DELETE' }), invalidatesTags: (_result, error) => error ? [] : ['Attendance', 'Audit'] }),
    saveEmployee: build.mutation({
      query: ({ id, ...body }) => ({
        url: id ? `employees/${id}` : 'employees',
        method: id ? 'PATCH' : 'POST',
        body,
      }),
      invalidatesTags: (_result, error) => error ? [] : ['Employees', 'Payroll', 'Reports', 'Dashboard', 'Audit'],
    }),
    report: build.query({
      query: params => ({ url: 'reports', params }),
      providesTags: ['Reports', 'Dashboard', 'Sales', 'Debts', 'Stock', 'Expenses', 'Cash'],
    }),
    payroll: build.query({
      query: month => ({ url: 'payroll', params: { month } }),
      providesTags: ['Payroll'],
    }),
    payrollHistory: build.query({
      query: employee => `payroll/${employee}/history`,
      providesTags: ['Payroll'],
    }),
    paySalary: build.mutation({
      query: ({ employee, key, ...body }) => ({
        url: `payroll/${employee}/payments`, method: 'POST', body, headers: { 'Idempotency-Key': key },
      }),
      invalidatesTags: (_result, error) => error ? [] : ['Payroll', 'Reports', 'Dashboard', 'Audit'],
    }),
    editSalaryPayment: build.mutation({
      query: ({ employee, payment, ...body }) => ({ url: `payroll/${employee}/payments/${payment}`, method: 'PATCH', body }),
      invalidatesTags: (_result, error) => error ? [] : ['Payroll', 'Reports', 'Dashboard', 'Audit'],
    }),
    deleteSalaryPayment: build.mutation({
      query: ({ employee, payment }) => ({ url: `payroll/${employee}/payments/${payment}`, method: 'DELETE' }),
      invalidatesTags: (_result, error) => error ? [] : ['Payroll', 'Reports', 'Dashboard', 'Audit'],
    }),
    addPayrollAdjustment: build.mutation({
      query: ({ employee, ...body }) => ({ url: `payroll/${employee}/adjustments`, method: 'POST', body }),
      invalidatesTags: (_result, error) => error ? [] : ['Payroll', 'Reports', 'Dashboard', 'Audit'],
    }),
    audit: build.query({ query: ({ page = 1, search = '', action = 'all', employee = '', from = '', to = '' } = {}) => {
      const params = new URLSearchParams({ page: String(page) });
      if (search) params.set('search', search);
      if (action !== 'all') params.set('action', action);
      if (employee) params.set('employee', employee);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      return `audit?${params}`;
    }, providesTags: ['Audit'] }),
    reminders: build.query({ query: () => 'reminders', providesTags: ['Reminders'] }),
    addReminder: build.mutation({ query: body => ({ url: 'reminders', method: 'POST', body }), invalidatesTags: ['Reminders'] }),
    updateReminder: build.mutation({
      query: ({ id, ...body }) => ({ url: `reminders/${id}`, method: 'PATCH', body }),
      async onQueryStarted({ id, ...body }, { dispatch, queryFulfilled }) {
        const patch = dispatch(api.util.updateQueryData('reminders', undefined, draft => {
          const reminder = draft.find(item => item._id === id);
          if (reminder) Object.assign(reminder, body);
        }));
        try { await queryFulfilled; } catch { patch.undo(); }
      },
      invalidatesTags: ['Reminders'],
    }),
    deleteReminder: build.mutation({ query: id => ({ url: `reminders/${id}`, method: 'DELETE' }), invalidatesTags: ['Reminders'] }),
    settings: build.query({ query: () => 'settings', providesTags: ['Settings'] }),
    receiptSettings: build.query({ query: () => 'receipt-settings', providesTags: ['Settings'] }),
    saveSettings: build.mutation({
      query: body => ({ url: 'settings', method: 'PATCH', body }),
      invalidatesTags: (_result, error) => error ? [] : ['Settings', 'Audit'],
    }),
  }),
});

export const {
  useLoginMutation, useRegisterMutation, useMeQuery, useEmployeesQuery, useAttendanceQuery, useSetAttendanceMutation, useClearAttendanceMutation, useSaveEmployeeMutation, useReportQuery,
  usePayrollQuery, usePayrollHistoryQuery, usePaySalaryMutation, useEditSalaryPaymentMutation, useDeleteSalaryPaymentMutation, useAddPayrollAdjustmentMutation, useAuditQuery, useSettingsQuery, useSaveSettingsMutation,
  useReceiptSettingsQuery, useRemindersQuery, useAddReminderMutation, useUpdateReminderMutation, useDeleteReminderMutation,
} = api;

export async function downloadApi(path, token, fallbackName) {
  const response = await fetch(`${apiBase}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message || 'Faylni yuklab bo‘lmadi.');
  }
  const href = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1];
  link.href = href;
  link.download = filename || fallbackName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
