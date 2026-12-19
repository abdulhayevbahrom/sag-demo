import { api } from '../api.js';

export const catalogApi = api.injectEndpoints({
  endpoints: build => ({
    catalogItems: build.query({ query: () => 'catalog', providesTags: ['Catalog'] }),
    createCatalogItem: build.mutation({ query: body => ({ url: 'catalog', method: 'POST', body }), invalidatesTags: ['Catalog'] }),
    updateCatalogItem: build.mutation({ query: ({ id, body }) => ({ url: `catalog/${id}`, method: 'PATCH', body }), invalidatesTags: ['Catalog'] }),
    deleteCatalogItem: build.mutation({ query: id => ({ url: `catalog/${id}`, method: 'DELETE' }), invalidatesTags: ['Catalog'] }),
  }),
});

export const { useCatalogItemsQuery, useCreateCatalogItemMutation, useUpdateCatalogItemMutation, useDeleteCatalogItemMutation } = catalogApi;
