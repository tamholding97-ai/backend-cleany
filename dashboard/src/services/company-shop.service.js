import { companyBlob, companyFetch } from "@/lib/company-api-client";

// A partner shop's products and stock in its company dashboard → Shop (partner-api/src/modules/shop/products.ts, C170).
// Photos come as { small, medium, large }: shown like the main dashboard's ({ urls }).

const urls = ({ id = null, small, medium, large }) => ({ id, urls: { small, medium, large } });
const withUrls = (p) => (p ? { ...p, photo: p.photo ? urls(p.photo) : null, gallery: (p.gallery ?? []).map(urls) } : p);
const withPhoto = (c) => (c ? { ...c, photo: c.photo ? urls(c.photo) : null } : c);
const form = (file) => {
  const body = new FormData();
  body.append("file", file);
  return body;
};

export const companyShopService = {
  // The company home's shop section: what needs the shop now, the numbers, card money, stock and alerts (each part by role)
  overview: () => companyFetch("/api/v1/shop/overview"),
  // Cleany Mart step 3: each of its shops' own categories (none: its first shop's), with their subcategories
  categories: async (store) => (await companyFetch("/api/v1/shop/categories", { query: { store } })).map(withPhoto),
  createCategory: async (body) => withPhoto(await companyFetch("/api/v1/shop/categories", { method: "POST", body })),
  saveCategory: async ({ id, ...body }) => withPhoto(await companyFetch(`/api/v1/shop/categories/${id}`, { method: "PATCH", body })),
  removeCategory: (id) => companyFetch(`/api/v1/shop/categories/${id}`, { method: "DELETE" }),
  orderCategories: async ({ store, ids }) => (await companyFetch("/api/v1/shop/categories/order", { method: "PUT", body: { store, ids } })).map(withPhoto),
  saveCategoryPhoto: ({ id, current, choice }) =>
    choice?.file ? companyFetch(`/api/v1/shop/categories/${id}/photo`, { method: "POST", body: form(choice.file) }) : choice?.remove && current ? companyFetch(`/api/v1/shop/categories/${id}/photo`, { method: "DELETE" }) : null,
  // The company's shops ({ key, nameEn, nameAr }), from the products list
  stores: async () => (await companyFetch("/api/v1/shop/products", { query: { pageSize: 1 } })).stores,
  // { store, stock: all | low | out | inactive, category, q, page, pageSize } -> { items, total, page, pageSize, counts, stores }
  products: async (query) => {
    const r = await companyFetch("/api/v1/shop/products", { query });
    return { ...r, items: r.items.map(withUrls) };
  },
  product: async (id) => withUrls(await companyFetch(`/api/v1/shop/products/${id}`)),
  createProduct: async (body) => withUrls(await companyFetch("/api/v1/shop/products", { method: "POST", body })),
  saveProduct: async ({ id, ...body }) => withUrls(await companyFetch(`/api/v1/shop/products/${id}`, { method: "PATCH", body })),
  removeProduct: (id) => companyFetch(`/api/v1/shop/products/${id}`, { method: "DELETE" }),
  // { reason: count | received | damaged, qty, note }
  moveStock: async ({ id, ...body }) => withUrls(await companyFetch(`/api/v1/shop/products/${id}/stock`, { method: "POST", body })),
  uploadPhoto: ({ id, file }) => companyFetch(`/api/v1/shop/products/${id}/photo`, { method: "POST", body: form(file) }),
  removePhoto: (id) => companyFetch(`/api/v1/shop/products/${id}/photo`, { method: "DELETE" }),
  // Cleany Mart step 2: up to 5 more photos, the import (a file checked first, then applied)
  addGalleryPhoto: async ({ id, file }) => withUrls(await companyFetch(`/api/v1/shop/products/${id}/gallery`, { method: "POST", body: form(file) })),
  removeGalleryPhoto: async ({ id, photoId }) => withUrls(await companyFetch(`/api/v1/shop/products/${id}/gallery/${photoId}`, { method: "DELETE" })),
  importTemplate: async () => {
    const url = URL.createObjectURL(await companyBlob("/api/v1/shop/products/import-template"));
    const link = document.createElement("a");
    link.href = url;
    link.download = "cleany-mart-products.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  // -> { store, applied, summary: { rows, create, update, errors }, rows }
  importProducts: ({ store, apply, file }) => companyFetch("/api/v1/shop/products/import", { method: "POST", body: form(file), query: { store, apply: String(apply) } }),

  // Cleany Mart: where each of its shops stands (status, what's missing), its branches, own categories and subcategories
  myStores: () => companyFetch("/api/v1/shop/stores"),
  areas: () => companyFetch("/api/v1/shop/areas"),
  branches: (store) => companyFetch("/api/v1/shop/branches", { query: { store } }),
  createBranch: (body) => companyFetch("/api/v1/shop/branches", { method: "POST", body }),
  saveBranch: ({ id, ...body }) => companyFetch(`/api/v1/shop/branches/${id}`, { method: "PATCH", body }),
  removeBranch: (id) => companyFetch(`/api/v1/shop/branches/${id}`, { method: "DELETE" }),
  createSubcategory: (body) => companyFetch("/api/v1/shop/subcategories", { method: "POST", body }),
  saveSubcategory: ({ id, ...body }) => companyFetch(`/api/v1/shop/subcategories/${id}`, { method: "PATCH", body }),
  removeSubcategory: (id) => companyFetch(`/api/v1/shop/subcategories/${id}`, { method: "DELETE" }),

  // Cleany Mart step 4: its shops' orders (partner-api/src/modules/shop/orders.ts), step by step: accept or reject,
  // ready for pickup, its driver; the driver's steps are in the Team app. { tab: new | preparing | ready | out | past,
  // q, day, store, page, pageSize } -> { orders, counts, total, page, pageSize, pages }
  orders: (query) => companyFetch("/api/v1/shop/orders", { query }),
  order: (id) => companyFetch(`/api/v1/shop/orders/${id}`),
  accept: (id) => companyFetch(`/api/v1/shop/orders/${id}/accept`, { method: "POST" }),
  ready: (id) => companyFetch(`/api/v1/shop/orders/${id}/ready`, { method: "POST" }),
  reject: ({ id, reason }) => companyFetch(`/api/v1/shop/orders/${id}/reject`, { method: "POST", body: { reason } }),
  // After delivery 8: its driver's request to deliver without the photo { decision: approve | refuse, note } (a note to refuse)
  noPhoto: ({ id, decision, note }) => companyFetch(`/api/v1/shop/orders/${id}/no-photo`, { method: "POST", body: { decision, note } }),
  candidates: (id) => companyFetch(`/api/v1/shop/orders/${id}/candidates`),
  assign: ({ id, staffId }) => companyFetch(`/api/v1/shop/orders/${id}/assign`, { method: "POST", body: { staffId } }),
  collect: ({ id, method }) => companyFetch(`/api/v1/shop/orders/${id}/payment`, { method: "POST", body: { method } }),
  // A photo taken when the order was delivered (its `url`), as a Blob
  file: (url) => companyBlob(url),
  // A ticket for the live service (Socket.IO): its orders' changes and its drivers' positions
  live: () => companyFetch("/api/v1/shop/live"),

  // Cleany Mart step 5: what the app shows of a shop (its names, lines, offer, tags, delivery time, smallest order,
  // hours, logo and cover) and its delivery settings, changed by its company (live at once)
  storeProfile: (key) => companyFetch(`/api/v1/shop/stores/${key}`),
  saveStoreProfile: ({ key, ...body }) => companyFetch(`/api/v1/shop/stores/${key}`, { method: "PATCH", body }),
  // { key, purpose: logo | cover, file } (a new one) or { key, purpose, remove: true } -> the profile
  saveStorePicture: ({ key, purpose, file, remove }) => companyFetch(`/api/v1/shop/stores/${key}/${purpose}`, remove ? { method: "DELETE" } : { method: "POST", body: form(file) }),
  // -> { store, settings, slots, days, updatedAt }
  settings: (store) => companyFetch("/api/v1/shop/settings", { query: { store } }),
  saveSettings: ({ store, ...body }) => companyFetch("/api/v1/shop/settings", { method: "PUT", query: { store }, body }),

  // Cleany Mart delivery 7: its shops' returns (partner-api/src/modules/shop/returns.ts). { tab: new | accepted |
  // escalated | done, q, store, page, pageSize } -> { returns, counts, total, page, pageSize, pages }. `restock`: the
  // products that go back in stock when it's refunded.
  returns: (query) => companyFetch("/api/v1/shop/returns", { query }),
  returnDetail: (id) => companyFetch(`/api/v1/shop/returns/${id}`),
  acceptReturn: ({ id, restock }) => companyFetch(`/api/v1/shop/returns/${id}/accept`, { method: "POST", body: { restock } }),
  rejectReturn: ({ id, reason }) => companyFetch(`/api/v1/shop/returns/${id}/reject`, { method: "POST", body: { reason } }),
  returnCandidates: (id) => companyFetch(`/api/v1/shop/returns/${id}/candidates`),
  assignReturn: ({ id, staffId, restock }) => companyFetch(`/api/v1/shop/returns/${id}/assign`, { method: "POST", body: { staffId, restock } }),
  refundReturn: ({ id, restock }) => companyFetch(`/api/v1/shop/returns/${id}/refunded`, { method: "POST", body: { restock } }),
};
