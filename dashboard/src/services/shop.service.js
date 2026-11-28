import { apiBlob, apiDownload, apiFetch } from "@/lib/api-client";
import { attachmentsService, savePicture } from "@/services/attachments.service";

// Cleany Shop (the Dashboard API: dashboard-api/src/modules/shop): products & stock, delivery & drivers, shop orders.
export const shopService = {
  // The shops (C170): Cleany's own and partner shops, each run by a company
  stores: () => apiFetch("/api/v1/shop/stores"),
  createStore: (body) => apiFetch("/api/v1/shop/stores", { method: "POST", body }),
  saveStore: ({ key, ...body }) => apiFetch(`/api/v1/shop/stores/${key}`, { method: "PATCH", body }),
  removeStore: (key) => apiFetch(`/api/v1/shop/stores/${key}`, { method: "DELETE" }),
  storeCompanies: () => apiFetch("/api/v1/shop/store-companies"),
  // Cleany Mart: a shop's status (setup | active | suspended | closed, with a reason), branches, own categories and subcategories
  setStoreStatus: ({ key, status, statusReason }) => apiFetch(`/api/v1/shop/stores/${key}`, { method: "PATCH", body: { status, statusReason } }),
  areas: () => apiFetch("/api/v1/shop/areas"),
  branches: (store) => apiFetch("/api/v1/shop/branches", { query: { store } }),
  createBranch: (body) => apiFetch("/api/v1/shop/branches", { method: "POST", body }),
  saveBranch: ({ id, ...body }) => apiFetch(`/api/v1/shop/branches/${id}`, { method: "PATCH", body }),
  removeBranch: (id) => apiFetch(`/api/v1/shop/branches/${id}`, { method: "DELETE" }),
  createSubcategory: (body) => apiFetch("/api/v1/shop/subcategories", { method: "POST", body }),
  saveSubcategory: ({ id, ...body }) => apiFetch(`/api/v1/shop/subcategories/${id}`, { method: "PATCH", body }),
  removeSubcategory: (id) => apiFetch(`/api/v1/shop/subcategories/${id}`, { method: "DELETE" }),

  // Cleany Mart step 3: each shop's own categories (none: Cleany's shop's), with their subcategories; Cleany's review hides one
  categories: (store) => apiFetch("/api/v1/shop/categories", { query: { store } }),
  createCategory: (body) => apiFetch("/api/v1/shop/categories", { method: "POST", body }),
  saveCategory: ({ id, ...body }) => apiFetch(`/api/v1/shop/categories/${id}`, { method: "PATCH", body }),
  removeCategory: (id) => apiFetch(`/api/v1/shop/categories/${id}`, { method: "DELETE" }),
  orderCategories: ({ store, ids }) => apiFetch("/api/v1/shop/categories/order", { method: "PUT", body: { store, ids } }),
  moderateCategory: ({ id, action, note }) => apiFetch(`/api/v1/shop/categories/${id}/moderate`, { method: "POST", body: { action, note } }),
  saveCategoryPhoto: ({ id, current, choice }) => savePicture({ ownerType: "shop_category", ownerId: id, purpose: "photo", current, choice }),
  // { stock: all | low | out | inactive, category, q, page, pageSize } -> { items, total, page, pageSize, counts }
  products: (query) => apiFetch("/api/v1/shop/products", { query }),
  product: (id) => apiFetch(`/api/v1/shop/products/${id}`),
  createProduct: (body) => apiFetch("/api/v1/shop/products", { method: "POST", body }),
  saveProduct: ({ id, ...body }) => apiFetch(`/api/v1/shop/products/${id}`, { method: "PATCH", body }),
  removeProduct: (id) => apiFetch(`/api/v1/shop/products/${id}`, { method: "DELETE" }),
  // { reason: count | received | damaged, qty, note, branch? }
  moveStock: ({ id, ...body }) => apiFetch(`/api/v1/shop/products/${id}/stock`, { method: "POST", body }),
  // Cleany Mart step 2: up to 5 more photos (attachments, purpose gallery), Cleany's review, the import
  addGalleryPhoto: ({ id, file }) => attachmentsService.upload({ ownerType: "shop_product", ownerId: id, purpose: "gallery", file }),
  removeGalleryPhoto: ({ photoId }) => attachmentsService.remove(photoId),
  // { action: approve | reject | hide | show, note? }
  moderate: ({ id, ...body }) => apiFetch(`/api/v1/shop/products/${id}/moderate`, { method: "POST", body }),
  importTemplate: () => apiDownload("/api/v1/shop/products/import-template", { filename: "cleany-mart-products.csv" }),
  // -> { store, applied, summary: { rows, create, update, errors }, rows }
  importProducts: ({ store, apply, file }) => {
    const body = new FormData();
    body.append("file", file);
    return apiFetch("/api/v1/shop/products/import", { method: "POST", body, query: { store, apply: String(apply) } });
  },

  // A shop's delivery settings (store: its key; none: Cleany's)
  settings: (store) => apiFetch("/api/v1/shop/settings", { query: { store } }),
  saveSettings: ({ store, ...body }) => apiFetch("/api/v1/shop/settings", { method: "PUT", body, query: { store } }),
  // Cleany's drivers (26 November 2026): its team members with Driver on -> [{ id, name, phone, photo, vehicle, plate, active,
  // employeeId, signIn, outNow, delivered, … }]
  drivers: () => apiFetch("/api/v1/shop/drivers"),
  // { name, phone, vehicle, plate, licenceNo, licenceExpiry, password?, photo (a File) } -> { driver, invite | null, login | null }
  addDriver: ({ photo, ...driver }) => {
    const body = new FormData();
    body.append("data", JSON.stringify(driver));
    body.append("photo", photo);
    return apiFetch("/api/v1/shop/drivers", { method: "POST", body });
  },
  saveDriver: ({ id, ...body }) => apiFetch(`/api/v1/shop/drivers/${id}`, { method: "PATCH", body }),
  removeDriver: (id) => apiFetch(`/api/v1/shop/drivers/${id}`, { method: "DELETE" }),
  // A new link for the driver to choose their Team app password -> { employeeId, code, expiresAt, link, message }
  driverInvite: (id) => apiFetch(`/api/v1/shop/drivers/${id}/invite`, { method: "POST" }),
  driverPassword: ({ id, password }) => apiFetch(`/api/v1/shop/drivers/${id}/password`, { method: "POST", body: { password } }),
  // The driver's photo (photo.url) as a Blob, signed in
  driverPhoto: (url) => apiBlob(url),

  // { tab: to_accept | to_pack | to_send | out | delivered | cancelled | all, day, slot, q, memberId, page, pageSize }
  orders: (query) => apiFetch("/api/v1/shop/orders", { query }),
  order: (id) => apiFetch(`/api/v1/shop/orders/${id}`),
  // { status: confirmed (accept) | packed | out_for_delivery | delivered, driverId?, collected?, note? }
  step: ({ id, ...body }) => apiFetch(`/api/v1/shop/orders/${id}/status`, { method: "POST", body }),
  cancel: ({ id, reason }) => apiFetch(`/api/v1/shop/orders/${id}/cancel`, { method: "POST", body: { reason } }),
  // After delivery 8: a driver's request to deliver without the photo { decision: approve | refuse, note } (a note to refuse)
  noPhoto: ({ id, decision, note }) => apiFetch(`/api/v1/shop/orders/${id}/no-photo`, { method: "POST", body: { decision, note } }),
  // A photo taken when the order was delivered (its `url`), as a Blob
  file: (url) => apiBlob(url),
  // Cleany Mart step 4: a ticket for the live service (Socket.IO): every shop order's changes, the drivers' positions
  live: () => apiFetch("/api/v1/shop/live"),
  // Cleany Mart delivery 7: every shop's returns; Cleany decides the ones the customer took to it. { tab: escalated |
  // open | done | all, store, q, page, pageSize } -> { items, total, page, pageSize, counts }
  returns: (query) => apiFetch("/api/v1/shop/returns", { query }),
  returnDetail: (id) => apiFetch(`/api/v1/shop/returns/${id}`),
  // { decision: accept | reject, note } (a note is needed to reject: the customer reads it)
  decideReturn: ({ id, ...body }) => apiFetch(`/api/v1/shop/returns/${id}/decide`, { method: "POST", body }),
};
