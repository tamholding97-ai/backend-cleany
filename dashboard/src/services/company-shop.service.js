import { companyFetch } from "@/lib/company-api-client";

// A partner shop's products and stock in its company dashboard → Shop (partner-api/src/modules/shop/products.ts, C170).
// Photos come as { small, medium, large }: shown like the main dashboard's ({ urls }).

const withUrls = (p) => (p ? { ...p, photo: p.photo ? { id: null, urls: p.photo } : null } : p);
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
};
