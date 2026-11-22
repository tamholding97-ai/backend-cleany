import { apiBlob, apiFetch } from "@/lib/api-client";

// Cleany Shop (the Dashboard API: dashboard-api/src/modules/shop): products & stock, delivery & drivers, shop orders.
export const shopService = {
  // The shops (C170): Cleany's own and partner shops, each run by a company
  stores: () => apiFetch("/api/v1/shop/stores"),
  createStore: (body) => apiFetch("/api/v1/shop/stores", { method: "POST", body }),
  saveStore: ({ key, ...body }) => apiFetch(`/api/v1/shop/stores/${key}`, { method: "PATCH", body }),
  removeStore: (key) => apiFetch(`/api/v1/shop/stores/${key}`, { method: "DELETE" }),
  storeCompanies: () => apiFetch("/api/v1/shop/store-companies"),

  categories: () => apiFetch("/api/v1/shop/categories"),
  saveCategory: ({ key, ...body }) => apiFetch(`/api/v1/shop/categories/${key}`, { method: "PATCH", body }),
  // { stock: all | low | out | inactive, category, q, page, pageSize } -> { items, total, page, pageSize, counts }
  products: (query) => apiFetch("/api/v1/shop/products", { query }),
  product: (id) => apiFetch(`/api/v1/shop/products/${id}`),
  createProduct: (body) => apiFetch("/api/v1/shop/products", { method: "POST", body }),
  saveProduct: ({ id, ...body }) => apiFetch(`/api/v1/shop/products/${id}`, { method: "PATCH", body }),
  removeProduct: (id) => apiFetch(`/api/v1/shop/products/${id}`, { method: "DELETE" }),
  // { reason: count | received | damaged, qty, note }
  moveStock: ({ id, ...body }) => apiFetch(`/api/v1/shop/products/${id}/stock`, { method: "POST", body }),

  // A shop's delivery settings (store: its key; none: Cleany's)
  settings: (store) => apiFetch("/api/v1/shop/settings", { query: { store } }),
  saveSettings: ({ store, ...body }) => apiFetch("/api/v1/shop/settings", { method: "PUT", body, query: { store } }),
  drivers: () => apiFetch("/api/v1/shop/drivers"),
  createDriver: (body) => apiFetch("/api/v1/shop/drivers", { method: "POST", body }),
  saveDriver: ({ id, ...body }) => apiFetch(`/api/v1/shop/drivers/${id}`, { method: "PATCH", body }),
  removeDriver: (id) => apiFetch(`/api/v1/shop/drivers/${id}`, { method: "DELETE" }),

  // { tab: to_accept | to_pack | to_send | out | delivered | cancelled | all, day, slot, q, memberId, page, pageSize }
  orders: (query) => apiFetch("/api/v1/shop/orders", { query }),
  order: (id) => apiFetch(`/api/v1/shop/orders/${id}`),
  // { status: confirmed (accept) | packed | out_for_delivery | delivered, driverId?, collected?, note? }
  step: ({ id, ...body }) => apiFetch(`/api/v1/shop/orders/${id}/status`, { method: "POST", body }),
  cancel: ({ id, reason }) => apiFetch(`/api/v1/shop/orders/${id}/cancel`, { method: "POST", body: { reason } }),
  // A photo taken when the order was delivered (its `url`), as a Blob
  file: (url) => apiBlob(url),
};
