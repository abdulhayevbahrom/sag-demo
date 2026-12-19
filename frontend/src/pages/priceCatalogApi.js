import { api } from '../api.js';

export const priceCatalogApi = api.injectEndpoints({ endpoints: build => ({
  priceCatalog: build.query({ query: () => 'prices', providesTags: ['Prices'] }),
  createPriceCatalogItem: build.mutation({ query: body => ({ url: 'prices', method: 'POST', body }), invalidatesTags: ['Prices', 'Products', 'Audit'] }),
  updatePriceCatalogItem: build.mutation({ query: ({ id, body }) => ({ url: `prices/${id}`, method: 'PATCH', body }), invalidatesTags: ['Prices', 'Products', 'Audit'] }),
  deletePriceCatalogItem: build.mutation({ query: id => ({ url: `prices/${id}`, method: 'DELETE' }), invalidatesTags: ['Prices', 'Audit'] }),
}) });

export const { usePriceCatalogQuery, useCreatePriceCatalogItemMutation, useUpdatePriceCatalogItemMutation, useDeletePriceCatalogItemMutation } = priceCatalogApi;
