import { roleCan, type CompanyArea } from "./company-roles";

// Cleany Mart, after delivery 8: the shop notices a company's logins also get by email (the requirements' merchant
// notifications, 14: new order, cancellation, driver delay, low stock; and the ones someone has to act on: a complaint, a
// new return). Each login gets the kinds its role covers (a login kept to some branches: those branches' only), in its own
// language, and can turn each one off (Email notices, GET|PATCH /me/emails). The bell and the Team app always get every
// notice. Sent by the Dashboard API's job "shop-emails" within a minute (at once when the jobs run).

export const SHOP_EMAIL_KINDS = ["shop_new", "shop_cancelled", "shop_late", "shop_complaint", "shop_return_new", "shop_low_stock"] as const;
export type ShopEmailKind = (typeof SHOP_EMAIL_KINDS)[number];
export const isShopEmailKind = (kind: string): kind is ShopEmailKind => (SHOP_EMAIL_KINDS as readonly string[]).includes(kind);

/** The role area each kind needs: the shop orders (and their returns), or products and stock */
export const SHOP_EMAIL_AREA: Record<ShopEmailKind, CompanyArea> = {
  shop_new: "shopOrders",
  shop_cancelled: "shopOrders",
  shop_late: "shopOrders",
  shop_complaint: "shopOrders",
  shop_return_new: "shopOrders",
  shop_low_stock: "stock",
};

type Words = { en: string; ar: string };

/** Each kind in the settings (the Team app's list; the dashboard has the same words in its messages) */
export const SHOP_EMAIL_TEXT: Record<ShopEmailKind, { title: Words; text: Words }> = {
  shop_new: {
    title: { en: "New orders", ar: "الطلبات الجديدة" },
    text: { en: "A customer placed an order: accept it and choose who delivers it.", ar: "قدّم عميل طلبًا: اقبله واختر من يوصله." },
  },
  shop_cancelled: {
    title: { en: "Cancelled orders", ar: "الطلبات الملغاة" },
    text: { en: "The customer or Cleany cancelled an order.", ar: "ألغى العميل أو كليني طلبًا." },
  },
  shop_late: {
    title: { en: "Orders running late", ar: "الطلبات المتأخرة" },
    text: { en: "An order 10 minutes past the time its customer was given.", ar: "طلب تجاوز بعشر دقائق الوقت الذي أُبلغ به عميله." },
  },
  shop_complaint: {
    title: { en: "Complaints", ar: "الشكاوى" },
    text: { en: "A customer wrote to Cleany about an order.", ar: "كتب عميل إلى كليني بشأن طلب." },
  },
  shop_return_new: {
    title: { en: "New returns", ar: "المرتجعات الجديدة" },
    text: { en: "A customer asked to return items: accept or reject it.", ar: "طلب عميل إرجاع منتجات: اقبل الطلب أو ارفضه." },
  },
  shop_low_stock: {
    title: { en: "Low stock", ar: "المخزون المنخفض" },
    text: { en: "A product is running low or out of stock.", ar: "منتج يوشك على النفاد أو نفد من المخزون." },
  },
};

/**
 * The kinds a login may get by email: its role's, in a company that runs a shop. Low stock: a partner's only (Cleany's
 * own shop's products and stock are kept in Cleany's dashboard).
 */
export function shopEmailKinds(role: string, company: { shop: boolean; partner: boolean }): ShopEmailKind[] {
  if (!company.shop) return [];
  return SHOP_EMAIL_KINDS.filter((k) => roleCan(role, SHOP_EMAIL_AREA[k]) && (k !== "shop_low_stock" || company.partner));
}

/** The company dashboard's page an email opens (without the language), from the notice's data */
export function shopEmailPage(kind: ShopEmailKind, data: Record<string, unknown>): string {
  const order = typeof data.shopOrderId === "string" ? data.shopOrderId : "";
  const open = (tab: string | null) => `/company/shop-orders?${tab ? `tab=${tab}&` : ""}order=${order}`;
  switch (kind) {
    case "shop_new":
      return open("new");
    case "shop_cancelled":
      return open("past");
    case "shop_late":
      return open("late");
    case "shop_complaint":
      return open(null);
    case "shop_return_new":
      return "/company/shop-orders?tab=returns&returns=new";
    case "shop_low_stock":
      return `/company/shop?stock=${data.stock === 0 ? "out" : "low"}`;
  }
}

/** The email's button */
export const shopEmailButton = (kind: ShopEmailKind): Words =>
  kind === "shop_return_new"
    ? { en: "Open the returns", ar: "افتح المرتجعات" }
    : kind === "shop_low_stock"
      ? { en: "Open Products & stock", ar: "افتح المنتجات والمخزون" }
      : { en: "Open the order", ar: "افتح الطلب" };

/** The email's last line: where to choose them */
export const SHOP_EMAIL_FOOT: Words = {
  en: "You can choose which of these emails you get: Email notices, in your account on Cleany's dashboard.",
  ar: "يمكنك اختيار ما يصلك من هذه الرسائل: إشعارات البريد، في حسابك على لوحة تحكم كليني.",
};
