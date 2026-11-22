import { companyBlob, companyFetch } from "@/lib/company-api-client";

// A partner shop's products and stock in its company dashboard → Shop (partner-api/src/modules/shop/products.ts, C170).
// Photos come as { small, medium, large }: shown like the main dashboard's ({ urls }).

const urls = ({ id = null, small, medium, large }) => ({ id, urls: { small, medium, large } });
const withUrls = (p) => (p ? { ...p, photo: p.photo ? urls(p.photo) : null, gallery: (p.gallery ?? []).map(urls) } : p);
const form = (file) => {
  const body = new FormData();
  body.append("file", file);
  return body;
};

export const companyShopService = {
  categories: () => companyFetch("/api/v1/shop/categories"),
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
  storeCategories: (store) => companyFetch("/api/v1/shop/store-categories", { query: { store } }),
  saveStoreCategories: ({ store, categories }) => companyFetch("/api/v1/shop/store-categories", { method: "PUT", body: { categories }, query: { store } }),
  createSubcategory: (body) => companyFetch("/api/v1/shop/subcategories", { method: "POST", body }),
  saveSubcategory: ({ id, ...body }) => companyFetch(`/api/v1/shop/subcategories/${id}`, { method: "PATCH", body }),
  removeSubcategory: (id) => companyFetch(`/api/v1/shop/subcategories/${id}`, { method: "DELETE" }),
};
