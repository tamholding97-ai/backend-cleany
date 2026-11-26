// OpenAPI 3 description of the Companies API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Built from the ROUTES table below: one line per endpoint. Add a line with every new route.

import type { ZodTypeAny } from "zod";
import { fromExample, fromZod } from "@cleany/server/openapi-schema";
import {
  acceptBody,
  assignBody,
  cancelDecisionBody,
  checklistBody,
  collectBody,
  finalQuoteBody,
  inspectionBody,
  siteVisitBody,
  unableBody,
} from "@cleany/server/orders";
import { driverBody, memberCreateBody, memberUpdateBody, staffLoginBody as teamLoginBody } from "@cleany/server/team";
import { shopSettingsBody, storeProfileBody } from "@cleany/server/shop-profile";
import { COMPANY_ROLES } from "@cleany/rules/statuses";
import { roleCan, ROLE_TEXT } from "@cleany/rules/company-roles";
import { areasOf } from "@/middleware/areas";
import { workHoursBody } from "@cleany/server/work-hours";
import { branchCreateBody, branchPatchBody, categoryCreateBody, categoryOrderBody, categoryPatchBody, subcategoryCreateBody, subcategoryPatchBody } from "@cleany/server/mart";
import { APP_NAME } from "@/config/brand";
import { passwordBody as mePasswordBody, updateBody as meUpdateBody } from "@/modules/account/account.controller";
import { emailsBody as meEmailsBody } from "@/modules/account/shop-emails";
import { acceptInviteBody, forgotBody, loginBody, refreshBody, resetBody } from "@/modules/auth/auth.validation";
import { replyBody } from "@/modules/partner/reviews";
import { assignBody as shopAssignBody, noPhotoBody as shopNoPhotoBody, rejectBody as shopRejectBody } from "@/modules/shop/orders";
import { createBody as productCreateBody, patchBody as productPatchBody, stockBody as productStockBody } from "@/modules/shop/products";
import { failedBody, noPhotoBody, positionBody } from "@/modules/staff/deliveries";
import { acceptBody as returnAcceptBody, assignBody as returnAssignBody, refundedBody as returnRefundedBody, rejectBody as returnRejectBody } from "@/modules/shop/returns";
import { failedBody as returnFailedBody } from "@/modules/staff/returns";
import { dateBody as documentDateBody, numberBody as documentNumberBody } from "@/modules/partner/documents";
import { availabilityBody, issueBody, joinBody, loginBody as staffLoginBody, passwordBody as staffPasswordBody, refreshBody as staffRefreshBody } from "@/modules/staff/staff";

/** The bodies whose schema is the server's own rules (every limit: maxLength, minimum, maximum, patterns) */
const RULES: Record<string, ZodTypeAny> = {
  "post /api/v1/auth/login": loginBody,
  "post /api/v1/auth/refresh": refreshBody,
  "post /api/v1/auth/forgot-password": forgotBody,
  "post /api/v1/auth/reset-password": resetBody,
  "post /api/v1/auth/accept-invite": acceptInviteBody,
  "patch /api/v1/me": meUpdateBody,
  "post /api/v1/me/password": mePasswordBody,
  "patch /api/v1/me/emails": meEmailsBody,
  "post /api/v1/team": memberCreateBody,
  "patch /api/v1/team/{id}": memberUpdateBody,
  "post /api/v1/team/{id}/login": teamLoginBody,
  "put /api/v1/work-hours": workHoursBody,
  "post /api/v1/orders/{id}/accept": acceptBody,
  "post /api/v1/orders/{id}/assign": assignBody,
  "post /api/v1/orders/{id}/payment": collectBody,
  "post /api/v1/orders/{id}/unable": unableBody,
  "post /api/v1/orders/{id}/site-visit": siteVisitBody,
  "post /api/v1/orders/{id}/inspection": inspectionBody,
  "post /api/v1/orders/{id}/final-quote": finalQuoteBody,
  "post /api/v1/orders/{id}/cancellation": cancelDecisionBody,
  "put /api/v1/reviews/{id}/reply": replyBody,
  "post /api/v1/staff/auth/login": staffLoginBody,
  "post /api/v1/staff/auth/refresh": staffRefreshBody,
  "put /api/v1/staff/me/password": staffPasswordBody,
  "post /api/v1/staff/jobs/{id}/checklist": checklistBody,
  "post /api/v1/staff/jobs/{id}/payment": collectBody,
  "post /api/v1/staff/jobs/{id}/inspection": inspectionBody,
  "post /api/v1/staff/jobs/{id}/final-quote": finalQuoteBody,
  "post /api/v1/staff/jobs/{id}/issue": issueBody,
  "post /api/v1/shop/orders/{id}/reject": shopRejectBody,
  "post /api/v1/shop/orders/{id}/assign": shopAssignBody,
  "post /api/v1/staff/deliveries/{id}/failed": failedBody,
  "post /api/v1/staff/deliveries/{id}/no-photo": noPhotoBody,
  "post /api/v1/shop/orders/{id}/no-photo": shopNoPhotoBody,
  "post /api/v1/shop/returns/{id}/accept": returnAcceptBody,
  "post /api/v1/shop/returns/{id}/reject": returnRejectBody,
  "post /api/v1/shop/returns/{id}/assign": returnAssignBody,
  "post /api/v1/shop/returns/{id}/refunded": returnRefundedBody,
  "post /api/v1/staff/returns/{id}/failed": returnFailedBody,
  "post /api/v1/staff/position": positionBody,
  "post /api/v1/shop/branches": branchCreateBody,
  "patch /api/v1/shop/branches/{id}": branchPatchBody,
  "post /api/v1/shop/categories": categoryCreateBody,
  "patch /api/v1/shop/categories/{id}": categoryPatchBody,
  "put /api/v1/shop/categories/order": categoryOrderBody,
  "post /api/v1/shop/subcategories": subcategoryCreateBody,
  "patch /api/v1/shop/subcategories/{id}": subcategoryPatchBody,
  "post /api/v1/shop/products": productCreateBody,
  "patch /api/v1/shop/products/{id}": productPatchBody,
  "post /api/v1/shop/products/{id}/stock": productStockBody,
  "patch /api/v1/team/{id}/driver": driverBody,
  "post /api/v1/staff/auth/join": joinBody,
  "post /api/v1/staff/availability": availabilityBody,
  "patch /api/v1/shop/stores/{key}": storeProfileBody,
  "put /api/v1/shop/settings": shopSettingsBody,
  "put /api/v1/documents/{id}/expiry": documentDateBody,
  "put /api/v1/documents/{id}/number": documentNumberBody,
};

type Method = "get" | "post" | "put" | "patch" | "delete";
/**
 * Who may call it: "public" (no token), "applicant" (the applicant token from POST /apply/verify: no login),
 * "signedIn" (any login of the company), "owner" (the owner only), "staff" (a team member in the Team app),
 * "cleany" (a login of Cleany's own company: Cleany Shop's orders)
 */
type Access = "public" | "applicant" | "signedIn" | "owner" | "staff" | "shop";
interface RouteDoc {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  description?: string;
  query?: string[];
  body?: object;
  /** A multipart/form-data body: field -> what it is */
  multipart?: Record<string, string>;
  example?: unknown;
  status?: 200 | 201;
  /** The answer is a file (a customer's photo or video), not JSON */
  file?: true;
  /** The file's types (none: a photo or a video) */
  fileTypes?: string[];
  /** The body may be left out (e.g. finishing without photos) */
  optionalBody?: true;
  errors?: [string, string][];
}

// One order as GET /orders/{id} (and every step) answers it; the Team app's job (GET /staff/jobs/{id}) is the same
// without the order fee, the customer's email and the timeline
const ORDER_EXAMPLE = {
  order: {
    id: "…",
    ref: "CLN-40003",
    status: "assigned",
    statusAt: "…",
    tab: "upcoming",
    source: "app",
    pricing: "estimate",
    category: { key: "deep_cleaning", nameEn: "Deep Cleaning", nameAr: "التنظيف العميق" },
    customer: { type: "individual", name: "Test Customer", phone: "+97455123456", email: "demo@cleany.qa", business: null, taxNumber: null, signedIn: true },
    address: { zone: "66", street: "Porto Arabia", building: "9", buildingName: "Tower 9", unit: "1204", floor: "12", lat: 25.3701, lng: 51.5513, propertyType: "apartment", mapLink: "", notes: "Call on arrival." },
    area: { key: "the_pearl", nameEn: "The Pearl", nameAr: "اللؤلؤة" },
    instructions: "Please focus on the kitchen.",
    answers: { rooms: 2, bathrooms: 2, size: null, workers: 2, hours: 4, materials: true, wantsQuote: false, propertyType: "apartment", frequency: "once", equipment: "cleany" },
    immediate: false,
    preferredDate: "2026-11-16",
    timeWindow: "afternoon",
    window: { key: "afternoon", from: "12:00", to: "16:00" },
    altDate: null,
    startAt: "2026-11-16T10:00:00.000Z",
    endAt: "2026-11-16T14:00:00.000Z",
    startOpensAt: "2026-11-16T09:00:00.000Z",
    timeConfirmedAt: "…",
    workers: 2,
    hours: 4,
    materials: true,
    onTheWayAt: null,
    arrivedAt: null,
    startedAt: null,
    completedAt: null,
    cancelReason: null,
    cancelledAt: null,
    rescheduled: 0,
    termsVersion: 3,
    money: { subtotal: 480, discountKind: null, discount: 0, vat: 24, total: 504, paymentMethod: "cash", paymentStatus: "due", collected: 0, balance: 504, feePct: 15, fee: 75.6 },
    createdAt: "…",
  },
  quotes: { initial: null, final: null },
  cancellation: null,
  siteVisit: null,
  files: [{ id: "…", kind: "image", name: "kitchen.webp", mimeType: "image/webp", sizeBytes: 184220, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/orders/…/files/…" }],
  /** The team's photos of the finished work (after POST /finish with photos) */
  finishPhotos: [],
  /** Cleany Shop orders coming with this visit (Cleany's own visits): the team brings them */
  shopOrders: [],
  lines: [{ id: "…", typeKey: "deep_home", nameEn: "Deep cleaning", nameAr: "التنظيف العميق", hours: 4, rate: 60, amount: 480, done: false }],
  team: [{ id: "…", name: "Maria Santos", nameAr: "ماريا سانتوس", phone: "+97455121001", jobTitle: "Team leader" }],
  payments: [],
  events: [{ id: "…", kind: "status", status: "assigned", actorType: "company", by: "Hamad Al Kuwari", note: null, data: {}, createdAt: "…" }],
  /** start: from `startOpensAt` (an hour before the arrival); scheduleVisit: a quoted request's site visit, booked once
   *  (false once visit_scheduled); moveVisit: then moved (POST /site-visit again) */
  can: { accept: false, scheduleVisit: false, moveVisit: false, inspect: false, sendFinal: false, assign: true, onTheWay: true, arrive: false, start: true, checklist: false, finish: false, collect: false, unable: true, decideCancel: false },
  /** A quoted request: VAT (percent) and the final quotation's days, for the quotation's preview; null otherwise */
  quoteRules: null,
};
const { fee: _fee, feePct: _feePct, ...JOB_MONEY } = ORDER_EXAMPLE.order.money;
const { email: _email, ...JOB_CUSTOMER } = ORDER_EXAMPLE.order.customer;
const JOB_EXAMPLE = {
  order: { ...ORDER_EXAMPLE.order, money: JOB_MONEY, customer: JOB_CUSTOMER },
  role: "work",
  quotes: ORDER_EXAMPLE.quotes,
  siteVisit: null,
  files: [{ ...ORDER_EXAMPLE.files[0], url: "/api/v1/staff/jobs/…/files/…" }],
  finishPhotos: [],
  /** Cleany Shop orders coming with this visit: hand them over with GET /staff/deliveries/{id} and its steps */
  shopOrders: [{ id: "…", ref: "CS-2026-0152", status: "confirmed", itemCount: 2, total: 43, payment: { method: "cash", status: "due" }, pickedUp: false, can: { pickUp: true, onTheWay: false, deliver: true } }],
  lines: ORDER_EXAMPLE.lines,
  team: ORDER_EXAMPLE.team,
  payments: [],
  quoteRules: null,
  can: { onTheWay: true, arrive: false, start: true, checklist: false, finish: false, collect: false, inspect: false, sendFinal: false },
};

// A site visit's job (role site_visit), after the inspection: the technician sends the final quotation
const VISIT_JOB_EXAMPLE = {
  ...JOB_EXAMPLE,
  order: { ...JOB_EXAMPLE.order, status: "inspected", pricing: "quote", category: { key: "ac_services", nameEn: "AC Services", nameAr: "خدمات التكييف" } },
  role: "site_visit",
  siteVisit: {
    id: "…",
    start: "2026-11-16T07:00:00.000Z",
    end: "2026-11-16T07:45:00.000Z",
    status: "done",
    staffId: "…",
    staff: "Rahul Nair",
    issue: "Blocked drain line",
    findings: "The drain tray is cracked.",
    inspectedAt: "…",
    photos: [{ id: "…", kind: "image", name: "tray.webp", mimeType: "image/webp", sizeBytes: 120400, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/staff/jobs/…/files/…" }],
  },
  quoteRules: { vatRate: 0, validDays: 3, visitMinutes: 45 },
  can: { onTheWay: false, arrive: false, start: false, checklist: false, finish: false, collect: false, inspect: false, sendFinal: true },
};
const FILE_TEXT =
  "The file itself: a photo (image/webp) or a video (video/mp4, video/quicktime or video/webm), with the same token. In the app, load it with the `Authorization` header (it's private: no public link).";

const TOKENS_EXAMPLE = {
  accessToken: "eyJhbGciOiJIUzI1NiJ9…",
  expiresIn: 900,
  refreshToken: "c2Vzc2lvbi10b2tlbi…",
  refreshExpiresAt: "2026-12-09T12:00:00.000Z",
  account: "the same as GET /me",
};

const ME_EXAMPLE = {
  user: {
    id: "…",
    email: "ops@sidra.qa",
    name: "Hamad Al Kuwari",
    nameAr: "حمد الكواري",
    phone: "+97455120001",
    role: "owner",
    roleName: { en: "Owner", ar: "مالك" },
    branches: [],
    can: { bookings: true, team: true, teamEdit: true, drivers: true, shopView: true, shopOrders: true, catalogue: true, stock: true, shopSettings: true, walletView: true, money: true, reports: true, company: true, logins: true },
    lang: "en",
  },
  company: {
    id: "…",
    kind: "partner",
    shop: true,
    stores: [{ id: "sidra-mart", nameEn: "Sidra Mart", nameAr: "سدرة مارت", active: true }],
    ref: "CP-2026-0001",
    nameEn: "Sidra Cleaning Services",
    nameAr: "سدرة لخدمات التنظيف",
    partnerStatus: "active",
    accountStatus: "active",
    commissionPct: 15,
    settlementDays: 14,
    profileStatus: "published",
    offersServices: true,
    balance: 814.42,
  },
  checklist: { applied: true, documents: true, agreement: true, funded: true, activated: true, suspended: false, declined: false, ready: false, balance: 814.42, activationAmount: 500, needed: 0 },
  visible: true,
  liveServices: 3,
  openCategories: 2,
  unreadNotices: 2,
  pendingDeposits: 1,
};

const APPLICATION_EXAMPLE = {
  ref: "CP-2026-0006",
  status: "draft",
  statusAt: "…",
  stage: 0,
  info: null,
  editable: true,
  canSubmit: true,
  application: {
    legalName: "",
    nameEn: "",
    nameAr: "",
    crNumber: "",
    companyType: null,
    address: "",
    city: "",
    website: "",
    contactName: "",
    contactTitle: "",
    contactPhone: "",
    contactEmail: "hello@company.qa",
    contactQid: "",
    categories: [],
    servicesOther: "",
    areas: [],
    employees: null,
    hours: {},
    emergency: null,
  },
  documents: [{ id: "…", kind: "cr", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", removable: true }],
  gaps: ["legalName", "nameEn", "companyType"],
  request: null,
  declined: null,
  login: null,
};

// Cleany Shop's orders as Cleany's company sees them in the Team app: a row of GET /shop/orders, and one order (GET
// /shop/orders/{id} and every step). `driver` is the team member delivering it.
// Cleany Mart step 4: an order's stages (the timeline by who does each step), labels in both languages
const STAGES_EXAMPLE = [
  { key: "new", label: { en: "Order placed", ar: "تم تقديم الطلب" }, at: "…", done: true, current: false },
  { key: "accepted", label: { en: "Accepted", ar: "تم قبول الطلب" }, at: "…", done: true, current: false },
  { key: "ready", label: { en: "Ready for pickup", ar: "جاهز للاستلام" }, at: "…", done: true, current: false },
  { key: "driver_assigned", label: { en: "Driver assigned", ar: "تم تعيين السائق" }, at: "…", done: true, current: true },
  { key: "picked_up", label: { en: "Picked up", ar: "استلمه السائق" }, at: null, done: false, current: false },
  { key: "on_the_way", label: { en: "On the way", ar: "في الطريق" }, at: null, done: false, current: false },
  { key: "delivered", label: { en: "Delivered", ar: "تم التوصيل" }, at: null, done: false, current: false },
];
const LIVE_EXAMPLE = { position: { lat: 25.29, lng: 51.513, heading: 90, speedKmh: 28, at: "…" }, km: 2.06, etaMin: 7, eta: "…" };
const FAILED_EXAMPLE = { at: "…", reason: "no_answer", reasonText: { en: "The customer didn't answer", ar: "لم يرد العميل" }, note: "Rang twice", count: 1, byStaffId: "…" };

const SHOP_ROW_EXAMPLE = {
  id: "…",
  ref: "CS-2026-0141",
  store: { id: "cleany", nameEn: "Cleany Shop", nameAr: "متجر كليني", logo: null },
  status: "packed",
  stage: "driver_assigned",
  tab: "current",
  failed: null,
  customer: { name: "Aisha", phone: "+974 5555 0101" },
  area: { key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد" },
  delivery: { type: "window", day: "2026-11-21", slot: "w14", label: { en: "Sat 21 Nov, 2 PM–6 PM", ar: "السبت 21 نوفمبر، 2 م–6 م" }, eta: null, distanceKm: 4.1, window: { from: "14:00", to: "18:00" }, visit: null },
  itemCount: 3,
  total: 111,
  payment: { method: "cash", status: "due" },
  driver: { id: "…", name: "Rashid", nameAr: "راشد", phone: "+974 5550 1201", photo: { url: "/api/v1/team/…/driver/photo?v=…", updatedAt: "…" } },
  late: null,
  noPhoto: null,
  createdAt: "…",
};
const RETURN_EXAMPLE = {
  id: "…",
  ref: "RT-2026-0001",
  status: "accepted",
  statusText: { en: "Return accepted", ar: "قُبل الإرجاع" },
  order: { id: "…", ref: "CS-2026-0141", total: 50, deliveredAt: "…" },
  reason: "damaged",
  reasonText: { en: "Damaged or leaking", ar: "تالف أو يسرّب" },
  note: "The cap was broken and it leaked",
  itemCount: 2,
  photoCount: 2,
  refund: { items: 22, deliveryFee: 0, total: 22, method: "cash" },
  shopDecision: { accepted: true, reason: null, at: "…", by: "Hamad Al Kuwari" },
  cleany: null,
  escalateUntil: null,
  canEscalate: false,
  driver: { id: "…", name: "Joy Mendoza", nameAr: "جوي مندوزا", phone: "+974 5512 1002", assignedAt: "…" },
  failed: null,
  refunded: null,
  customer: { id: "…", name: "Fatima Al Marri", phone: "+974 5571 3268" },
  store: { uuid: "…", key: "sidra-mart", id: "sidra-mart", nameEn: "Sidra Mart", nameAr: "سدرة مارت", companyId: "…", logo: null },
  branch: { id: "…", nameEn: "Al Sadd", nameAr: "السد" },
  address: { street: "Al Jazira Street", building: "12", area: { key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد" } },
  times: { requested: "…", decided: "…", escalated: null, cleanyDecided: null, assigned: "…", failed: null, refunded: null, cancelled: null },
  items: [{ productId: "…", nameEn: "Dishwashing Liquid, Lemon", nameAr: "سائل غسيل الأطباق، ليمون", sizeEn: "1.5 L", sizeAr: "1.5 لتر", price: 11, qty: 2, total: 22, restock: false, photo: null }],
  photos: [{ id: "…", kind: "image", name: "problem-1.webp", mimeType: "image/webp", sizeBytes: 48211, width: 800, height: 600, createdAt: "…", url: "/api/v1/shop/returns/…/files/…" }],
  history: [
    { step: "requested", at: "…", label: { en: "Return requested", ar: "طُلب الإرجاع" } },
    { step: "accepted", at: "…", label: { en: "Accepted by the shop", ar: "قبله المتجر" } },
    { step: "assigned", at: "…", label: { en: "A driver is collecting it", ar: "سائق في طريقه لاستلامه" } },
  ],
  can: { accept: false, reject: false, assign: true, refund: true },
};
const SHOP_ORDER_EXAMPLE = {
  ...SHOP_ROW_EXAMPLE,
  customer: { name: "Aisha", phone: "+974 5555 0101", email: "aisha@example.com" },
  address: { zone: "38", street: "Al Sadd St", building: "12", unit: "4", floor: "2", mapLink: "https://maps.app.goo.gl/…", notes: "Blue gate", area: { key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد" } },
  notes: "Call me when you're outside",
  items: [
    {
      productId: "…",
      nameEn: "All-Purpose Degreaser",
      nameAr: "منظف متعدد الاستخدامات",
      sizeEn: "750 ml",
      sizeAr: "750 مل",
      price: 18,
      qty: 2,
      total: 36,
      photo: { small: "https://media.cleany.qa/shop/…-400.webp", medium: "https://media.cleany.qa/shop/…-900.webp", large: "https://media.cleany.qa/shop/…-1600.webp" },
    },
  ],
  subtotal: 101,
  fee: 10,
  times: { placed: "…", accepted: "…", packed: "…", assigned: "…", pickedUp: null, out: null, arrived: null, delivered: null, failed: null, cancelled: null },
  stages: STAGES_EXAMPLE,
  cancel: null,
  orderFee: null,
  /** Mart delivery 8: paid by card online (null: not by card) */
  card: null,
  /** The photos the driver (or the visit's team) took when it was delivered */
  deliveryPhotos: [],
  proof: null,
  live: null,
  events: [
    { id: "1", kind: "status", status: "placed", note: null, by: { type: "customer", name: null }, at: "…" },
    { id: "2", kind: "status", status: "confirmed", note: null, by: { type: "company_user", name: "Sara" }, at: "…" },
    { id: "3", kind: "driver", status: null, note: "Rashid", by: { type: "company_user", name: "Sara" }, at: "…" },
  ],
  /** Mart delivery 7: none · requested (one under way: `open`) · partial · returned; the money given back; its returns (`list`, the order only) */
  returns: { state: "none", open: null, refunded: 0, list: [] },
  can: { accept: false, reject: true, ready: false, assign: true, collect: false },
};

// A delivery as its team member sees it in the Team app (GET /staff/deliveries/{id} and each of its steps)
const DELIVERY_EXAMPLE = {
  id: "…",
  ref: "CS-2026-0141",
  status: "out_for_delivery",
  stage: "on_the_way",
  stages: STAGES_EXAMPLE.map((s) => ({ ...s, done: s.key !== "delivered", current: s.key === "on_the_way", at: s.key === "delivered" ? null : "…" })),
  role: "driver",
  customer: { name: "Aisha", phone: "+974 5555 0101" },
  address: SHOP_ORDER_EXAMPLE.address,
  notes: "Call me when you're outside",
  delivery: SHOP_ROW_EXAMPLE.delivery,
  items: SHOP_ORDER_EXAMPLE.items,
  itemCount: 3,
  subtotal: 101,
  fee: 10,
  total: 111,
  payment: { method: "cash", status: "due" },
  times: { placed: "…", accepted: "…", packed: "…", assigned: "…", pickedUp: "…", out: "…", arrived: null, delivered: null, failed: null, cancelled: null },
  deliveryPhotos: [],
  failed: null,
  photoException: null,
  can: { pickUp: false, onTheWay: false, arrive: true, photo: true, deliver: true, fail: true, needsPhoto: true, askNoPhoto: true, collect: false },
  failReasons: [
    { key: "no_answer", name: { en: "The customer didn't answer", ar: "لم يرد العميل" }, noteRequired: false },
    { key: "wrong_address", name: { en: "The address is wrong or incomplete", ar: "العنوان خاطئ أو غير مكتمل" }, noteRequired: false },
    { key: "refused", name: { en: "The customer refused the order", ar: "رفض العميل الطلب" }, noteRequired: false },
    { key: "no_access", name: { en: "The driver couldn't reach the address", ar: "تعذّر على السائق الوصول إلى العنوان" }, noteRequired: false },
    { key: "other", name: { en: "Another reason", ar: "سبب آخر" }, noteRequired: true },
  ],
  noPhotoReasons: [
    { key: "camera", name: { en: "The phone's camera isn't working", ar: "كاميرا الهاتف لا تعمل" }, noteRequired: false },
    { key: "upload", name: { en: "The photo won't upload", ar: "تعذّر رفع الصورة" }, noteRequired: false },
    { key: "customer", name: { en: "The customer doesn't want a photo taken", ar: "لا يرغب العميل في التقاط صورة" }, noteRequired: false },
    { key: "other", name: { en: "Another reason", ar: "سبب آخر" }, noteRequired: true },
  ],
};

const ROUTES: RouteDoc[] = [
  // ---------------------------------------------------------------- applying (no login)
  {
    method: "post",
    path: "/api/v1/apply/start",
    tag: "Apply",
    access: "public",
    summary: "Confirm the applicant's email: a 6-digit code is emailed",
    body: { email: "hello@company.qa", lang: "en" },
    description:
      "The website's partner page and the Team app: companies apply without a login, and get their owner's login when Cleany approves them. Answers a `handle` the client keeps in memory: only it can use the code (15 minutes, 5 tries, 5 codes a day). An email that already has a login that signs in gets an email saying so instead of a code (the answer is the same). In development without a mail server the answer also has `devCode`.",
    example: { verify: true, email: "hello@company.qa", handle: "…", expiresInMinutes: 15 },
    errors: [["TOO_MANY_ATTEMPTS", "5 codes today for this email, or too many from this address"]],
  },
  {
    method: "post",
    path: "/api/v1/apply/resend",
    tag: "Apply",
    access: "public",
    summary: "Send a new code for the same request",
    body: { email: "hello@company.qa", handle: "…" },
    description: "Without the matching handle it does nothing (and answers the same).",
    example: { ok: true },
    errors: [["TOO_MANY_ATTEMPTS", "5 codes today"]],
  },
  {
    method: "post",
    path: "/api/v1/apply/verify",
    tag: "Apply",
    access: "public",
    status: 201,
    summary: "The code: the applicant token, and this email's application (a new draft the first time)",
    body: { email: "hello@company.qa", code: "123456", handle: "…" },
    description:
      "The token (24 hours; then a new code) opens the application on the /apply endpoints: `Authorization: Bearer <token>`. The same email opens the same application from any device: to finish it, answer Cleany's questions, apply again after a decline, or ask again for the link to set the password once approved.",
    example: { token: "eyJhbGciOiJIUzI1NiJ9…", expiresIn: 86400, application: "the same as GET /apply/application" },
    errors: [
      ["BAD_CODE", "Wrong code, or the handle doesn't match"],
      ["CODE_EXPIRED", "More than 15 minutes: resend"],
      ["TOO_MANY_ATTEMPTS", "5 wrong codes: start again"],
      ["HAS_LOGIN", "This email has a login that signs in: sign in on the dashboard"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/apply/options",
    tag: "Apply",
    access: "public",
    summary: "What the application form offers: the catalogue's categories and areas, the kit's lists, the documents and their limits",
    example: {
      categories: [{ key: "residential_cleaning", family: "cleaning", nameEn: "Residential Cleaning", nameAr: "تنظيف المنازل" }],
      areas: [{ key: "lusail", nameEn: "Lusail", nameAr: "لوسيل" }],
      companyTypes: [{ key: "wll", en: "W.L.L. (limited liability company)", ar: "ذ.م.م" }],
      cities: [{ key: "doha", en: "Doha", ar: "الدوحة" }],
      employees: [{ key: "11_50", en: "11–50", ar: "11–50" }],
      days: [{ key: "sat_thu", en: "Saturday to Thursday", ar: "من السبت إلى الخميس" }],
      emergency: [{ key: "24_7", en: "Yes, 24/7", ar: "نعم، على مدار الساعة" }],
      documents: [{ kind: "cr", required: true, multiple: false, en: "Commercial Registration certificate", ar: "شهادة السجل التجاري" }],
      upload: { maxMb: 10, maxFiles: 12, types: ["pdf", "jpg", "jpeg", "png", "webp"] },
      team: { email: "partners@cleany.qa", phone: "+974 3133 3973" },
      terms: { version: 1, titleEn: "Partner terms", titleAr: "شروط الشركاء", publishedAt: "2026-11-25T08:00:00.000Z" },
    },
    description: "`documents[].required`: the CR certificate and the trade licence must be uploaded before sending (25 November 2026). `terms`: the Partner terms to accept when sending (their text: GET /apply/terms); null when none is published.",
  },
  {
    method: "get",
    path: "/api/v1/apply/terms",
    tag: "Apply",
    access: "public",
    summary: "The Partner terms in force, in English and Arabic: what an applicant reads and accepts before sending",
    example: { version: 1, titleEn: "Partner terms", titleAr: "شروط الشركاء", bodyEn: "These Partner terms apply when…", bodyAr: "تسري شروط الشركاء هذه…", publishedAt: "2026-11-25T08:00:00.000Z" },
    description: "Published by Cleany's team in the dashboard (Content -> Legal pages -> Partner terms); a new version applies to the applications sent after it. Plain text: a blank line starts a new paragraph.",
    errors: [["TERMS_NOT_FOUND", "None published yet"]],
  },
  {
    method: "get",
    path: "/api/v1/apply/application",
    tag: "Apply",
    access: "applicant",
    summary: "The application: where it stands, its fields, documents and what's missing",
    description:
      "`status` is the partner kit's (draft → submitted → under_review / info_required → approved → … → active, or declined), `stage` its 1–10 step. `editable`: before sending it, when Cleany asks for information, or to apply again after a decline. `gaps`: what's missing before sending (required fields, the contact's QID too; `crNumber` and `contactQid` when given in the wrong form; `doc_cr` and `doc_trade` until the CR certificate and the trade licence are uploaded). The CR number and the other documents are optional. `request` is Cleany's message while `info_required`; `declined` the reason, when given. `login` once approved: `invited` (the emailed link sets the password: POST /apply/welcome sends it again) or `active` (sign in on the dashboard).",
    example: APPLICATION_EXAMPLE,
  },
  {
    method: "put",
    path: "/api/v1/apply/application",
    tag: "Apply",
    access: "applicant",
    summary: "Save the application as it is filled in (any of its fields; nothing is sent)",
    body: { legalName: "Rawda Technical Services W.L.L.", crNumber: "201987", contactQid: "28763400123", categories: ["ac_maintenance", "plumbing"], areas: ["al_waab"], hours: { days: "sat_thu", from: "07:00", to: "19:00" } },
    description: "The contact email is the email the applicant confirmed: it isn't changed here.",
    example: "the same as GET /apply/application",
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["CATEGORY_NOT_FOUND", "Not one of the catalogue's categories"],
      ["AREA_NOT_FOUND", "Not one of Cleany's areas"],
      ["CR_TAKEN", "Another company applied with this CR number"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/documents",
    tag: "Apply",
    access: "applicant",
    status: 201,
    summary: "Add a document (CR certificate, trade licence, company profile, licence, other; all optional): PDF, JPG, PNG or WebP, 10 MB, 12 at most",
    multipart: {
      kind: "cr · trade · profile · license · other",
      file: "the document (its type is read from its content)",
      expiresOn: "the CR certificate's or trade licence's last valid day, YYYY-MM-DD, after today (optional; ignored for the others)",
    },
    description:
      "While the application can be changed. The CR certificate, the trade licence and the company profile are one each: a new one replaces the old. Documents are private: Cleany's team opens them. Delivery 7: the CR certificate and the trade licence expire; without `expiresOn` their date is missing until the company (GET /documents) or Cleany's team adds it.",
    example: { id: "…", kind: "cr", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", removable: true, expiresOn: "2027-03-31" },
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["EXPIRY_INVALID", "expiresOn isn't a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "expiresOn is today or before"],
      ["EXPIRY_TOO_FAR", "expiresOn is more than 10 years away"],
      ["FILE_NOT_ALLOWED", "Not a PDF or a picture"],
      ["FILE_TOO_LARGE", "Over 10 MB"],
      ["TOO_MANY_FILES", "12 documents already"],
    ],
  },
  {
    method: "delete",
    path: "/api/v1/apply/documents/{id}",
    tag: "Apply",
    access: "applicant",
    summary: "Remove a document (while the application can be changed)",
    example: { id: "…" },
    errors: [
      ["APPLICATION_LOCKED", "It is with Cleany's team"],
      ["DOCUMENT_NOT_FOUND", "No such document"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/submit",
    tag: "Apply",
    access: "applicant",
    summary: "Send the application to Cleany (or send it again after a decline)",
    body: { consent: true, termsVersion: 1 },
    description: "`termsVersion`: the Partner terms' version the applicant read (GET /apply/options -> terms.version); the company keeps it. Required (from 25 November 2026) before sending: the contact's QID, the CR certificate and the trade licence (`gaps`: contactQid, doc_cr, doc_trade).",
    example: "the same as GET /apply/application, status submitted",
    errors: [
      ["CONSENT_REQUIRED", "consent isn't true"],
      ["APPLICATION_INCOMPLETE", "Something's missing (see gaps)"],
      ["TERMS_OUTDATED", "termsVersion isn't the Partner terms in force (or is missing): show them again"],
      ["WRONG_STEP", "It was sent already"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/reply",
    tag: "Apply",
    access: "applicant",
    summary: "Answer Cleany's request for information (with documents uploaded first)",
    body: { message: "Here is our municipality licence.", documentIds: ["…"] },
    example: "the same as GET /apply/application, status under_review",
    errors: [
      ["WRONG_STEP", "Cleany didn't ask for information"],
      ["APPLICATION_INCOMPLETE", "Something's missing (see gaps)"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/apply/welcome",
    tag: "Apply",
    access: "applicant",
    summary: "Approved: email the link to set the owner's password again (the earlier link stops)",
    description: "`sent: false, login: \"active\"` when the password is set already: sign in on the dashboard. 3 an hour. In development without a mail server the answer also has `devLink`.",
    example: { sent: true },
    errors: [
      ["WRONG_STEP", "Not approved"],
      ["TOO_MANY_ATTEMPTS", "3 in the last hour"],
    ],
  },
  // ---------------------------------------------------------------- sign-in
  {
    method: "post",
    path: "/api/v1/auth/login",
    tag: "Sign-in",
    access: "public",
    summary: "Sign in",
    body: { email: "ops@sidra.qa", password: "cleany123" },
    description:
      "Answers the tokens and the account. A company's logins come with Cleany's approval (there is no sign-up: companies apply on /apply) and stop when it is declined. Send `X-Platform` and `X-Device-Id` from the Team app (its sign-ins show as the app's).",
    example: TOKENS_EXAMPLE,
    errors: [
      ["INVALID_CREDENTIALS", "Wrong email or password"],
      ["NOT_APPROVED_YET", "The company's application isn't approved yet"],
      ["COMPANY_DECLINED", "The company was declined: it can apply again on the website"],
      ["ACCOUNT_SUSPENDED", "The login is suspended"],
      ["TOO_MANY_ATTEMPTS", "8 wrong passwords: wait 15 minutes"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/refresh",
    tag: "Sign-in",
    access: "public",
    summary: "A new access token for the refresh token (which is replaced)",
    body: { refreshToken: "…" },
    description: "Access tokens last 15 minutes, refresh tokens 30 days from the last use. Using an old refresh token again ends the whole sign-in (SESSION_ENDED).",
    example: { accessToken: "…", expiresIn: 900, refreshToken: "…", refreshExpiresAt: "…" },
    errors: [["SESSION_ENDED", "Signed out, expired or reused: sign in again (HTTP 401)"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/logout",
    tag: "Sign-in",
    access: "signedIn",
    summary: "Sign out (this sign-in, or `everywhere`)",
    body: { everywhere: false },
    example: { ok: true },
  },
  {
    method: "post",
    path: "/api/v1/auth/forgot-password",
    tag: "Sign-in",
    access: "public",
    summary: "Email a link to choose a new password",
    body: { email: "ops@sidra.qa" },
    description: "Always `{ ok: true }`. The link (the dashboard's /company/reset-password?token=…) works for 3 days, once.",
    example: { ok: true },
    errors: [["TOO_MANY_ATTEMPTS", "3 links an hour"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/confirm-email",
    tag: "Sign-in",
    access: "public",
    summary: "Confirm the company's new contact email, from the link Cleany's team had sent to it (the dashboard's /company/confirm-email?token=…)",
    body: { token: "…" },
    description: "The contact email changes, and so do the company's logins that had the old one (sign in with the new one). The old address is told. Answers `{ email, company, applying }`: `applying` when the company has no login yet (its application is on the website).",
    example: { email: "office@sidra.qa", company: "Sidra Cleaning", applying: false },
    errors: [
      ["BAD_LINK", "Used, replaced, cancelled or more than 3 days old"],
      ["EMAIL_IN_USE", "Another company took this email meanwhile"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/reset-password",
    tag: "Sign-in",
    access: "public",
    summary: "Choose a new password from the emailed link, and sign in",
    body: { token: "…", password: "shine2026" },
    description: "Every other sign-in of the login ends. Answers the tokens and the account.",
    example: TOKENS_EXAMPLE,
    errors: [
      ["BAD_LINK", "Used, replaced or more than 3 days old"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  // ---------------------------------------------------------------- the account
  {
    method: "get",
    path: "/api/v1/me",
    tag: "Account",
    access: "signedIn",
    summary: "The login, its company, the activation checklist and whether customers can see it",
    description:
      "`checklist`: applied · documents (approved) · agreement (verified) · funded (the activation amount in the wallet) · activated (by Cleany); `ready` when only Cleany's Activate is left; `needed` is what's missing in the wallet. `visible`: published, active and a balance above zero. `company.shop`: true for a company that runs a shop on Cleany (Cleany's own company; a partner shop's, C170): its /shop/orders and the deliveries; false otherwise (those answer `NO_SHOP`). `company.stores`: its shops `{ id, nameEn, nameAr, active }`. `company.offersServices` (Cleany Mart step 6): false for a company that only runs a shop: no bookings, schedule, hours, services, profile or reviews (`user.can.bookings` false), `visible` once one of its shops is live.",
    example: ME_EXAMPLE,
  },
  {
    method: "patch",
    path: "/api/v1/me",
    tag: "Account",
    access: "signedIn",
    summary: "Change my name (and in Arabic: `nameAr`), mobile number or language",
    body: { name: "Hamad Al Kuwari", nameAr: "حمد الكواري", phone: "+974 5512 0001", lang: "ar" },
    example: ME_EXAMPLE,
  },
  {
    method: "post",
    path: "/api/v1/me/password",
    tag: "Account",
    access: "signedIn",
    summary: "Change my password (every other sign-in ends)",
    body: { currentPassword: "cleany123", newPassword: "shine2026" },
    example: { ok: true },
    errors: [
      ["WRONG_PASSWORD", "The current password isn't right"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  {
    method: "get",
    path: "/api/v1/me/emails",
    tag: "Account",
    access: "signedIn",
    summary: "Email notices (after delivery 8): the shop notices this login also gets by email, each on or off",
    description:
      "Only the kinds the login's role covers, in a company that runs a shop: the shop orders' logins (owner, manager, branch manager, orders) get `shop_new` (a new order), `shop_cancelled` (the customer or Cleany cancelled it), `shop_late` (running late), `shop_complaint` and `shop_return_new` (a new return); the products and stock logins (owner, manager, branch manager, products) `shop_low_stock` (a partner's shop; Cleany's own shop's stock is kept in Cleany's dashboard). A login kept to some branches gets its branches' only (an order's branch; the branch whose stock change made a product low). `area`: shopOrders · stock; `title` and `description` in `Accept-Language`; `email`: where they go. All on until the login turns one off. Each goes within a minute of its notice, in the login's language, with a button that opens the page; the bell and the Team app get every notice whatever this says. Empty `items`: none for this role (accounts) or no shop.",
    example: {
      email: "ops@sidra.qa",
      items: [
        { key: "shop_new", area: "shopOrders", title: "New orders", description: "A customer placed an order: accept it and choose who delivers it.", enabled: true },
        { key: "shop_cancelled", area: "shopOrders", title: "Cancelled orders", description: "The customer or Cleany cancelled an order.", enabled: true },
        { key: "shop_late", area: "shopOrders", title: "Orders running late", description: "An order 10 minutes past the time its customer was given.", enabled: false },
        { key: "shop_complaint", area: "shopOrders", title: "Complaints", description: "A customer wrote to Cleany about an order.", enabled: true },
        { key: "shop_return_new", area: "shopOrders", title: "New returns", description: "A customer asked to return items: accept or reject it.", enabled: true },
        { key: "shop_low_stock", area: "stock", title: "Low stock", description: "A product is running low or out of stock.", enabled: true },
      ],
    },
  },
  {
    method: "patch",
    path: "/api/v1/me/emails",
    tag: "Account",
    access: "signedIn",
    summary: "Turn one of the login's email notices on or off (answers the list, as GET /me/emails)",
    body: { key: "shop_late", enabled: false },
    example: "the list, as GET /me/emails",
    errors: [["NOT_ALLOWED", "A kind the login's role doesn't get by email"]],
  },
  {
    method: "post",
    path: "/api/v1/devices/register",
    tag: "Account",
    access: "signedIn",
    summary: "The Team app's install and push token (headers X-Device-Id and X-Platform)",
    description: "The company's notices (GET /notices, not the wallet's) go to every active login's installs. Each new notice is pushed within about a minute (Firebase project cleany-ea0f7), in the install's language (X-Accept-Language / the locale sent here), with the iPhone badge = unread notices. The push `data`: the notice's own `data` keys (strings), `noticeId`, `kind` and `source: team_app`; on tap, open the notice and POST its read.",
    body: { fcmToken: "fcm-token-from-firebase…" },
    example: { ok: true },
    errors: [["INVALID_DEVICE_HEADERS", "X-Device-Id or X-Platform missing"]],
  },
  // ---------------------------------------------------------------- notices
  {
    method: "get",
    path: "/api/v1/notices",
    tag: "Notices",
    access: "signedIn",
    summary: "The company's inbox, newest first",
    description:
      "`kind` says what happened; `data.bookingId` (with orders) opens the order. Orders: `order_new` (a new request: accept it, or book the site visit), " +
      "`cancel_requested` (the customer asks to cancel), `order_rescheduled` (the customer moved it: accept it again), `quote_accepted` / `quote_declined` " +
      "(the customer's answer to the final quotation), `review_added`, `staff_issue` (a team member reported an issue; `data.staffId`), " +
      "`cancel_decided_by_cleany`. The wallet's notices (transfers, funds, adjustments, low balance, order fees) aren't listed here (the Team app has no wallet), nor counted in `unread` or `GET /me`'s `unreadNotices`; the dashboard's company pages send `X-Client: dashboard` and get them too. Older requests: " +
      "`visit_approved` / `visit_declined`. Cleany Shop (Cleany's own company only; `data.shopOrderId` opens the order, GET /shop/orders/{id}): " +
      "`shop_new` (a new order: accept it and choose who delivers it), `shop_cancelled` (the customer or Cleany's team cancelled it), `shop_moved` " +
      "(the visit it was coming with was cancelled: it goes out in a delivery window now, so choose who delivers it), `shop_unpaid` (delivered, but " +
      "the payment wasn't collected: it's still owed). After delivery 8, any shop of the company: `shop_late` (an order running late, 10 minutes past the time the customer was given: how late, and where it is; once per order; the customer is told too), `shop_no_photo` (a driver can't take the delivery photo: approve or refuse delivering it without one, POST /shop/orders/{id}/no-photo), `shop_complaint` (a customer wrote to Cleany about an order: read it on the order, `complaints`). After delivery 8 too, the shop notices `shop_new`, `shop_cancelled`, `shop_late`, `shop_complaint`, `shop_return_new` and `shop_low_stock` (`data.branchId`: the branch whose stock change made it low) also go by email to the logins whose role covers them, each login's choice: GET|PATCH /me/emails. Cleany Mart delivery 7, a shop's returns (`data.shopReturnId` opens the return, GET /shop/returns/{id}; " +
      "`data.shopOrderId`, `ref`: RT-…, `order`: CS-…): `shop_return_new`, `shop_return_escalated` (the customer took your rejection to Cleany), " +
      "`shop_return_decided` (Cleany's decision), `shop_return_cancelled` (by the customer), `shop_return_failed` (the pickup failed).",
    query: ["limit", "before"],
    example: { notices: [{ id: "…", kind: "transfer_received", title: "Transfer received for checking", body: "QAR 200.00 · FT-26-118233…", data: {}, read: false, createdAt: "…" }], unread: 1, more: false },
  },
  { method: "post", path: "/api/v1/notices/{id}/read", tag: "Notices", access: "signedIn", summary: "Mark one notice read (the push the login tapped: its `noticeId`); answers the unread count left", example: { id: "…", unread: 3 }, errors: [["NOTICE_NOT_FOUND", "Not this company's notice"]] },
  { method: "post", path: "/api/v1/notices/read-all", tag: "Notices", access: "signedIn", summary: "Mark every notice read", example: { unread: 0 } },
  // ---------------------------------------------------------------- services & prices
  {
    method: "get",
    path: "/api/v1/services",
    tag: "Services & prices",
    access: "signedIn",
    summary: "The company's categories, each with its wallet and the catalogue's services, and the company's own service and price for each",
    description:
      "Each service and catalogue type has `icon` (the catalogue's icon key, as in the customer app; null when none). A category is `open` while its wallet holds money (Cleany's own company: always): only then do its services show in the app (`live`), and only then can they be changed. `service` is null for a catalogue service the company doesn't offer. `priceTypes`: the ways the service can be priced (the booking form estimates only `pricing: estimate` services, which can be hourly or fixed).",
    example: {
      company: { kind: "partner", materialsPerHour: 12 },
      categories: [
        {
          key: "residential_cleaning",
          family: "cleaning",
          nameEn: "Residential Cleaning",
          nameAr: "تنظيف المنازل",
          isActive: true,
          balance: 423,
          open: true,
          types: [
            {
              key: "res_regular",
              nameEn: "Regular home cleaning",
              pricing: "estimate",
              priceTypes: ["hourly", "fixed", "from", "quote"],
              minHours: 2,
              isActive: true,
              service: { id: "…", priceType: "hourly", price: 37, minHours: 2, isActive: true, reviewStatus: "approved", pendingChanges: null, reviewNote: null, live: true },
            },
          ],
        },
      ],
    },
  },
  {
    method: "post",
    path: "/api/v1/services",
    tag: "Services & prices",
    access: "signedIn",
    status: 201,
    summary: "Offer a catalogue service, at your price: it waits for Cleany's approval",
    body: { typeKey: "res_postfinish", priceType: "hourly", price: 58, minHours: 4, nameEn: "After-finishing cleaning", isActive: true },
    description: "Name and description default to the catalogue's. `price` (QAR, 1–100,000) for hourly, fixed and from; `minHours` (0.5–12) for hourly and fixed. Cleany's own company needs no approval.",
    example: { id: "…", typeKey: "res_postfinish", priceType: "hourly", price: 58, reviewStatus: "pending", live: false },
    errors: [
      ["SERVICE_TYPE_NOT_FOUND", "Not in the catalogue (or switched off)"],
      ["CATEGORY_NOT_YOURS", "The company doesn't work in its category"],
      ["CATEGORY_CLOSED", "The category's wallet is empty: move money to it first"],
      ["SERVICE_EXISTS", "The company already offers it"],
      ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"],
      ["PRICE_REQUIRED", "No price for hourly, fixed or from"],
      ["PRICE_RANGE", "Outside QAR 1–100,000, or more than 2 decimals"],
      ["MIN_HOURS_RANGE", "Outside 0.5–12, or not in quarter hours"],
    ],
  },
  {
    method: "patch",
    path: "/api/v1/services/{id}",
    tag: "Services & prices",
    access: "signedIn",
    summary: "Change a service: price and on/off go live at once; a new name or description waits for Cleany",
    body: { price: 38.5, isActive: true, nameEn: "Weekly home cleaning" },
    description:
      "On a live service the new name or description waits in `pendingChanges` while customers keep the current text (sending the current text again drops it). A service waiting or turned down changes as it is and is sent (again) to Cleany.",
    example: { id: "…", price: 38.5, nameEn: "Regular home cleaning", pendingChanges: { nameEn: "Weekly home cleaning" }, submittedAt: "…", live: true },
    errors: [
      ["SERVICE_NOT_FOUND", "Not one of the company's services"],
      ["CATEGORY_CLOSED", "The category's wallet is empty: a closed category is read-only"],
      ["PRICE_TYPE_NOT_AVAILABLE", "Hourly or fixed for a service priced by quotation"],
      ["PRICE_REQUIRED", "No price for hourly, fixed or from"],
      ["PRICE_RANGE", "Outside QAR 1–100,000"],
      ["MIN_HOURS_RANGE", "Outside 0.5–12"],
    ],
  },
  {
    method: "delete",
    path: "/api/v1/services/{id}",
    tag: "Services & prices",
    access: "signedIn",
    summary: "Stop offering a service (kept for past orders)",
    example: { id: "…" },
    errors: [
      ["SERVICE_NOT_FOUND", "Not one of the company's services"],
      ["CATEGORY_CLOSED", "The category's wallet is empty"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/services/materials",
    tag: "Services & prices",
    access: "signedIn",
    summary: "The company's price for cleaning materials, per worker-hour (when it brings them)",
    body: { materialsPerHour: 12 },
    example: { materialsPerHour: 12 },
  },
  // ---------------------------------------------------------------- paid promotion (25 November 2026)
  {
    method: "get",
    path: "/api/v1/promotion",
    tag: "Promotion",
    access: "signedIn",
    summary: "The company's promotion: how it shows in the app now, the prices, its main wallet, the promotions running or to come, and the last ones",
    description: "Featured or Premium puts the company and its services above the others in the app (premium first) until it ends, by itself. `listing`: what customers see now (the higher of `cleanyListing`, set by Cleany's team, and a promotion running). `live`: customers can find it now (a promotion only shows what's live). `canBuy`: false for Cleany's own company. Each promotion's `status`: upcoming · running · ended · cancelled; `source`: purchase (its wallet paid) · cleany (given free by Cleany's team). The logins that see the wallet (owner, manager, accounts).",
    example: { listing: "featured", cleanyListing: "standard", prices: { featured: { week: 150, month: 450 }, premium: { week: 300, month: 900 } }, periods: { week: 7, month: 30 }, wallet: 820, canBuy: true, live: true, current: [{ id: "…", ref: "PR-2026-0001", level: "featured", period: "week", days: 7, startsAt: "2026-11-25T10:00:00.000Z", endsAt: "2026-12-02T10:00:00.000Z", price: 150, source: "purchase", note: "", status: "running", createdAt: "…", cancelledAt: null, cancelReason: null }], past: [] },
  },
  {
    method: "post",
    path: "/api/v1/promotion",
    tag: "Promotion",
    access: "signedIn",
    summary: "Buy a promotion: Featured or Premium for a week (7 days) or a month (30 days), paid from the main wallet",
    body: { level: "featured", period: "week" },
    description: "Its price (GET /promotion -> prices) is taken from the main wallet at once (a wallet row of kind `promotion`). It starts now, or when the company's last one of the same level ends; it stops by itself. Only Cleany's team can cancel one (a paid one not started yet is refunded). The logins that spend the wallet's money (owner, accounts). Answers 201 with the promotion.",
    errors: [
      ["WALLET_TOO_LOW", "The main wallet holds less than the price: add funds first"],
      ["CLEANY_LISTING", "Cleany's own company: its listing is Cleany's team's to set"],
      ["VALIDATION_ERROR", "level: featured · premium; period: week · month"],
    ],
  },
  // ---------------------------------------------------------------- wallets
  {
    method: "get",
    path: "/api/v1/wallets",
    tag: "Wallets",
    access: "signedIn",
    summary: "The main wallet and one per category, with what each holds",
    description:
      "Money arrives in the main wallet; a category is open while its wallet holds money, and each order's fee comes from it. `needed: false` for Cleany's own company. " +
      "Mart delivery 8, part 2: `cards`, the shop's card sales (null: none yet). Once a card order is delivered, its total goes into the main wallet (an `order_payment` row with `payableAt`: the company's payout days after delivery); a return refunded to the card comes back out (a `refund` of that row). `payableNow`: what Cleany can pay out now (the card money past its date, less returns and payouts, at most the main wallet's balance); `due`; `coming` (not payable yet) and `nextAt`; `paidOut`; `orders`.",
    example: {
      needed: true,
      total: 814.42,
      main: { balance: 150 },
      categories: [{ key: "office_cleaning", nameEn: "Office Cleaning", nameAr: "تنظيف المكاتب", isActive: true, yours: true, balance: 0, open: false }],
      pendingDeposits: { count: 1, amount: 200 },
      cards: { payableNow: 92, due: 92, coming: 46, nextAt: "2026-12-08T10:12:00.000Z", paidOut: 0, orders: 3 },
      canMove: true,
    },
  },
  {
    method: "post",
    path: "/api/v1/wallets/move",
    tag: "Wallets",
    access: "signedIn",
    summary: "Move money between the main wallet and a category (or between two categories)",
    body: { from: "main", to: "office_cleaning", amount: 25, note: "Opening office cleaning" },
    description: "Two rows in the ledger (out of one wallet, into the other) with the same move id. Only the money already in the wallet can move (bank transfers waiting for Cleany can't).",
    example: { move: { id: "…", amount: 25, from: "main", to: "office_cleaning", refs: ["TX-2026-00020", "TX-2026-00021"] }, wallets: "the same as GET /wallets" },
    errors: [
      ["NOT_ENOUGH_MONEY", "The wallet it comes from holds less"],
      ["CATEGORY_NOT_YOURS", "Money can only go to the company's own categories"],
      ["CATEGORY_NOT_FOUND", "No such category"],
      ["WALLET_NOT_NEEDED", "Cleany's own company has no wallets"],
    ],
  },
  // ---------------------------------------------------------------- the partner program: the application
  {
    method: "get",
    path: "/api/v1/application/options",
    tag: "Application",
    access: "signedIn",
    summary: "The same as GET /apply/options, for a signed-in company (the labels of what it applied with)",
    example: "the same as GET /apply/options",
  },
  {
    method: "get",
    path: "/api/v1/application",
    tag: "Application",
    access: "signedIn",
    summary: "The company's application as it was sent (read only: a company signs in once it's approved)",
    example: "the same as GET /apply/application, status approved or later",
  },
  {
    method: "get",
    path: "/api/v1/timeline",
    tag: "Application",
    access: "signedIn",
    summary: "The company's timeline: every step of its application, agreement, profile, account and transfers (newest first)",
    example: { events: [{ id: "…", kind: "info_requested", actor: { type: "admin", name: "Cleany" }, message: "Please add your licence.", data: {}, createdAt: "…" }] },
  },
  {
    method: "get",
    path: "/api/v1/files/{id}",
    tag: "Application",
    access: "signedIn",
    summary: "One of the company's private files: a document, its agreement's signature, a transfer slip (the file itself)",
    errors: [["FILE_NOT_FOUND", "No such file of this company"]],
  },
  // ---------------------------------------------------------------- documents that expire (delivery 7)
  {
    method: "get",
    path: "/api/v1/documents",
    tag: "Documents",
    access: "signedIn",
    summary: "The company's documents in force, and its CR certificate's and trade licence's dates and renewals (owners and managers)",
    description:
      "`documents`: every document in force (open one with GET /files/{id}); the CR certificate and the trade licence with `expiresOn` (their last valid day; null: not given yet), `expiry` (missing · expired · expiring: within 30 days, its last day included · valid) and `daysLeft` (0 on the last day; negative once it has passed); after delivery 8, `number`: the trade licence's number (null: not given; always null for the CR certificate, whose number is the company's CR number). " +
      "`expiring`: one entry each for `cr` and `trade`: `current` (the one in force, or null), `renewal` (the one sent: `pending` while Cleany's team reviews it, or `rejected` with `note` saying why; null) and `can` (`renew`: send the renewed one; `addDate`: add the missing date; `addNumber`: add the trade licence's missing number). `current` and `renewal` have `number` too. " +
      "The company is reminded 30 and 7 days before and on the last day (notices `document_expiring`, `document_expired` when the date came late; `document_renewed`, `document_rejected` after the review). An expired document changes nothing by itself: Cleany's team decides. `today`: Qatar's day.",
    example: {
      documents: [
        { id: "…", kind: "cr", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", expiresOn: "2026-12-15", expiry: "expiring", daysLeft: 22, number: null },
        { id: "…", kind: "trade", name: "Trade licence.pdf", mimeType: "application/pdf", sizeBytes: 120400, createdAt: "…", expiresOn: "2027-06-30", expiry: "valid", daysLeft: 218, number: "TL-2025-48812" },
      ],
      expiring: [
        {
          kind: "cr",
          current: { id: "…", name: "CR 2026.pdf", mimeType: "application/pdf", sizeBytes: 182044, createdAt: "…", expiresOn: "2026-12-15", expiry: "expiring", daysLeft: 22, number: null },
          renewal: { id: "…", name: "CR 2027.pdf", mimeType: "application/pdf", sizeBytes: 190210, createdAt: "…", expiresOn: "2027-12-15", number: null, status: "pending", note: null, reviewedAt: null, open: true },
          can: { renew: true, addDate: false, addNumber: false },
        },
        {
          kind: "trade",
          current: { id: "…", name: "Trade licence.pdf", mimeType: "application/pdf", sizeBytes: 120400, createdAt: "…", expiresOn: "2027-06-30", expiry: "valid", daysLeft: 218, number: "TL-2025-48812" },
          renewal: null,
          can: { renew: true, addDate: false, addNumber: false },
        },
      ],
      today: "2026-11-23",
    },
  },
  {
    method: "post",
    path: "/api/v1/documents/renew",
    tag: "Documents",
    access: "signedIn",
    status: 201,
    summary: "Send the renewed CR certificate or trade licence, with its new date: Cleany's team reviews it (the one in force stays until then)",
    multipart: {
      kind: "cr · trade",
      file: "the document: PDF, JPG, PNG or WebP, 10 MB",
      expiresOn: "its last valid day, YYYY-MM-DD, after today",
      number: "after delivery 8, a trade licence's number as it shows it (optional; none: the one in force's)",
    },
    description:
      "A renewal sent before and still waiting is replaced. Approved, it becomes the document in force with its date (`document_renewed`); rejected, the company reads why (`document_rejected`, and `renewal.note`) and sends it again. A company without one in force sends its first one the same way. A trade licence's `number`: up to 40 letters, digits, spaces and - / . (Cleany's team can correct it when it reviews it).",
    example: "the same as GET /documents",
    errors: [
      ["EXPIRY_REQUIRED", "No expiresOn"],
      ["EXPIRY_INVALID", "expiresOn isn't a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "expiresOn is today or before"],
      ["EXPIRY_TOO_FAR", "expiresOn is more than 10 years away"],
      ["NUMBER_INVALID", "number: up to 40 letters, digits, spaces and - / ."],
      ["NUMBER_NOT_TAKEN", "A number for the CR certificate (its number is the company's CR number)"],
      ["FILE_REQUIRED", "No file"],
      ["FILE_NOT_ALLOWED", "Not a PDF or a picture"],
      ["FILE_TOO_LARGE", "Over 10 MB"],
      ["APPLYING", "Still applying: the application takes its documents"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/documents/{id}/expiry",
    tag: "Documents",
    access: "signedIn",
    summary: "Add the missing date of the CR certificate or trade licence in force (once: then Cleany's team corrects it)",
    body: { expiresOn: "2027-03-31" },
    example: "the same as GET /documents",
    errors: [
      ["DOCUMENT_NOT_FOUND", "Not the company's CR certificate or trade licence in force"],
      ["EXPIRY_SET", "It has its date already: send the renewed one"],
      ["EXPIRY_INVALID", "Not a date (YYYY-MM-DD)"],
      ["EXPIRY_PAST", "Today or before: send the renewed one"],
      ["EXPIRY_TOO_FAR", "More than 10 years away"],
    ],
  },
  {
    method: "put",
    path: "/api/v1/documents/{id}/number",
    tag: "Documents",
    access: "signedIn",
    summary: "Add the missing number of the trade licence in force (after delivery 8; once: then Cleany's team corrects it)",
    body: { number: "TL-2025-48812" },
    example: "the same as GET /documents",
    errors: [
      ["DOCUMENT_NOT_FOUND", "Not the company's CR certificate or trade licence in force"],
      ["NUMBER_SET", "It has its number already"],
      ["NUMBER_REQUIRED", "No number"],
      ["NUMBER_INVALID", "Up to 40 letters, digits, spaces and - / ."],
      ["NUMBER_NOT_TAKEN", "The CR certificate: its number is the company's CR number"],
    ],
  },
  // ---------------------------------------------------------------- the agreement
  {
    method: "get",
    path: "/api/v1/agreement",
    tag: "Agreement",
    access: "signedIn",
    summary: "The Cleany Partnership Agreement: its terms, the text in English and Arabic with the company's values, and its status",
    description:
      "`agreement` is null until Cleany sends it. `status`: sent (to sign) · signed (Cleany checks it) · corrections (sign again: see `corrections.note`) · verified (in force). Before signing, `details` hold the application's values to check. Cleany Mart step 6: a company that runs a shop signs the Cleany Mart annex with it (`document.annex`: its title, intro and clauses; its shops and Cleany's fee on each); one that only runs a shop has its shop's purpose instead of the services clauses. `update`: an updated agreement for a company whose agreement is in force (the annex for a shop added later, new terms): it's signed the same way, and the one in force (in `history` once replaced) stays until Cleany verifies the new one.",
    example: {
      partnerStatus: "contract_sent",
      agreement: {
        id: "…",
        status: "sent",
        terms: { commissionPct: 15, settlementDays: 14, noticeDays: 30, termMonths: 12, startDate: "2026-11-17" },
        message: "Welcome to Cleany!",
        details: { signatoryName: "Sara Al Mannai", signatoryTitle: "Owner", legalName: "Marjan Cleaning Services W.L.L.", crNumber: "187654", address: "Old Airport Road, Doha", bankName: "", accountName: "", iban: "", swift: "" },
        document: {
          version: 1,
          title: { en: "Cleany Partnership Agreement", ar: "اتفاقية شراكة كليني" },
          parties: { en: "This agreement is made on…", ar: "…" },
          clauses: [{ h: { en: "Purpose", ar: "الغرض" }, p: { en: "…", ar: "…" } }],
          annex: { title: { en: "Annex: Cleany Mart", ar: "ملحق: كليني مارت" }, intro: { en: "This annex covers the Partner's shop on Cleany Mart: Marjan Mart (12%).", ar: "…" }, clauses: [{ h: { en: "Products", ar: "المنتجات" }, p: { en: "…", ar: "…" } }] },
        },
        canSign: true,
        update: false,
      },
      history: [],
    },
  },
  {
    method: "get",
    path: "/api/v1/agreement/pdf",
    tag: "Agreement",
    access: "signedIn",
    summary: "The signed agreement as a PDF (`?id=` for an earlier one): the text in English and Arabic, the details, the signature, the signing record, and Cleany's countersignature once verified",
    description: "A file (application/pdf). The same copy is emailed to the owners when the company signs and when Cleany verifies the agreement.",
    errors: [
      ["AGREEMENT_NOT_SIGNED", "Nothing signed yet"],
      ["PDF_UNAVAILABLE", "The server can't print PDFs right now"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/agreement/sign",
    tag: "Agreement",
    access: "signedIn",
    summary: "Sign the agreement online: the signatory, company and bank details, and the drawn signature",
    body: {
      signatoryName: "Sara Al Mannai",
      signatoryTitle: "Owner",
      legalName: "Marjan Cleaning Services W.L.L.",
      crNumber: "187654",
      address: "Old Airport Road, Building 4, Doha",
      bankName: "Qatar National Bank",
      accountName: "Marjan Cleaning Services W.L.L.",
      iban: "QA78 QNBA 0000 0000 0123 4567 8901 2",
      swift: "QNBAQAQA",
      signature: "data:image/png;base64,iVBORw0KGgo…",
      accept: true,
    },
    description:
      "What was signed is kept as it was, with a SHA-256 of the text, the details and the signature, who signed, when and from where. Cleany's team then verifies it or asks for corrections. An updated agreement (Cleany Mart step 6: `update`) is signed the same way; the company's status stays and the agreement in force stays until Cleany verifies it.",
    example: "the same as GET /agreement, status signed",
    errors: [
      ["IBAN_INVALID", "Not a Qatari IBAN (29 characters, QA…, a correct checksum)"],
      ["SWIFT_INVALID", "Not 8 or 11 letters and digits"],
      ["SIGNATURE_INVALID", "No signature drawn"],
      ["CONSENT_REQUIRED", "accept isn't true"],
      ["AGREEMENT_NOT_FOUND", "No agreement to sign"],
    ],
  },
  // ---------------------------------------------------------------- the profile
  {
    method: "get",
    path: "/api/v1/profile",
    tag: "Profile",
    access: "signedIn",
    summary: "The company's public profile, what waits for Cleany, and what's missing before it can be sent",
    description:
      "`status`: draft · in_review (sent, never published) · published · changes_in_review. Once published, changes wait in `pending` (fields, and new pictures) while customers see `live`. `gaps`: name, about, logo, categories, services, areas, hours, contact.",
    example: {
      status: "draft",
      editable: true,
      published: false,
      profile: { nameEn: "Marjan Cleaning Services", nameAr: "مرجان لخدمات التنظيف", taglineEn: "", taglineAr: "", aboutEn: "", aboutAr: "", color: null, areas: ["al_wakrah"], hours: { days: "sat_thu", from: "09:00", to: "18:00" }, emergency: "no", website: "" },
      live: null,
      pending: null,
      pictures: { logo: null, cover: null, logoPending: null, coverPending: null },
      contact: { name: "Sara Al Mannai", title: "Owner", phone: "+974 5512 0002", email: "hello@marjan.qa" },
      gaps: ["about", "logo", "services"],
      canSubmit: false,
    },
  },
  {
    method: "put",
    path: "/api/v1/profile",
    tag: "Profile",
    access: "signedIn",
    summary: "Change the profile (once the agreement is verified): a published one's changes wait for Cleany",
    body: { taglineEn: "Spotless homes", aboutEn: "…", aboutAr: "…", color: "#3E7C6B", areas: ["lusail"], hours: { days: "sat_thu", from: "08:00", to: "20:00" }, contactName: "Sara Al Mannai" },
    example: "the same as GET /profile",
    errors: [["PROFILE_NOT_YET", "Before the agreement is verified"]],
  },
  {
    method: "post",
    path: "/api/v1/profile/pictures/{purpose}",
    tag: "Profile",
    access: "signedIn",
    summary: "Upload the logo or the cover (purpose: logo · cover); on a published profile it waits for Cleany",
    multipart: { file: "JPG, PNG or WebP, up to 10 MB" },
    example: "the same as GET /profile",
    errors: [["FILE_NOT_IMAGE", "Not a picture"]],
  },
  {
    method: "delete",
    path: "/api/v1/profile/pictures/{purpose}",
    tag: "Profile",
    access: "signedIn",
    summary: "Drop a picture waiting for Cleany, or remove the picture",
    example: "the same as GET /profile",
    errors: [["LOGO_REQUIRED", "A published profile keeps its logo: replace it"]],
  },
  {
    method: "post",
    path: "/api/v1/profile/submit",
    tag: "Profile",
    access: "signedIn",
    summary: "Send the profile for review (a new one), or a published profile's changes",
    example: "the same as GET /profile",
    errors: [
      ["PROFILE_INCOMPLETE", "Something's missing (see gaps)"],
      ["NOTHING_TO_SEND", "A published profile with no changes"],
      ["ALREADY_SENT", "It is with Cleany's team"],
    ],
  },
  { method: "post", path: "/api/v1/profile/discard", tag: "Profile", access: "signedIn", summary: "Drop a published profile's waiting changes and pictures", example: "the same as GET /profile" },
  {
    method: "post",
    path: "/api/v1/services/{id}/photo",
    tag: "Services & prices",
    access: "signedIn",
    summary: "A service's photo: a partner's waits for Cleany (pendingPhoto), Cleany's own is live at once",
    multipart: { file: "JPG, PNG or WebP, up to 10 MB" },
    example: "the service, as in GET /services",
  },
  { method: "delete", path: "/api/v1/services/{id}/photo", tag: "Services & prices", access: "signedIn", summary: "Drop the photo waiting for Cleany, or remove the photo", example: "the service" },
  // ---------------------------------------------------------------- bank transfers
  {
    method: "get",
    path: "/api/v1/wallets/transfers",
    tag: "Wallets",
    access: "signedIn",
    summary: "Adding funds by bank transfer: Cleany's bank details, the limits, and the company's transfers",
    example: {
      settings: { activationAmount: 500, minDeposit: 100, maxDeposit: 100000, maxPending: 3, methods: ["bank_transfer"], bank: { bank: "…", name: "Cleany Facility Services W.L.L.", iban: "QA…", swift: "…" } },
      canSend: true,
      cantSend: null,
      pending: 1,
      transfers: [{ id: "…", ref: "TX-2026-00014", amount: 200, status: "pending", reference: "FT-26-118233", note: null, reason: null, createdAt: "…", decidedAt: null, slip: { id: "…", name: "slip.pdf" } }],
    },
  },
  {
    method: "post",
    path: "/api/v1/wallets/transfers",
    tag: "Wallets",
    access: "signedIn",
    status: 201,
    summary: "Send a bank transfer: it waits until Cleany confirms it against the bank account",
    multipart: { amount: "QAR, at least the smallest amount", reference: "the bank's reference (or the slip)", note: "optional", slip: "a photo or PDF of the transfer (or the reference)" },
    example: { transfer: { id: "…", ref: "TX-2026-00031", amount: 500, status: "pending" }, settings: "…", transfers: "…" },
    errors: [
      ["DEPOSITS_NOT_YET", "Before the application is approved"],
      ["BELOW_MINIMUM", "Less than the smallest amount"],
      ["REFERENCE_REQUIRED", "Neither the reference nor the slip"],
      ["TOO_MANY_PENDING", "Three transfers are waiting already"],
      ["COMPANY_SUSPENDED", "The company is suspended"],
    ],
  },
  // ---------------------------------------------------------------- colleagues
  {
    method: "get",
    path: "/api/v1/users",
    tag: "Users",
    access: "owner",
    summary: "The company's logins",
    description:
      "`role` (Mart step 5): owner (everything) · manager (everything but the wallet's money and the logins) · branch_manager (the shop orders, stock and drivers of its `branches`) · " +
      "products (products, categories and stock) · orders (the shop orders and their drivers: every branch, or its `branches`) · accounts (the wallet and reports). `roleName`: its name in both languages.",
    example: {
      users: [
        { id: "…", email: "desk@sidra.qa", name: "Reem Haddad", role: "manager", roleName: { en: "Manager", ar: "مدير" }, branches: [], status: "active", lastActiveAt: "…", invitedBy: "Hamad Al Kuwari", you: false },
        { id: "…", email: "sadd@sidra.qa", name: "Ali Hassan", role: "branch_manager", roleName: { en: "Branch manager", ar: "مدير فرع" }, branches: [{ id: "…", store: "sidra-mart", nameEn: "Al Sadd", nameAr: "السد" }], status: "active", lastActiveAt: "…", invitedBy: "Hamad Al Kuwari", you: false },
      ],
    },
  },
  {
    method: "post",
    path: "/api/v1/users",
    tag: "Users",
    access: "owner",
    status: 201,
    summary: "Invite a colleague by email, with a role (the link works 7 days, once)",
    description:
      "`role`: owner · manager · branch_manager · products · orders · accounts (GET /users says what each does). `branches`: the shop's branches a branch manager covers (one at least) or an orders login " +
      "keeps to (none: every branch); left out for the other roles. The shop's roles need a company that runs a shop.",
    body: { email: "sadd@company.qa", name: "Ali Hassan", role: "branch_manager", branches: ["…"] },
    example: { user: { id: "…", email: "sadd@company.qa", role: "branch_manager", branches: [{ id: "…", store: "sidra-mart", nameEn: "Al Sadd", nameAr: "السد" }], status: "invited" } },
    errors: [
      ["EMAIL_TAKEN", "This email already has a company login"],
      ["NO_SHOP", "A shop's role for a company without a shop"],
      ["BRANCHES_REQUIRED", "A branch manager without a branch"],
      ["BRANCH_NOT_FOUND", "A branch that isn't the company's"],
    ],
  },
  {
    method: "patch",
    path: "/api/v1/users/{id}",
    tag: "Users",
    access: "owner",
    summary: "Change a colleague's role or branches, or suspend / reactivate them (suspending signs them out)",
    description: "A new role keeps the `branches` given, or the ones it had when the new role has branches (a branch manager, an orders login).",
    body: { role: "branch_manager", branches: ["…"], status: "active" },
    example: { user: "…" },
    errors: [
      ["NOT_YOURSELF", "Your own login"],
      ["LAST_OWNER", "The company would have no active owner"],
      ["NO_SHOP", "A shop's role for a company without a shop"],
      ["BRANCHES_REQUIRED", "A branch manager without a branch"],
      ["BRANCH_NOT_FOUND", "A branch that isn't the company's"],
    ],
  },
  { method: "delete", path: "/api/v1/users/{id}", tag: "Users", access: "owner", summary: "Remove a colleague's login (or withdraw an invitation)", example: { id: "…" }, errors: [["LAST_OWNER", "The company would have no active owner"]] },
  { method: "post", path: "/api/v1/users/{id}/resend", tag: "Users", access: "owner", summary: "Send the invitation again (the earlier link stops working)", example: { user: "…" }, errors: [["NOT_INVITED", "Already accepted"]] },
  {
    method: "get",
    path: "/api/v1/auth/invite",
    tag: "Users",
    access: "public",
    summary: "An invitation, or the owner's welcome after Cleany's approval, before it is accepted (?token=)",
    description: "`welcome: true`: the company's first login, made when Cleany approved it (no one invited it).",
    query: ["token"],
    example: { email: "desk@company.qa", name: "Reem Haddad", role: "manager", company: { ref: "CP-2026-0001", nameEn: "Sidra Cleaning Services", nameAr: "سدرة لخدمات التنظيف" }, invitedBy: "Hamad Al Kuwari", welcome: false },
    errors: [["BAD_LINK", "Used, replaced or out of date"]],
  },
  {
    method: "post",
    path: "/api/v1/auth/accept-invite",
    tag: "Users",
    access: "public",
    summary: "Accept an invitation (or the owner's welcome): the name and password, then signed in",
    body: { token: "…", name: "Reem Haddad", password: "desk2026x" },
    example: TOKENS_EXAMPLE,
    errors: [
      ["BAD_LINK", "Used, replaced or out of date"],
      ["WEAK_PASSWORD", "8–200 characters with a letter and a number"],
    ],
  },
  // ---------------------------------------------------------------- the team, its schedule and working hours
  {
    method: "get",
    path: "/api/v1/team",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "The company's team (not the removed), the services they can be trained for (its categories'; Cleany's: all), and the services it sells that nobody active is trained for",
    description: "Each member's `jobsToday`: their jobs and site visits today (Qatar), done or still to come. `jobTitleAr`: the job title in Arabic (empty: show `jobTitle`). `login`: the Team app sign-in, `{ employeeId, enabled, lastLoginAt }`: `employeeId` is E and digits (E1001), given by POST /team/{id}/login (or an invitation) and kept for the member; null until then. `invite` (Mart step 5): the last Team app invitation, `{ status: waiting · used · expired, sentAt, expiresAt, usedAt }`, or null. `driver` (Mart step 5): `{ isDriver, vehicle (car · van · motorbike · bicycle), plate, licenceNo, licenceExpiry, licence (valid · expiring: within 30 days · expired · null: not given), branches (the branches it delivers from; none: every one), available (its switch in the Team app), availableAt, photo }`; `photo` (after delivery 8): `{ url, updatedAt }` (GET it with the same token; null: none), set with POST /team/{id}/driver/photo. **Every member's profile (25 November 2026):** `photo` (`{ url, updatedAt }`, GET /team/{id}/photo with the same token; null: none; a driver's is the same one as `driver.photo`), `qatarSince` (the year they came to live in Qatar; null: not given), `lastJob` (their last job before; empty: none given). **Search and pages** (a big team): `q` (a name in English or Arabic, the employee ID, phone or job title; spaces ignored), `page`, `pageSize` (1–200); without `pageSize` the whole team. `total`, `pages`: the matches. `uncovered` always counts the whole team.",
    query: ["q", "page", "pageSize"],
    example: {
      members: [{ id: "…", name: "Maria Santos", nameAr: "ماريا سانتوس", phone: "+97455121001", jobTitle: "Team leader", skills: ["res_regular", "deep_home"], shift: { days: ["sat", "sun", "mon", "tue", "wed", "thu"], from: "08:00", to: "17:00", hours: { thu: { from: "08:00", to: "13:00" } }, dates: { "2026-11-20": { from: "14:00", to: "19:00" } } }, daysOff: ["2026-12-01"], status: "active", notes: "", qatarSince: 2019, lastJob: "Housekeeper, Hilton Doha", photo: { url: "/api/v1/team/…/photo?v=…", updatedAt: "…" }, login: { employeeId: "E1001", enabled: true, lastLoginAt: "…" }, invite: { status: "used", sentAt: "…", expiresAt: "…", usedAt: "…" }, driver: { isDriver: true, vehicle: "car", plate: "123456", licenceNo: "QL-29801", licenceExpiry: "2028-03-31", licence: "valid", branches: [], available: true, availableAt: null, photo: { url: "/api/v1/team/…/driver/photo?v=…", updatedAt: "…" } }, jobsToday: 2 }],
      services: [{ key: "res_regular", categoryKey: "residential_cleaning", nameEn: "Regular home cleaning", nameAr: "…", categoryEn: "Residential Cleaning", categoryAr: "…" }],
      days: ["sat", "sun", "mon", "tue", "wed", "thu", "fri"],
      uncovered: [{ key: "deep_upholstery", nameEn: "Sofas, carpets and mattresses" }],
      total: 4,
      page: 1,
      pageSize: 4,
      pages: 1,
    },
  },
  {
    method: "post",
    path: "/api/v1/team",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "Add a team member, with their photo (the office gives them work; their Team app sign-in: POST /team/{id}/login)",
    description: "**multipart/form-data** (25 November 2026): `data`, the member as JSON (below), and `photo`, required (a JPG, PNG or WebP up to 10 MB: turned the right way up, cropped square, kept private; customers see it on their booking while the member is on it). A JSON body answers MEMBER_PHOTO_REQUIRED. `shift`: the days and the usual hours, `hours` other hours on some of those days, `dates` a date's own hours (worked even on a day off of the week). `daysOff`: dates. `qatarSince`: the year they came to live in Qatar (optional); `lastJob`: their last job before (optional, up to 120 characters). Answers 201 with the member.",
    multipart: { data: "The member as JSON (the body below)", photo: "A JPG, PNG or WebP picture, 10 MB at most" },
    body: { name: "Lina Haddad", nameAr: "لينا حداد", phone: "+974 5500 7788", jobTitle: "Cleaner", skills: ["res_regular"], shift: { days: ["sun", "mon", "tue", "wed", "thu"], from: "08:00", to: "17:00", hours: {}, dates: {} }, daysOff: [], status: "active", notes: "", qatarSince: 2019, lastJob: "Housekeeper, Hilton Doha" },
    errors: [
      ["MEMBER_PHOTO_REQUIRED", "No photo (or a JSON body)"],
      ["FILE_TOO_LARGE", "Over 10 MB"],
      ["FILE_NOT_IMAGE", "Not a JPG, PNG or WebP picture"],
      ["SHIFT_INVALID", "No days, or a start after its end"],
      ["SKILL_NOT_OFFERED", "A service outside the company's categories"],
    ],
  },
  {"method":"post","path":"/api/v1/team/{id}/photo","tag":"Team & schedule","access":"signedIn","summary":"Any member's photo (25 November 2026): a new one replaces it (a driver's is the same photo)","description":"Turned the right way up and cropped square (512 × 512 WebP), kept private; customers see it on their booking while the member is on it. A **branch manager**: its own drivers' only. The change log records it. Answers the member.","multipart":{"photo":"A JPG, PNG or WebP picture, 10 MB at most"},"example":"the member, as in GET /team","errors":[["FILE_REQUIRED","No photo"],["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_IMAGE","Not a JPG, PNG or WebP picture"],["STAFF_NOT_FOUND","Not this company's"],["BRANCH_NOT_YOURS","A branch manager: a member outside its drivers"]]},
  {"method":"delete","path":"/api/v1/team/{id}/photo","tag":"Team & schedule","access":"signedIn","summary":"Remove a member's photo","description":"Answers the member (`photo` null). The change log records it.","example":"the member, as in GET /team","errors":[["PICTURE_NOT_FOUND","No photo"],["STAFF_NOT_FOUND","Not this company's"],["BRANCH_NOT_YOURS","A branch manager: a member outside its drivers"]]},
  {"method":"get","path":"/api/v1/team/{id}/photo","tag":"Team & schedule","access":"signedIn","summary":"A member's photo, for the company's logins","description":"A square picture (512 × 512, image/webp), with the same token; `v` (from `photo.url`) changes with each photo.","query":["v"],"file":true,"fileTypes":["image/webp"],"errors":[["FILE_NOT_FOUND","No photo, or not this company's member"]]},
  { method: "patch", path: "/api/v1/team/{id}", tag: "Team & schedule", access: "signedIn", summary: "Change a member: any of the fields (status active / inactive too; qatarSince, lastJob)", body: { status: "inactive" }, errors: [["STAFF_NOT_FOUND", "Not this company's"], ["SKILL_NOT_OFFERED", "A service outside its categories"]] },
  { method: "delete", path: "/api/v1/team/{id}", tag: "Team & schedule", access: "signedIn", summary: "Remove a member (kept for the jobs they did)", errors: [["STAFF_HAS_JOBS", "Jobs or site visits still to come: give them to someone else first"]] },
  {
    method: "get",
    path: "/api/v1/team/free",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "Who is trained for `types`, on shift and free (30 minutes of travel either side) for the whole of `start`–`end`",
    description: "Query: `start`, `end` (ISO times), `types` (comma-separated).",
    example: { members: [{ id: "…" }] },
  },
  {
    method: "get",
    path: "/api/v1/schedule",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "The week (`from`, `days` up to 31): the company's hours each day, and for each member the day's shift (or off, or day off) with their jobs and site visits",
    example: {
      from: "2026-11-15",
      days: ["2026-11-15"],
      today: "2026-11-11",
      open: [{ day: "2026-11-15", hours: { from: "08:00", to: "20:00" }, holiday: false }],
      members: [{ id: "…", name: "Joy Mendoza", status: "active", days: [{ day: "2026-11-15", shift: { from: "08:00", to: "17:00", special: false }, items: [{ kind: "job", bookingId: "…", ref: "CLN-40001", status: "completed", start: "…", end: "…", customer: "Test Customer", area: null }] }] }],
    },
  },
  {
    method: "get",
    path: "/api/v1/work-hours",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "The company's working hours: each weekday open from–to or closed (null), dates closed or with other hours; and Cleany's service hours to compare",
    description: "`saved: false` until the company saves them: `week` is then a suggestion from its profile's hours.",
    example: { saved: true, week: { sat: { from: "08:00", to: "20:00" }, fri: null }, dates: { "2026-12-18": null }, service: { sat: { from: "08:00", to: "20:00" }, fri: { from: "13:00", to: "20:00" } } },
  },
  {
    method: "put",
    path: "/api/v1/work-hours",
    tag: "Team & schedule",
    access: "signedIn",
    summary: "Save the working hours (free times of day fit inside them; the profile's simple hours follow, without a review)",
    body: { week: { sat: { from: "08:00", to: "20:00" }, sun: { from: "08:00", to: "20:00" }, thu: { from: "08:00", to: "14:00" }, fri: null }, dates: { "2026-12-18": null } },
    errors: [["HOURS_INVALID", "A start after its end, or no day open"]],
  },
  // ---------------------------------------------------------------- orders
  {
    method: "get",
    path: "/api/v1/orders",
    tag: "Orders",
    access: "signedIn",
    summary: "The company's orders in a tab, a page at a time (`tab`: new · upcoming · active · past), and each tab's count",
    description:
      "Each row: `cancelPending` (a cancellation request waits for you), `area`, `immediate`, `startAt` / `endAt` (once accepted), `hours` and `total` (numbers, may have decimals), `paymentStatus`, `team` (names), `rescheduled` (how many times the customer moved it) and `movedFrom { date, window, start }` (where it was before the last move; null if never moved). `visitAt`: a quoted request's site visit time (booked or done), else null. New: to accept (and cancellation requests). Upcoming: accepted, still to come. Active: assigned today, or in progress. Past: done, cancelled or unable (all of them). `counts` also has Home's totals: `total` (every order), `completed` and `waiting` (waiting for the company: the New tab and the accepted ones still without a team). Each row's `window`: the customer's time of day with its hours. Query: `q` (reference, name or phone), `category`, `from` and `to` (the visit's day), `sort`: visit (soonest first; Past latest first; the default) · newest · oldest · total, `page`, `pageSize` (50, up to 100).",
    query: ["tab", "q", "category", "from", "to", "sort", "page", "pageSize"],
    example: {
      counts: { new: 1, upcoming: 0, active: 0, past: 1, total: 2, completed: 1, waiting: 1 },
      total: 1,
      page: 1,
      pageSize: 50,
      pages: 1,
      orders: [
        {
          id: "…",
          ref: "CLN-40002",
          status: "received",
          cancelPending: false,
          category: { key: "deep_cleaning", nameEn: "Deep Cleaning", nameAr: "التنظيف العميق" },
          customer: "Fatima Al-Kaabi",
          area: { nameEn: "The Pearl", nameAr: "اللؤلؤة" },
          preferredDate: "2026-11-16",
          timeWindow: "afternoon",
          window: { key: "afternoon", from: "12:00", to: "16:00" },
          immediate: false,
          startAt: null,
          endAt: null,
          visitAt: null,
          workers: 2,
          hours: 2.5,
          total: 122.5,
          paymentStatus: "due",
          team: [],
          rescheduled: 1,
          movedFrom: { date: "2026-11-15", window: "morning", start: "2026-11-15T06:00:00.000Z" },
          createdAt: "…",
        },
      ],
    },
  },
  {
    method: "get",
    path: "/api/v1/orders/{id}",
    tag: "Orders",
    access: "signedIn",
    summary: "One order: the visit, the customer, the money (and the order fee), the team, the payments, the timeline, and the steps open now (`can`)",
    description:
      "`order.answers`: every answer of the booking form (property type, equipment, frequency, the problem's description…, as the customer gave them); " +
      "`order.address`: the map pin (`lat`/`lng`), building name, floor; `files`: the customer's photos and videos (GET each `url` with the same token); " +
      "a quoted request's `siteVisit` (with the inspection's `photos`), `quotes` and `quoteRules` (`vatRate` in percent, `validDays`, `visitMinutes`); " +
      "a declined quotation: `quotes.final.declineReasonKey` (price · time · other_co · not_needed · other), `declineReasonName { en, ar }` (its words: show them) " +
      "and `declineReason` (the customer's own words, or null); `cancellation.reasonName { en, ar }` likewise; " +
      "`can`: the steps open now (each a POST below). Every step answers the order as it is after it.",
    example: ORDER_EXAMPLE,
    errors: [["ORDER_NOT_FOUND", "Not this company's"]],
  },
  { method: "get", path: "/api/v1/orders/{id}/files/{fileId}", tag: "Orders", access: "signedIn", summary: "One of the order's files: the customer's photos or videos, or the inspection's photos", description: FILE_TEXT, file: true, errors: [["ORDER_NOT_FOUND", "Not this company's"], ["FILE_NOT_FOUND", "Not this order's"]] },
  {
    method: "get",
    path: "/api/v1/orders/{id}/slots",
    tag: "Orders",
    access: "signedIn",
    summary: "The arrival times to offer when accepting: every half hour inside the customer's time of day, each free when a trained team is free for the whole visit",
    description:
      "`days`: the days it can be accepted on (the customer's day and alternative day; **immediate**: any free time today, or tomorrow, whatever the time of day: `window` null; **quoted work**: from the day after the site visit, the customer's day and alternative day first and then the next 14 days, in the customer's time of day: `window`). Query `day` (YYYY-MM-DD; default the first of them). Each slot: `start`, `free`, else `reason`: `past` · `closed` · `outside_window` · `no_team` (the shifts can't make the team then) · `full` (they're busy). `hours`: the visit's length; `needed`: the team size. Then POST /accept with a free `start`. A new order is accepted only on the customer's day or alternative day (a quoted request's work: up to 14 days ahead); once they've passed, every slot is `past`: ask the customer to move it, or answer POST /unable.",
    query: ["day"],
    example: { days: ["2026-11-16", "2026-11-17"], day: "2026-11-16", window: { key: "afternoon", from: "12:00", to: "16:00" }, hours: 4, needed: 2, slots: [{ start: "2026-11-16T09:00:00.000Z", free: true, reason: null }, { start: "2026-11-16T09:30:00.000Z", free: false, reason: "full" }] },
    errors: [["ORDER_NOT_FOUND", "Not this company's"], ["WRONG_STEP", "Not waiting to be accepted (a quoted request: once its quotation is accepted)"]],
  },
  {
    method: "get",
    path: "/api/v1/orders/{id}/visit-slots",
    tag: "Orders",
    access: "signedIn",
    summary: "The site visit's times to offer: every half hour inside the customer's time of day, with how many trained technicians are free for the 45 minutes",
    description:
      "A request priced by quotation whose visit can be booked or moved. `days`: the customer's day and alternative day (once passed: the next 7 days; immediate: today and tomorrow). Query `day` (YYYY-MM-DD). Each slot: `start`, `free`, `technicians` (how many are free), else `reason`: `past` · `closed` · `no_team` · `full`. Then GET /visit-candidates?start= for who, and POST /site-visit.",
    query: ["day"],
    example: { days: ["2026-11-15"], day: "2026-11-15", window: { key: "morning", from: "08:00", to: "12:00" }, minutes: 45, slots: [{ start: "2026-11-15T05:00:00.000Z", free: true, technicians: 1, reason: null }] },
    errors: [["ORDER_NOT_FOUND", "Not this company's"], ["WRONG_STEP", "Not a quoted request whose visit can be booked now"]],
  },
  { method: "get", path: "/api/v1/orders/{id}/candidates", tag: "Orders", access: "signedIn", summary: "Who can do it: every active member, `free` when trained for every service and free for the whole visit, else `reason` (busy, not_trained); `employeeId`: the Team app ID (E1001; null without a login), for the admin's search", example: { needed: 2, members: [{ id: "…", employeeId: "E1003", name: "Joy Mendoza", nameAr: "جوي مندوزا", jobTitle: "Cleaner", jobTitleAr: "عاملة نظافة", free: true, reason: null }] } },
  {
    method: "post",
    path: "/api/v1/orders/{id}/accept",
    tag: "Orders",
    access: "signedIn",
    summary: "Accept at an exact arrival time (received → confirmed): inside the customer's time of day on their day or alternative day (Immediate: today or tomorrow), the visit inside the service and company hours, a trained team free for all of it",
    body: { start: "2026-11-16T13:00:00+03:00" },
    errors: [
      ["TIME_PAST", "In the past"],
      ["TIME_OUTSIDE_WINDOW", "Not in the customer's time of day or days"],
      ["TIME_CLOSED", "The visit doesn't fit inside the day's hours"],
      ["NO_TEAM_FREE", "No trained team free for the whole visit then"],
      ["WRONG_STEP", "Not open from where the order stands (accepted already: 200, the order)"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/assign",
    tag: "Orders",
    access: "signedIn",
    summary: "Assign (or change, until it's on the way) the team: exactly the visit's team size, each free and trained (confirmed → assigned)",
    body: { staffIds: ["…", "…"] },
    errors: [["TEAM_SIZE", "Not the visit's team size"], ["MEMBER_NOT_FREE", "Someone isn't free or trained"], ["TEAM_ON_THE_WAY", "Already on its way"]],
  },
  { method: "post", path: "/api/v1/orders/{id}/on-the-way", tag: "Orders", access: "signedIn", summary: "The team is on its way (the customer is told)", errors: [["NO_TEAM", "No team yet"]] },
  { method: "post", path: "/api/v1/orders/{id}/arrived", tag: "Orders", access: "signedIn", summary: "The team arrived (after On the way)" },
  { method: "post", path: "/api/v1/orders/{id}/start", tag: "Orders", access: "signedIn", summary: "Start the visit (assigned → in progress; the customer is told). Straight from assigned too: On the way and Arrived are optional (Start records the arrival)" },
  { method: "post", path: "/api/v1/orders/{id}/checklist", tag: "Orders", access: "signedIn", summary: "The checklist: the visit's services done so far, and those skipped with why (booking line ids)", body: { done: ["…"], skipped: [{ id: "…", reason: "The customer asked us to leave the balcony." }] }, description: "Each line then has `done`, `state` (done · skipped · todo) and `skipReason`; the customer sees them. `skipped` is optional (a reason up to 200 characters)." },
  {
    method: "post",
    path: "/api/v1/orders/{id}/finish",
    tag: "Orders",
    access: "signedIn",
    summary: "Finish the visit (in progress → completed; the customer is asked to rate it), with up to 4 photos of the work",
    description: "No body, or multipart/form-data with `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each; kept as WebP). The photos come back in `finishPhotos` (each with its `url`), for the company, its team member and the customer.",
    multipart: { photos: "0–4 pictures of the finished work (optional)" },
    optionalBody: true,
    errors: [["TOO_MANY_PHOTOS", "More than 4"], ["FILE_TOO_LARGE", "A photo over 10 MB"], ["FILE_NOT_ALLOWED", "Not a JPG, PNG or WebP picture (send iPhone photos as JPEG)"]],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/payment",
    tag: "Orders",
    access: "signedIn",
    summary: "The payment taken by the team on site (cash or card), once the visit has started: \"collected X of Y\" when it differs from the total",
    description: "Any amount up to `money.balance` (what's still owed) is kept as taken: less, the rest stays owed (`money.paymentStatus: outstanding`, `money.collected` and `money.balance`; the customer's booking shows it in `due`) and is collected later the same way; all of it: `collected`. More than the balance answers `AMOUNT_TOO_HIGH` (no change or tips through the app). `amount` > 0.",
    body: { method: "cash", amount: 135.9, note: "The customer paid the rest by card later." },
    errors: [["AMOUNT_TOO_HIGH", "More than what's still owed (`money.balance`)"], ["ALREADY_PAID", "All of it is recorded already"], ["PAID_ONLINE", "Paid online"]],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/unable",
    tag: "Orders",
    access: "signedIn",
    summary: "Unable to do it, or reject it (before it starts): the customer is told, anything paid is refunded, the order fee goes back to the category's wallet",
    description: "`reason` is optional (500 characters; send `{}` without one) and shown to the customer (`booking.cancelReason`).",
    body: { reason: "No team available that week." },
  },
  // ---------------------------------------------------------------- a request priced by quotation
  {
    method: "get",
    path: "/api/v1/orders/{id}/visit-candidates",
    tag: "Orders",
    access: "signedIn",
    summary: "Who can do the site visit at `start` (45 minutes): free when trained for the request's services, on shift and free, else `reason`",
    description: "`employeeId`: the Team app ID (E1001; null without a login), for the admin's search.",
    example: { start: "2026-11-15T10:00:00.000Z", end: "2026-11-15T10:45:00.000Z", members: [{ id: "…", employeeId: "E1002", name: "Rahul Nair", free: true, reason: null }] },
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/site-visit",
    tag: "Orders",
    access: "signedIn",
    summary: "Book (or move) the free site visit with a technician free then, straight from `received` (no initial quotation, no approval of the visit): → visit_scheduled; the customer is told the day, the time and who comes",
    description: "Its length: `quoteRules.visitMinutes` (45). Who is free then: GET /orders/{id}/visit-candidates?start=. A request from before 14 November that waits in `visit_approval` needs the customer's approval first (WRONG_STEP until then).",
    body: { start: "2026-11-15T13:00:00+03:00", staffId: "…" },
    errors: [["MEMBER_NOT_FREE", "Not free or not trained then"], ["TIME_PAST", "In the past"]],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/inspection",
    tag: "Orders",
    access: "signedIn",
    summary: "Record the inspection (the issue found, notes, up to 4 photos): visit_scheduled → inspected",
    description: "JSON, or multipart/form-data with the same fields and `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each; kept as WebP). The photos show with the site visit to the company, its team and the customer. The technician records it in the Team app: POST /staff/jobs/{id}/inspection.",
    body: { issue: "Blocked drain line and a cracked tray", findings: "Tray replacement needed." },
    multipart: { issue: "What was found (1000 characters)", findings: "Notes (4000 characters)", photos: "0–4 pictures" },
    errors: [["TOO_MANY_PHOTOS", "More than 4"], ["FILE_TOO_LARGE", "A photo over 10 MB"], ["FILE_NOT_ALLOWED", "Not a JPG, PNG or WebP picture (send iPhone photos as JPEG)"]],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/final-quote",
    tag: "Orders",
    access: "signedIn",
    summary: "Send the final quotation (after the inspection; a new one replaces it): the work line by line, materials and parts (qty × price), labour, the time it takes; valid 3 days: → quote_sent",
    description: "`duration.value`: whole hours or days (1–365); a material's `qty` may have decimals (2.5 m of pipe). The total is worked out here (materials and labour, with VAT from Booking form & rates: `quoteRules`), up to QAR 1,000,000 (`QUOTE_TOO_HIGH`). `quotes.final` then has `subtotal` (parts + labour) + `vat` = `total` (= `amount`), `vatRate` (a percent) and `parts` (a number: the materials' total). Accepted by the customer (→ quote_accepted) it becomes the booking's price and a partner's order fee is taken; the company then books the work (POST /accept) from the day after the site visit. The technician who did the visit sends it from the Team app: POST /staff/jobs/{id}/final-quote.",
    body: { issue: "Blocked drain line, cracked drain tray", work: ["Clear the drain line", "Replace the drain tray"], materials: [{ name: "Drain tray", qty: 1, price: 85 }], labour: 180, duration: { value: 3, unit: "hours" } },
    errors: [["QUOTE_EMPTY", "Adds up to nothing"], ["QUOTE_TOO_HIGH", "More than QAR 1,000,000 in all"], ["WRONG_STEP", "Before the inspection"]],
  },
  {
    method: "post",
    path: "/api/v1/orders/{id}/cancellation",
    tag: "Orders",
    access: "signedIn",
    summary: "Answer the customer's cancellation request: accept (→ cancelled, the team freed, the order fee back to the wallet) or decline (the visit goes ahead)",
    description: "The fee was fixed when the customer asked (free until 24 hours before the visit, then 50 % of the total; shown in GET /orders/{id} as `cancellation { id, reason, reasonName { en, ar }, note, feePct, fee, status, decidedAt, decisionNote, createdAt }`: `reason` is a key (plans · mistake · time · price · other), `reasonName` its words: show them, so a new reason needs no app update). The customer is told; the booking keeps the customer's reason, your note is `decisionNote`.",
    body: { decision: "accept", note: "No problem, see you next time." },
    errors: [["NO_CANCEL_REQUEST", "None waiting (already answered, or it closed when the visit started)"]],
  },
  {"method":"get","path":"/api/v1/reviews","tag":"Reviews","access":"signedIn","summary":"The company's reviews, newest first, with its average (published ones), how ratings spread and how many wait for a reply","description":"Query: `rating`, `unanswered` (true: only without a reply), `sort` (newest · oldest · highest · lowest), `page`, `pageSize`. A review Cleany hid, or that waits for Cleany (a comment with a link), comes with its `status`.","query":["rating","unanswered","sort","page","pageSize"],"example":{"average":4.8,"count":37,"spread":{"1":0,"2":0,"3":1,"4":5,"5":31},"unanswered":2,"items":[{"id":"…","booking":{"id":"…","ref":"CLN-40012"},"customer":"Aisha","rating":5,"tags":["On time"],"comment":"Great team","reply":null,"status":"published"}],"total":37,"page":1,"pageSize":20,"pages":2}},
  {"method":"put","path":"/api/v1/reviews/{id}/reply","tag":"Reviews","access":"signedIn","summary":"Reply to a review (customers see it under the review); an empty reply removes it","body":{"reply":"Thank you, Aisha!"},"errors":[["REVIEW_NOT_FOUND","Not this company's"]]},
  {"method":"get","path":"/api/v1/wallets/history","tag":"Wallet","access":"signedIn","summary":"The wallets' history, newest first, month by month with the money in and out; a receipt for each successful row","description":"Query: `month` (YYYY-MM), `kind` (deposit · move · order_fee · order_payment · payout · refund · adjustment · promotion: a paid promotion, from the main wallet), `wallet` (main or a category's key), `status`, `page`, `pageSize`. `months`: each month's money in and out (successful rows; moves stay inside the wallets). `payableAt`: a shop's card sale, when Cleany can pay it out (Mart delivery 8; null for other rows); `paidOn`: a payout's day (Cleany's bank transfer: `reference`).","query":["month","kind","wallet","status","page","pageSize"],"example":{"months":[{"month":"2026-11","in":500,"out":251.41,"count":17}],"items":[{"id":"…","ref":"TX-2026-00057","kind":"order_fee","method":"wallet","amount":-16.29,"status":"successful","wallet":{"key":"residential_cleaning","nameEn":"Residential Cleaning"},"booking":{"id":"…","ref":"CLN-40012","total":108.6,"pct":15},"receipt":true}],"total":30,"page":1,"pageSize":20,"pages":2}},
  {"method":"get","path":"/api/v1/wallets/history/{id}/receipt","tag":"Wallet","access":"signedIn","summary":"A successful row's printable receipt (HTML, English and Arabic)","errors":[["TX_NOT_FOUND","Not this company's"],["NO_RECEIPT","Not a successful row"]]},
  {"method":"get","path":"/api/v1/reports","tag":"Reports","access":"signedIn","summary":"The company's Reports: its bookings, revenue, payments, order fees and wallet over a period, against the one before","description":"Query: `from`, `to` (YYYY-MM-DD, Qatar time; this month so far by default; up to 400 days), `category`. Compared with the period before of the same length; `timeline` by day up to 62 days, else by month. Received: requests made in the period; revenue: jobs completed in it (VAT included); payments and wallet rows: what went through in it; order fees: the category wallets' fees less refunds. `companies` and `shop` are null here (Cleany's team only).","query":["from","to","category"],"example":{"period":{"from":"2026-11-01","to":"2026-11-14","days":14,"step":"day","previous":{"from":"2026-10-18","to":"2026-10-31"}},"scope":{"companyId":"…","category":null},"current":{"bookings":{"received":16,"completed":7,"cancelled":2,"unable":0,"open":7,"customers":2},"completionRate":77.8,"revenue":{"jobs":7,"total":851.44,"average":121.63,"vat":0,"discounts":79.56,"cleany":0,"partners":851.44},"payments":{"charges":851.44,"cancellationFees":0,"refunds":0},"orderFees":{"charged":307.17,"refunded":36.76,"net":270.41},"wallets":{"deposits":1250,"orderPayments":0,"payouts":0,"adjustments":0}},"previous":{"bookings":{"received":16,"completed":7,"cancelled":2,"unable":0,"open":7,"customers":2},"completionRate":77.8,"revenue":{"jobs":7,"total":851.44,"average":121.63,"vat":0,"discounts":79.56,"cleany":0,"partners":851.44},"payments":{"charges":851.44,"cancellationFees":0,"refunds":0},"orderFees":{"charged":307.17,"refunded":36.76,"net":270.41},"wallets":{"deposits":1250,"orderPayments":0,"payouts":0,"adjustments":0}},"timeline":[{"key":"2026-11-12","received":11,"completed":6,"revenue":715.54,"fees":107.34}],"bookings":{"byStatus":[{"key":"completed","count":7}],"byCategory":[{"key":"residential_cleaning","nameEn":"Residential Cleaning","nameAr":"تنظيف المنازل","received":12,"completed":7,"revenue":851.44}],"bySource":[{"key":"app","count":16}],"byArea":[{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد","count":10}]},"payments":{"byMethod":[{"key":"cash","count":7,"amount":851.44}],"outstanding":{"count":0,"amount":0}},"cancellations":[{"key":"accepted","count":2,"fees":0}],"companies":null,"shop":null},"errors":[["INVALID_PERIOD","`from` after `to`"],["PERIOD_TOO_LONG","More than 400 days"]]},
  {"method":"get","path":"/api/v1/change-log","tag":"Account","access":"signedIn","summary":"The change log (Mart delivery 7): who changed what, with before and after","description":"Owners and managers. Who changed what on the company's side, newest first: products (added, changed, removed, photos, imports), prices and offers, stock (each change with its reason), categories and subcategories, branches, the shop's profile and delivery settings, logins and roles, team members, Team app sign-ins and invitations, drivers. Each entry: `area` (products · stock · categories · branches · shop · logins · team), `action` and `actionText` (English and Arabic), `entity` (its name then), `store`, `by` (company_user · staff · cleany: Cleany's team's changes to its shops, shown as `label` \"Cleany\" without the person · system) and `changes`: each field with `label`, `kind` (how it reads: money, number, bool, on, date, time, list, names, role, vehicle, unit, status, reason, fact…) and `before` → `after` (`before` null: something added, or a fact said once, like a stock change's reason). Filters: `q` (words: the thing's name, who, the action), `area`, `by` (a login's or team member's id, or `cleany`), `store`, `from`, `to` (YYYY-MM-DD, Qatar days), `page`, `pageSize` (up to 100). `people`: who appears in the log (the `by` filter's choices). Order and return steps keep their own timelines. Passwords and codes are never recorded; entries are never edited or deleted.","query":["q","area","by","store","from","to","page","pageSize"],"example":{"items":[{"id":"1042","at":"2026-11-23T13:05:00.000Z","area":"products","action":"shop_product.update","actionText":{"en":"Changed a product","ar":"عدّل منتجًا"},"entity":{"type":"shop_product","id":"…","name":"Dishwashing Liquid, Lemon · 1.5 L"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"company_user","id":"…","name":"Hamad Al Kuwari","label":null},"changes":[{"field":"price","label":{"en":"Price","ar":"السعر"},"kind":"money","before":11,"after":9.5},{"field":"wasPrice","label":{"en":"Price before the offer","ar":"السعر قبل العرض"},"kind":"money","before":null,"after":11}]},{"id":"1041","at":"2026-11-23T12:40:00.000Z","area":"stock","action":"shop_product.stock","actionText":{"en":"Changed the stock","ar":"عدّل المخزون"},"entity":{"type":"shop_product","id":"…","name":"Floor Cleaner, Pine · 2 L"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"company_user","id":"…","name":"Hamad Al Kuwari","label":null},"changes":[{"field":"stock","label":{"en":"Stock","ar":"المخزون"},"kind":"number","before":24,"after":22},{"field":"reason","label":{"en":"Reason","ar":"السبب"},"kind":"reason","before":null,"after":"damaged"},{"field":"qty","label":{"en":"Quantity","ar":"الكمية"},"kind":"fact","before":null,"after":2}]},{"id":"1037","at":"2026-11-22T09:12:00.000Z","area":"shop","action":"shop_store.update","actionText":{"en":"Changed the shop","ar":"عدّل المتجر"},"entity":{"type":"shop_store","id":"sidra-mart","name":"Sidra Mart"},"store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"by":{"type":"cleany","id":null,"name":null,"label":{"en":"Cleany","ar":"كليني"}},"changes":[{"field":"commissionPct","label":{"en":"Cleany's fee","ar":"رسوم كليني"},"kind":"pct","before":12,"after":10}]}],"total":3,"page":1,"pageSize":30,"pages":1,"people":[{"type":"company_user","id":"…","name":"Hamad Al Kuwari"},{"type":"cleany","id":null,"name":null}]}},
  {"method":"get","path":"/api/v1/shop/overview","tag":"Shop: Cleany Mart","access":"shop","summary":"The shop's overview for the company's home: what needs the shop now, today's and this month's numbers, card money, stock, what to look at","description":"Every login of a company that runs a shop; each part comes only to the roles that open it (null otherwise). `needs` (shop orders: owners, managers, branch managers, orders): `orders.new` (to accept or reject), `orders.noDriver` (ready for pickup with no driver), `orders.failed` (back at the shop after a failed delivery), `orders.out` (on the way), `orders.late` (after delivery 8: running late, as the Late tab counts them), `orders.noPhoto` (a driver asks to deliver without the photo: approve or refuse), `returns.decide` (to accept or reject), `returns.collect` (accepted, with no driver yet), `returns.withCleany` (the customer took it to Cleany); a login kept to some branches counts those branches'. `stock` (products and stock; not for Cleany's own company, whose shop is kept in Cleany's dashboard): as Products & stock counts them: `low` (at or under its low-stock line), `out` (none left), `waiting` (for Cleany's review), `turnedDown` (not approved, or hidden by Cleany). `numbers` (reports: owners, managers, accounts): `today` against yesterday and `month` (this month so far) against the same number of days before it, each with `cards` (`now` and `before`, counted as in GET /shop/reports: `definitions`), and `days`: the last 30 days (orders placed and delivered, sales, refunds). `cards` (the wallet: owners, managers, accounts; null without card money): what Cleany owes now and what's coming, as on the Wallet page. `alerts.shops`: its shops out of the app (`setup` with what's `missing`, `suspended` or `closed` with Cleany's `reason`, or `active` while the company isn't); `alerts.documents` (owners and managers): the CR certificate and trade licence expired, ending within 30 days, without a date, or with a renewal turned down (`renewal`: pending or rejected with its note); `alerts.drivers` (drivers: a branch login, its branches' drivers): licences expired or ending within 30 days. `today`: Qatar's day the numbers count to.","example":{"today":"2026-11-24","needs":{"orders":{"new":3,"noDriver":1,"failed":1,"out":2,"late":1,"noPhoto":0},"returns":{"decide":2,"collect":0,"withCleany":1}},"stock":{"low":4,"out":1,"waiting":2,"turnedDown":0},"numbers":{"today":{"from":"2026-11-24","to":"2026-11-24","previous":{"from":"2026-11-23","to":"2026-11-23"},"cards":{"orders":{"now":12,"before":9},"netSales":{"now":1240,"before":1105.5},"…":{"now":0,"before":0}}},"month":{"from":"2026-11-01","to":"2026-11-24","previous":{"from":"2026-10-08","to":"2026-10-31"},"cards":{"orders":{"now":214,"before":188},"netSales":{"now":18900,"before":16450},"…":{"now":0,"before":0}}},"days":[{"key":"2026-10-26","placed":7,"delivered":6,"sales":512,"refunds":0}],"definitions":[{"key":"orders","label":{"en":"Orders placed","ar":"الطلبات المستلمة"},"text":{"en":"The orders placed in the period, whatever happened to them since, by their status today.","ar":"…"}}]},"cards":{"payableNow":2300,"coming":1150,"nextAt":"2026-11-28T09:40:00.000Z"},"alerts":{"shops":[],"documents":[{"kind":"trade","expiry":"expiring","expiresOn":"2026-12-06","daysLeft":12,"renewal":null}],"drivers":[{"id":"…","name":"Maria Santos","nameAr":"ماريا سانتوس","licenceExpiry":"2026-11-29","licence":"expiring","daysLeft":5}]}},"errors":[["NO_SHOP","The company runs no shop"]]},
  {"method":"get","path":"/api/v1/shop/reports","tag":"Reports","access":"shop","summary":"Shop -> Reports (Mart delivery 7): the company's shops over a period, against the one before","description":"Filters: `from`, `to` (YYYY-MM-DD, Qatar days; this month so far by default; up to 400 days), `store` (one of the company's shops), `branch` (its id), `method` (cash · card_on_delivery · online), `driver` (a team member's id). Against the period before of the same length (`cards`: each number `now` and `before`); `timeline` by day up to 62 days, else by month. How each number is counted (also in `definitions`, in English and Arabic): orders placed by the day they were placed, with their status today (`orders.byStatus`; `returned`: some or all of it refunded); a sale on the day it's delivered (`grossSales` at the price before any offer, `discounts`: what offers took off, from 23 November 2026), a return on the day it's refunded (`returns`: the products, at the price paid); `netSales` = gross − discounts − returns; `deliveryFees`: of the orders delivered, less the ones refunded with a whole order; `collected` / `owed`: the orders delivered whose money was taken / not yet; `cleanyFees`: Cleany's fees in the period less the ones given back; `keeps` = net sales + delivery fees − Cleany's fees (before the shop's own costs). `byMethod`: the delivered orders by payment (card payments show once they're on: `cardNote` until then); `products.top` (best sellers, 20), `products.fewest` (10, none sold first), `products.returned` (10); `categories`, `branches` (with the average minutes from placed to delivered), `drivers` (deliveries, the cash they took, failed deliveries, returns collected and refunds paid), `lowStock` (now; a branch's stock when `branch` is given). `options`: the filters' choices. `shops`: null (Cleany's team only). New filters (after delivery 8): `product` and `category` (their ids) and `employee` (a login of the shop's company). With a product or a category, the money is its lines and the orders are the ones that include it (`byLine` true); what's only counted per order is null: the cards `deliveryFees`, `collected`, `owed`, `cleanyFees`, `keeps`, `byMethod`'s `collected` and `owed`, `returns.deliveryFees` and `refunded`, `cleany`, the drivers' `cash` and `refunds`. With an employee, the orders that login accepted or rejected. `employees`: each login who did something in the period (`accepted` with `minutesToAccept`, `rejected`, `ready`, `drivers`, `collected`: cash recorded at the shop, `returnsDecided`, `refundsMarked`, `stockChanges`). `payments` (null with a product or a category): card payments online in the period, each `{ count, amount }`: `paid`, `failed`, `waiting` (a payment page not finished), `unpaidOrders` (cancelled before their payment came: the shop never saw them), `refunded` and `refundsWaiting` (refunds to the card); card brands come with the gateway. `cardMoney` (null without a partner company's shop): for whole companies whatever the other filters (a shop narrows it to its company): `sales` (card sales into the wallets), `returns` (refunded to the card), `payouts` in the period, and now `payableNow`, `coming`, `nextAt`. `notes`: how these are counted, in English and Arabic. `options` adds `products` (up to 500), `categories` and `employees`.","query":["from","to","store","branch","method","driver","product","category","employee"],"example":{"period":{"from":"2026-11-01","to":"2026-11-23","days":23,"previous":{"from":"2026-10-09","to":"2026-10-31"},"step":"day"},"filters":{"store":null,"branch":null,"method":null,"driver":null,"product":null,"category":null,"employee":null},"byLine":false,"options":{"stores":[{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"}],"branches":[{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد"}],"drivers":[{"id":"…","name":"Joy Mendoza","nameAr":"جوي مندوزا"},{"id":"…","name":"Maria Santos","nameAr":"ماريا سانتوس"}],"methods":[{"key":"cash","label":{"en":"Cash","ar":"نقدًا"}},{"key":"card_on_delivery","label":{"en":"Card at the door","ar":"بالبطاقة عند الباب"}}],"products":[{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر"}],"categories":[{"id":"…","store":"sidra-mart","nameEn":"Floor cleaners","nameAr":"منظفات الأرضيات"}],"employees":[{"id":"…","name":"Hamad Al Kuwari","nameAr":"حمد الكواري","role":"owner"}]},"cards":{"orders":{"now":8,"before":0},"grossSales":{"now":71,"before":0},"discounts":{"now":0,"before":0},"returns":{"now":38,"before":0},"netSales":{"now":33,"before":0},"deliveryFees":{"now":0,"before":0},"collected":{"now":83,"before":0},"owed":{"now":0,"before":0},"cleanyFees":{"now":3.3,"before":0},"keeps":{"now":29.7,"before":0}},"orders":{"placed":8,"byStatus":{"new":0,"accepted":0,"ready":0,"out":0,"delivered":2,"cancelled":6},"returned":1,"delivered":2,"collected":2,"owed":0},"returns":{"count":2,"whole":1,"partial":1,"products":38,"deliveryFees":12,"refunded":50},"cleany":{"charged":13.7,"back":10.4,"net":3.3},"timeline":[{"key":"2026-11-22","placed":3,"delivered":2,"sales":71,"refunds":0},{"key":"2026-11-23","placed":5,"delivered":0,"sales":0,"refunds":50}],"byMethod":[{"key":"cash","label":{"en":"Cash","ar":"نقدًا"},"orders":2,"amount":83,"collected":83,"owed":0}],"cardNote":{"en":"Card payments show here once they're on: for now customers pay in cash on delivery.","ar":"تظهر هنا مدفوعات البطاقات بعد تفعيلها: يدفع العملاء حاليًا نقدًا عند التوصيل."},"products":{"top":[{"id":"…","store":"sidra-mart","nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","sku":null,"qty":5,"sales":55,"returnedQty":2,"returnedValue":22},{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","sku":null,"qty":1,"sales":16,"returnedQty":1,"returnedValue":16}],"fewest":[{"id":"…","store":"sidra-mart","nameEn":"Kitchen Sponges ×6","nameAr":"إسفنج المطبخ ×6","sizeEn":"6 pieces","sizeAr":"6 قطع","sku":null,"stock":60,"qty":0},{"id":"…","store":"sidra-mart","nameEn":"Laundry Powder","nameAr":"مسحوق الغسيل","sizeEn":"3 kg","sizeAr":"3 كغ","sku":null,"stock":25,"qty":0}],"returned":[{"id":"…","store":"sidra-mart","nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","sku":null,"qty":5,"sales":55,"returnedQty":2,"returnedValue":22},{"id":"…","store":"sidra-mart","nameEn":"Floor Cleaner, Pine","nameAr":"منظف الأرضيات، صنوبر","sizeEn":"2 L","sizeAr":"2 لتر","sku":null,"qty":1,"sales":16,"returnedQty":1,"returnedValue":16}],"count":2},"categories":[{"store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","qty":5,"sales":55},{"store":"sidra-mart","key":"cleaning_solutions","nameEn":"Floors & Surfaces","nameAr":"الأرضيات والأسطح","qty":1,"sales":16}],"branches":[{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","placed":6,"delivered":2,"cancelled":4,"sales":71,"minutes":0},{"id":"…","store":"sidra-mart","nameEn":"E2E Al Waab","nameAr":null,"placed":1,"delivered":0,"cancelled":1,"sales":0,"minutes":null}],"drivers":[{"id":"…","name":"Maria Santos","nameAr":"ماريا سانتوس","deliveries":2,"cash":83,"failed":1,"pickups":0,"refunds":0},{"id":"…","name":"Joy Mendoza","nameAr":"جوي مندوزا","deliveries":0,"cash":0,"failed":1,"pickups":1,"refunds":11}],"lowStock":[],"shops":null,"employees":[{"id":"…","name":"Hamad Al Kuwari","nameAr":"حمد الكواري","role":"owner","accepted":14,"minutesToAccept":6,"rejected":2,"ready":9,"drivers":15,"collected":0,"returnsDecided":3,"refundsMarked":1,"stockChanges":10}],"payments":{"paid":{"count":26,"amount":1170},"failed":{"count":3,"amount":135},"waiting":{"count":0,"amount":0},"unpaidOrders":{"count":2,"amount":90},"refunded":{"count":4,"amount":162},"refundsWaiting":{"count":0,"amount":0}},"cardMoney":{"companies":1,"sales":{"count":4,"amount":180},"returns":{"count":1,"amount":22},"payouts":{"count":1,"amount":45},"payableNow":68,"coming":45,"nextAt":"2026-11-28T09:40:00.000Z"},"notes":{"byLine":{"en":"With a product or a category chosen, the money is that product's (or category's) lines…","ar":"…"},"employees":{"en":"…","ar":"…"},"payments":{"en":"…","ar":"…"},"cardMoney":{"en":"…","ar":"…"}},"definitions":[{"key":"orders","label":{"en":"Orders placed","ar":"الطلبات المستلمة"},"text":{"en":"The orders placed in the period, whatever happened to them since, by their status today.","ar":"الطلبات التي وصلت خلال الفترة، أيًّا كان ما حدث لها بعد ذلك، موزّعة حسب حالتها اليوم."}},{"key":"…","label":{"en":"…","ar":"…"},"text":{"en":"…","ar":"…"}}]},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  {"method":"get","path":"/api/v1/shop/reports/orders","tag":"Reports","access":"shop","summary":"The report's orders: placed or delivered in the period, newest first, each with its money","description":"The report's filters, and `status` (new · accepted · ready · out · delivered · cancelled: where it is now), `page`, `pageSize` (up to 100). Each order: its dates, status (`group`: the report's), shop, branch, driver, payment, items, products (`subtotal`, at the price paid), `discount` (what offers took off), `deliveryFee`, `total`, `cleanyFee` (net of any given back) and `refunded`. `product`, `category` and `employee` as in GET /shop/reports: the orders that include the product or category, or that the login accepted or rejected.","query":["from","to","store","branch","method","driver","product","category","employee","status","page","pageSize"],"example":{"orders":[{"id":"…","ref":"CS-2026-0157","placedAt":"2026-11-23T11:55:49.559Z","deliveredAt":"2026-11-23T11:55:55.363Z","cancelledAt":null,"status":"delivered","group":"delivered","store":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"branch":{"nameEn":"Al Sadd","nameAr":"السد"},"driver":{"name":"Maria Santos","nameAr":"ماريا سانتوس"},"payMethod":"cash","paymentStatus":"collected","items":3,"subtotal":38,"discount":0,"deliveryFee":12,"total":50,"cleanyFee":0,"refunded":50}],"total":2,"page":1,"pageSize":20,"pages":1},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  {"method":"get","path":"/api/v1/shop/reports/file","tag":"Reports","access":"shop","summary":"Download the report: Excel (everything) or PDF (the summary)","description":"`format`: xlsx · pdf; `lang`: en · ar (the login's language by default; Arabic sheets read right to left); the report's filters. Excel: Summary, By day (or By month), Orders (every order, up to 10,000), Products, Categories, Branches, Drivers, Returns, Low stock, How each number is counted. PDF: the numbers, the orders by status and by payment, returns and fees, low stock, the best and fewest sold, branches, drivers, how each number is counted. Named `cleany-shop-report-<shop or all>-<from>-to-<to>.xlsx`. `product`, `category` and `employee` as in GET /shop/reports: the orders that include the product or category, or that the login accepted or rejected.","query":["format","lang","from","to","store","branch","method","driver","product","category","employee"],"file":true,"fileTypes":["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/pdf"],"errors":[["PDF_UNAVAILABLE","The server can't print PDFs right now"],["STORE_NOT_FOUND","Not one of the company's shops"],["INVALID_PERIOD","`from` is after `to`"],["PERIOD_TOO_LONG","Over 400 days"]]},
  // ---------------------------------------------------------------- the Team app's employee sign-in
  {"method":"post","path":"/api/v1/team/{id}/login","tag":"Team & schedule","access":"signedIn","summary":"Turn on a member's Team app sign-in: an employee ID (E1001…, kept) and a password (given, or made up and answered once)","description":"A new password signs the member out of the app.","body":{"password":"Team-pass-123"},"example":{"employeeId":"E1001","enabled":true,"password":null},"errors":[["STAFF_NOT_FOUND","Not this company's"]]},
  {"method":"delete","path":"/api/v1/team/{id}/login","tag":"Team & schedule","access":"signedIn","summary":"Turn off a member's Team app sign-in (signed out at once; the employee ID is kept)","example":{"employeeId":"E1001","enabled":false,"password":null},"errors":[["STAFF_NOT_FOUND","Not this company's"]]},
  {"method":"post","path":"/api/v1/team/{id}/invite","tag":"Team & schedule","access":"signedIn","summary":"Invite a member to the Team app: a link (or its code) to send them by WhatsApp or SMS; they choose their own password with it","description":"Mart step 5. The link opens the dashboard's join page (`link.en` / `link.ar`); the code (ABCD-EF23) can be typed in the Team app instead (POST /staff/auth/join). It works 7 days, once. The member's employee ID is given now if it wasn't. A new invitation ends the last one; so do setting a password here (POST /team/{id}/login), turning the sign-in off and removing the member. `message`: ready to send, in each language (the dashboard opens WhatsApp with it).","example":{"employeeId":"E1007","code":"K7PM-4RXT","expiresAt":"2026-11-30T09:00:00.000Z","link":{"en":"https://admin.cleany.qa/en/company/join?code=K7PM-4RXT","ar":"https://admin.cleany.qa/ar/company/join?code=K7PM-4RXT"},"message":{"en":"Hello Rashid, Sidra Cleaning has added you to the Cleany Team app. Choose your password here: https://admin.cleany.qa/en/company/join?code=K7PM-4RXT\nOr enter the code K7PM-4RXT in the Team app.\nYour employee ID: E1007. The invitation works for 7 days.","ar":"…"}},"errors":[["STAFF_NOT_FOUND","Not this company's"],["STAFF_INACTIVE","The member is inactive: make them active first"]]},
  {"method":"delete","path":"/api/v1/team/{id}/invite","tag":"Team & schedule","access":"signedIn","summary":"Withdraw the member's waiting invitation (its link stops working)","example":{"ok":true,"cancelled":true},"errors":[["STAFF_NOT_FOUND","Not this company's"]]},
  {"method":"patch","path":"/api/v1/team/{id}/driver","tag":"Team & schedule","access":"signedIn","summary":"A member's driver details (Mart step 5): a driver of the shop, in what, its plate and licence, the branches it delivers from, available now","description":"Any of the fields. `branches`: the company's shops' branches (none: every branch). A driver comes first when giving a shop order to someone (GET /shop/orders/{id}/candidates). A **branch manager** keeps its own drivers' details (a driver of one of its branches, or of every branch): the vehicle, plate, licence and availability; who drives, and for which branch, is the owner's or a manager's call (NOT_ALLOWED). Answers the member (its `driver`).","body":{"isDriver":true,"vehicle":"car","plate":"123456","licenceNo":"QL-29801","licenceExpiry":"2028-03-31","branches":["…"],"available":true},"example":"the member, as in GET /team","errors":[["STAFF_NOT_FOUND","Not this company's"],["BRANCH_NOT_FOUND","A branch that isn't the company's"],["BRANCH_NOT_YOURS","A branch manager: a driver of other branches only"]]},
  {"method":"post","path":"/api/v1/team/{id}/driver/photo","tag":"Team & schedule","access":"signedIn","summary":"A driver's photo (after delivery 8): the shop sees it on its orders and when choosing a driver, the customer while the delivery is on its way, the driver in the Team app","description":"Turned the right way up and cropped square (512 × 512 WebP), kept private; a new one replaces it. The logins that keep the drivers (owner, manager; a **branch manager** its own drivers' only). The change log records it. Answers the member (its `driver.photo`).","multipart":{"photo":"A JPG, PNG or WebP picture, 10 MB at most (send iPhone photos as JPEG)"},"example":"the member, as in GET /team","errors":[["NOT_A_DRIVER","Not a driver: make them one first (PATCH /team/{id}/driver)"],["FILE_REQUIRED","No photo"],["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_IMAGE","Not a JPG, PNG or WebP picture"],["STAFF_NOT_FOUND","Not this company's"],["BRANCH_NOT_YOURS","A branch manager: a driver of other branches only"]]},
  {"method":"delete","path":"/api/v1/team/{id}/driver/photo","tag":"Team & schedule","access":"signedIn","summary":"Remove a driver's photo (after delivery 8)","description":"Answers the member (`driver.photo` null). The change log records it.","example":"the member, as in GET /team","errors":[["PICTURE_NOT_FOUND","No photo"],["STAFF_NOT_FOUND","Not this company's"],["BRANCH_NOT_YOURS","A branch manager: a driver of other branches only"]]},
  {"method":"get","path":"/api/v1/team/{id}/driver/photo","tag":"Team & schedule","access":"signedIn","summary":"A driver's photo (after delivery 8), for the logins that see the drivers (the orders, the driver lists)","description":"A square picture (512 × 512, image/webp), with the same token; `v` (from `driver.photo.url`) changes with each photo, so a cached copy refreshes.","query":["v"],"file":true,"fileTypes":["image/webp"],"errors":[["FILE_NOT_FOUND","No photo, or not this company's member"]]},
  {"method":"post","path":"/api/v1/staff/auth/login","tag":"Team app: employees","access":"public","summary":"A team member signs in with the employee ID and password their company set","body":{"employeeId":"E1001","password":"Team-pass-123"},"example":{"accessToken":"…","expiresIn":900,"refreshToken":"…","refreshExpiresAt":"2026-12-11T10:00:00.000Z","staff":{"id":"…","employeeId":"E1001","name":"Grace Wanjiru","company":{"nameEn":"Sidra Cleaning"}}},"errors":[["WRONG_EMPLOYEE_LOGIN","Wrong employee ID or password"],["STAFF_LOGIN_OFF","The company turned the sign-in off, or the member is inactive"],["TOO_MANY_ATTEMPTS","Too many tries: wait 15 minutes"]]},
  {"method":"get","path":"/api/v1/staff/auth/join","tag":"Team app: employees","access":"public","summary":"An invitation by its code (Mart step 5): who it's for, from which company","description":"`code`: as sent (ABCD-EF23; spaces, dashes and small letters are fine). The dashboard's join page and the Team app show it before the member chooses a password.","query":["code"],"example":{"employeeId":"E1007","name":"Rashid","nameAr":"راشد","company":{"nameEn":"Sidra Cleaning","nameAr":"سدرة"},"expiresAt":"2026-11-30T09:00:00.000Z"},"errors":[["INVITE_INVALID","Wrong, used, expired or withdrawn: the company sends a new one"],["TOO_MANY_ATTEMPTS","Too many tries: wait 15 minutes"]]},
  {"method":"post","path":"/api/v1/staff/auth/join","tag":"Team app: employees","access":"public","summary":"Join with an invitation: the member chooses their password, their sign-in is turned on, and (the Team app) they're signed in","description":"Answers as POST /staff/auth/login (tokens and `staff`) with `employeeId` and `signedIn: true`; with `signIn: false` (the dashboard's join page) only `{ employeeId, signedIn: false }`: the member then signs in to the Team app with the employee ID and that password. The invitation is used (once).","body":{"code":"K7PM-4RXT","password":"Team-pass-123","signIn":true},"example":{"accessToken":"…","expiresIn":900,"refreshToken":"…","refreshExpiresAt":"…","employeeId":"E1007","signedIn":true,"staff":"as GET /staff/me"},"errors":[["INVITE_INVALID","Wrong, used, expired or withdrawn"],["WEAK_PASSWORD","8–200 characters with a letter and a number"],["COMPANY_DECLINED","The company can't use Cleany now"],["TOO_MANY_ATTEMPTS","Too many tries: wait 15 minutes"]]},
  {"method":"post","path":"/api/v1/staff/auth/refresh","tag":"Team app: employees","access":"public","summary":"New tokens for the refresh token (replaced each time; reusing an old one ends the sign-in: 401 SESSION_ENDED)","body":{"refreshToken":"…"}},
  {"method":"post","path":"/api/v1/staff/auth/logout","tag":"Team app: employees","access":"staff","summary":"Sign out (this sign-in)"},
  {"method":"get","path":"/api/v1/staff/me","tag":"Team app: employees","access":"staff","summary":"The signed-in member and their company","example":{"id":"…","employeeId":"E1001","name":"Grace Wanjiru","nameAr":"غريس وانجيرو","jobTitle":"Cleaner","jobTitleAr":"عاملة نظافة","phone":null,"lang":"en","company":{"id":"…","nameEn":"Sidra Cleaning","nameAr":"سدرة","kind":"partner"},"driver":{"isDriver":true,"vehicle":"car","plate":"123456","licenceNo":"QL-29801","licenceExpiry":"2028-03-31","licence":"valid","branches":[],"available":true,"availableAt":null,"photo":{"url":"/api/v1/staff/me/photo?v=…","updatedAt":"…"}}},"description":"`driver` (Mart step 5): the member's driver details when the company made them a driver (null otherwise); `available` is their switch (POST /staff/availability). `driver.photo` (after delivery 8): the photo their company set, `{ url, updatedAt }` (GET /staff/me/photo with the same token; null: none)."},
  {"method":"get","path":"/api/v1/staff/me/photo","tag":"Team app: employees","access":"staff","summary":"The member's own photo (after delivery 8: a driver's, set by the company)","description":"A square picture (512 × 512, image/webp), with the same token; `v` (from `driver.photo.url`) changes with each photo, so a cached copy refreshes.","query":["v"],"file":true,"fileTypes":["image/webp"],"errors":[["FILE_NOT_FOUND","No photo"]]},
  {"method":"post","path":"/api/v1/staff/availability","tag":"Team app: employees","access":"staff","summary":"A driver's switch (Mart step 5): can take deliveries now, or not","description":"The shop sees it when giving an order to someone (its drivers available now come first). Answers the member as GET /staff/me.","body":{"available":false},"example":"the member, as GET /staff/me","errors":[["NOT_A_DRIVER","The company hasn't made them a driver"]]},
  {"method":"put","path":"/api/v1/staff/me/password","tag":"Team app: employees","access":"staff","summary":"Change the member's own password (their other sign-ins end)","body":{"currentPassword":"Team-pass-123","newPassword":"New-pass-456"},"errors":[["WRONG_PASSWORD","The current password isn't right"],["WEAK_PASSWORD","8–200 characters with a letter and a number"]]},
  {"method":"get","path":"/api/v1/staff/schedule","tag":"Team app: employees","access":"staff","summary":"The member's own days: shift (or off) and their jobs and site visits, in order","description":"Query: `from` (YYYY-MM-DD, default today in Qatar), `days` (1–31, default 7).","query":["from","days"],"example":{"from":"2026-11-12","today":"2026-11-12","open":[],"days":[{"day":"2026-11-12","shift":{"from":"08:00","to":"17:00"},"items":[{"kind":"job","bookingId":"…","ref":"CLN-40012","status":"assigned","start":"…","end":"…"}]}]}},
  {"method":"get","path":"/api/v1/staff/jobs/{id}","tag":"Team app: employees","access":"staff","summary":"One of the member's jobs (the booking id): the visit, customer, address, services, payment, the customer's photos and videos, and the steps open to them","description":"`role`: `work` (assigned to the job) or `site_visit` (the inspection before a quotation). No order fee, no customer email and no internal timeline. `order.answers`: the booking form's answers; `files`: the customer's photos and videos (GET each `url` with the member's token). `can.start` is true from `assigned`: On the way and Arrived are optional. A site visit (`role: site_visit`): `can.inspect`, then `can.sendFinal` (the final quotation, with `quoteRules` for its preview). `shopOrders`: Cleany Shop orders the customer asked to come with this visit (Cleany's own visits): bring them and hand them over with GET /staff/deliveries/{id} and its steps (`can` once Cleany's company accepted them). Another job answers ORDER_NOT_FOUND.","example":JOB_EXAMPLE,"errors":[["ORDER_NOT_FOUND","Not one of the member's jobs"]]},
  {"method":"get","path":"/api/v1/staff/jobs/{id}/files/{fileId}","tag":"Team app: employees","access":"staff","summary":"One of the customer's photos or videos on the member's job","description":FILE_TEXT,"file":true,"errors":[["ORDER_NOT_FOUND","Not one of the member's jobs"],["FILE_NOT_FOUND","Not this job's"]]},
  {"method":"get","path":"/api/v1/staff/jobs","tag":"Team app: employees","access":"staff","summary":"My jobs: the member's own work, site visits and Cleany Shop deliveries, Active (soonest first) or Past (latest first), with each tab's count","description":"Active: the jobs they're on that are assigned or under way, the site visits booked with them, and the deliveries given to them (`kind: delivery`: `shopOrderId` opens it, GET /staff/deliveries/{id}; `bookingId` is null; `start` and `end` are the delivery time; `delivery { store, type, stage, itemCount, total, payment, window }` (`store { id, nameEn, nameAr }`: the shop to pick it up from; `type`: now · window · standard (now: `start` is when it was placed, `end` the end of its arrival time; `window` null); `stage`: Mart step 4's finer step: driver_assigned · picked_up · on_the_way · arrived · delivered…), `customer.phone` to call (the order's contact number, else the customer's; null on other rows); no `category` or `services`). Past: the jobs done, the visits inspected and the orders delivered. A job taken off them, moved or cancelled leaves the list (their notices say so); so does a delivery. A job's `shopOrders`: how many Cleany Shop orders come with the visit, still to hand over (they're on the job, not separate rows). `startOpensAt`: when the app shows Start (an hour before the arrival time). `money` (a job): `{ total, collected, balance }`; a job done with cash still owed is in **Past** with `balance` above 0 (POST /staff/jobs/{id}/payment still records it). `createdAt`: when the order was made; `doneAt`: when the job was done, or the visit inspected or the order delivered. Query: `tab` (active · past), `page`, `pageSize` (20, up to 100).","query":["tab","page","pageSize"],"example":{"items":[{"bookingId":"…","shopOrderId":null,"ref":"CLN-40003","kind":"job","status":"assigned","start":"2026-11-16T10:00:00.000Z","end":"2026-11-16T14:00:00.000Z","startOpensAt":"2026-11-16T09:00:00.000Z","doneAt":null,"createdAt":"2026-11-14T08:12:00.000Z","money":{"total":141,"collected":0,"balance":141},"category":{"key":"residential_cleaning","nameEn":"Residential Cleaning","nameAr":"تنظيف المنازل"},"services":[{"typeKey":"res_regular","nameEn":"Regular home cleaning","nameAr":"تنظيف منزلي دوري"}],"customer":{"name":"Mariam Al Thani"},"area":{"key":"the_pearl","nameEn":"The Pearl","nameAr":"اللؤلؤة"},"address":{"zone":"66","street":"Porto Arabia Drive","building":"12","buildingName":"Tower 12","unit":"1504","floor":"15"},"shopOrders":0,"delivery":null},{"bookingId":null,"shopOrderId":"…","ref":"CS-2026-0141","kind":"delivery","status":"confirmed","start":"2026-11-21T11:00:00.000Z","end":"2026-11-21T15:00:00.000Z","startOpensAt":null,"doneAt":null,"category":null,"services":[],"customer":{"name":"Aisha","phone":"+974 5512 7788"},"area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"},"address":{"zone":"38","street":"Al Sadd St","building":"12","buildingName":"","unit":"4","floor":"2"},"shopOrders":0,"delivery":{"store":{"id":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت"},"type":"window","stage":"driver_assigned","itemCount":3,"total":111,"payment":{"method":"cash","status":"due"},"window":{"from":"14:00","to":"18:00"}}}],"counts":{"active":4,"past":12},"total":4,"page":1,"pageSize":20,"pages":1}},
  {"method":"get","path":"/api/v1/staff/notices","tag":"Team app: employees","access":"staff","summary":"The member's own notices (their bell), newest first","description":"`kind`: `job_assigned` (a job given to them; `data.start`), `job_removed` (the office gave it to someone else), `job_moved` (the customer moved it: the office sets the new time and team), `job_cancelled` (it won't go ahead), `visit_assigned` / `visit_moved` (a site visit with them; `data.start`), `quote_accepted` / `quote_declined` (the customer's answer to their quotation). `data.bookingId` opens the job (GET /staff/jobs/{id}); `data.ref` is its reference. Cleany's own team, Cleany Shop's deliveries (`data.shopOrderId`, `data.day`, `data.slot`): `delivery_assigned` (a delivery given to them), `delivery_removed` (given to someone else), `delivery_cancelled` (it won't go out); after delivery 8, `delivery_no_photo_approved` (deliver it without the photo) and `delivery_no_photo_refused` (with why: take the photo or mark it failed). Mart delivery 7, return pickups (`data.shopReturnId`, GET /staff/returns/{id}): `return_assigned`, `return_removed`, `return_cancelled`. Texts in `Accept-Language`. Query: `limit` (30, up to 100), `before` (a `createdAt`, for the next page).","query":["limit","before"],"example":{"notices":[{"id":"…","kind":"job_assigned","title":"New job","body":"CLN-40003, Mon 16 Nov, 13:00: you're on the team.","data":{"bookingId":"…","ref":"CLN-40003","start":"2026-11-16T10:00:00.000Z"},"read":false,"createdAt":"…"}],"unread":1,"more":false}},
  {"method":"post","path":"/api/v1/staff/notices/{id}/read","tag":"Team app: employees","access":"staff","summary":"Mark one of the member's notices read (the push they tapped: its `noticeId`); answers the unread count left","example":{"id":"…","unread":2},"errors":[["NOTICE_NOT_FOUND","Not the member's notice"]]},
  {"method":"post","path":"/api/v1/staff/notices/read-all","tag":"Team app: employees","access":"staff","summary":"Mark all the member's notices read","example":{"unread":0}},
  {"method":"post","path":"/api/v1/staff/devices/register","tag":"Team app: employees","access":"staff","summary":"The member's install and push token (headers X-Device-Id and X-Platform), after sign-in and whenever the token changes","description":"The member's own notices (GET /staff/notices) go to their installs while their sign-in is on. Each new notice is pushed within about a minute (Firebase project cleany-ea0f7), in the install's language (X-Accept-Language / the locale sent here), with the iPhone badge = unread notices. The push `data`: the notice's own `data` keys (strings), `noticeId`, `kind` and `source: team_app`; on tap, open the notice and POST its read.","body":{"fcmToken":"fcm-token-from-firebase…"},"example":{"ok":true},"errors":[["INVALID_DEVICE_HEADERS","X-Device-Id or X-Platform missing"]]},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/on-the-way","tag":"Team app: employees","access":"staff","summary":"On the way (the customer is told)"},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/arrived","tag":"Team app: employees","access":"staff","summary":"Arrived"},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/start","tag":"Team app: employees","access":"staff","summary":"Start the work: straight from assigned too (On the way and Arrived are optional; it records the arrival)"},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/checklist","tag":"Team app: employees","access":"staff","summary":"Tick the services done, or skip one with why (the customer sees it)","body":{"done":["line id"],"skipped":[{"id":"line id","reason":"No access to the balcony."}]},"description":"Each line then has `state` (done · skipped · todo) and `skipReason`."},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/finish","tag":"Team app: employees","access":"staff","summary":"Finish the work, with up to 4 photos of it (optional)","description":"No body, or multipart/form-data with `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each). The job's `finishPhotos` then has them, each with its `url`; the company and the customer see them too.","multipart":{"photos":"0–4 pictures of the finished work (optional)"},"optionalBody":true,"errors":[["TOO_MANY_PHOTOS","More than 4"],["FILE_TOO_LARGE","A photo over 10 MB"],["FILE_NOT_ALLOWED","Not a JPG, PNG or WebP picture (send iPhone photos as JPEG)"]]},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/payment","tag":"Team app: employees","access":"staff","summary":"Payment collected on site: the amount taken, even when it differs from the total","description":"Any amount is kept as taken: less than the total, the rest stays owed (`money.paymentStatus: outstanding`, `money.collected` and `money.balance` = what's still owed; the customer's booking shows it in `due`) and is collected later the same way; the total or more: `collected`. `amount` > 0.","body":{"method":"cash","amount":135.9},"errors":[["AMOUNT_TOO_HIGH","More than what's still owed (money.balance)"],["ALREADY_PAID","All of it is recorded already"],["PAID_ONLINE","Paid online"]]},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/inspection","tag":"Team app: employees","access":"staff","summary":"The site visit's inspection, by its technician: the issue found, notes, up to 4 photos (visit_scheduled → inspected)","description":"JSON, or multipart/form-data with the same fields and `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each). Answers the job: `siteVisit.photos`, and `can.sendFinal` for the quotation.","body":{"issue":"Blocked drain line","findings":"Tray cracked"},"multipart":{"issue":"What was found (1000 characters)","findings":"Notes (4000 characters)","photos":"0–4 pictures"},"example":VISIT_JOB_EXAMPLE,"errors":[["WRONG_STEP","Not booked, or already recorded"],["TOO_MANY_PHOTOS","More than 4"],["FILE_TOO_LARGE","A photo over 10 MB"],["FILE_NOT_ALLOWED","Not a JPG, PNG or WebP picture (send iPhone photos as JPEG)"]]},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/final-quote","tag":"Team app: employees","access":"staff","summary":"The final quotation, by the technician who did the site visit (inspected → quote_sent; sent again, it replaces the earlier one)","description":"The work line by line, materials and parts (qty × price), labour, the time it takes. The server adds VAT (`quoteRules.vatRate`, percent) and the total; valid `quoteRules.validDays` (3). The customer accepts or declines it in the app; accepted, the company books the work like any order. Same body as POST /orders/{id}/final-quote.","body":{"issue":"Blocked drain line, cracked drain tray","work":["Clear the drain line","Replace the drain tray"],"materials":[{"name":"Drain tray","qty":1,"price":85}],"labour":180,"duration":{"value":3,"unit":"hours"},"note":"Parts in stock."},"example":VISIT_JOB_EXAMPLE,"errors":[["WRONG_STEP","Before the inspection, or the customer already answered"],["QUOTE_EMPTY","Adds up to nothing"],["QUOTE_TOO_HIGH","More than QAR 1,000,000 in all"],["ORDER_NOT_FOUND","Not the member's site visit"]]},
  {"method":"post","path":"/api/v1/staff/jobs/{id}/issue","tag":"Team app: employees","access":"staff","summary":"Report an issue to the office (the order's timeline and the company's bell)","body":{"note":"The customer isn't home"},"example":{"ok":true}},
  // ---------------------------------------------------------------- a partner shop's products and stock (the company dashboard → Shop, C170)
  {"method":"get","path":"/api/v1/shop/stores","tag":"Shop: Cleany Mart","access":"shop","summary":"The company's shops and where each stands: setup · active · suspended · closed","description":"Cleany makes a shop active (in the customer app) once nothing is `missing` from `readiness`: company (onboarded and active), branch (one on), products (one on, in stock), logo. `live`: in the app now. Suspended or closed: out of the app, no new orders, the open ones go on (`statusReason`: why). Each change comes to the bell (kind `shop_status`).","example":[{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","status":"setup","statusReason":null,"statusAt":"…","live":false,"readiness":{"ready":false,"missing":["branch","logo"],"checks":{"company":true,"branch":false,"products":true,"logo":false}},"branches":0,"products":5}]},
  {"method":"get","path":"/api/v1/shop/stores/{key}","tag":"Shop: Cleany Mart","access":"shop","summary":"A shop's profile as its company edits it (Mart step 5): what the app shows of it","description":"`commissionPct`: Cleany's fee on its products (Cleany's team sets it, with its place in the list, the review of its products, big brand and its status).","example":{"key":"sidra-mart","nameEn":"Sidra Mart","nameAr":"سدرة مارت","taglineEn":"Cleaning supplies, delivered fast","taglineAr":"مستلزمات التنظيف بتوصيل سريع","promoEn":"Up to 20% off","promoAr":"خصم حتى 20%","tagsEn":["Cleaning","Fast"],"tagsAr":["تنظيف","سريع"],"etaMin":30,"etaMax":60,"minOrder":20,"opensAt":"07:00","closesAt":"23:00","commissionPct":12,"status":"active","live":true,"logo":{"small":"…","medium":"…","large":"…"},"cover":null,"updatedAt":"…"},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"patch","path":"/api/v1/shop/stores/{key}","tag":"Shop: Cleany Mart","access":"shop","summary":"Change the shop's profile: the app shows it at once","description":"Any of: the names, taglines, promo line, tags (up to 8, each up to 24 characters), the delivery time in minutes (`etaMin` and `etaMax`: both or neither), the smallest order, the hours (`opensAt` and `closesAt`: both or neither: all day). Answers the profile.","body":{"promoEn":"20% off this week","promoAr":"خصم 20% هذا الأسبوع","etaMin":30,"etaMax":45},"example":"the profile, as GET","errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"post","path":"/api/v1/shop/stores/{key}/logo","tag":"Shop: Cleany Mart","access":"shop","summary":"The shop's logo (replaces the last; a logo is needed before Cleany can make a shop active)","multipart":{"file":"JPG, PNG or WebP, up to 10 MB (square)"},"example":"the profile","errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"delete","path":"/api/v1/shop/stores/{key}/logo","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove the shop's logo","example":"the profile","errors":[["PICTURE_NOT_FOUND","There's no logo"]]},
  {"method":"post","path":"/api/v1/shop/stores/{key}/cover","tag":"Shop: Cleany Mart","access":"shop","summary":"The shop's cover: the wide picture at the top of its page in the app (replaces the last)","multipart":{"file":"JPG, PNG or WebP, up to 10 MB (wide, e.g. 1200 × 400)"},"example":"the profile","errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"delete","path":"/api/v1/shop/stores/{key}/cover","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove the shop's cover","example":"the profile","errors":[["PICTURE_NOT_FOUND","There's no cover"]]},
  {"method":"get","path":"/api/v1/shop/settings","tag":"Shop: Cleany Mart","access":"shop","summary":"The shop's delivery settings (Mart step 5), with the next 7 days' windows","description":"`store`: one of the company's shops (none: its first). `fee` (QAR) covers `feeBaseKm` from the branch, each km more adds `feePerKm`; `deliverNow`: it delivers now too; free from `freeOver` (or `freeAll`); `standardDays`: \"free in N days\"; `maxPerProduct`: the most of one product in an order; `capacity`: orders per window (0: no limit); `closedDays`: days without delivery; `returnDays` (delivery 7): days after delivery a customer can ask for a return (0 to 30; 0: none through the app).","query":["store"],"example":{"store":"sidra-mart","settings":{"fee":10,"feeBaseKm":3,"feePerKm":0,"deliverNow":true,"freeOver":150,"freeAll":false,"standardDays":2,"maxPerProduct":10,"capacity":20,"closedDays":["2026-12-18"],"returnDays":7},"slots":"the delivery windows","days":"the next 7 days: each window open or why not, with its orders","updatedAt":"…"},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"put","path":"/api/v1/shop/settings","tag":"Shop: Cleany Mart","access":"shop","summary":"Save the shop's delivery settings: new orders follow at once (the ones placed keep theirs)","description":"All the fields (as GET answers them); past closed days drop off; `returnDays` left out: kept as it is. Answers as GET.","query":["store"],"body":{"fee":10,"feeBaseKm":3,"feePerKm":0,"deliverNow":true,"freeOver":150,"freeAll":false,"standardDays":2,"maxPerProduct":10,"capacity":20,"closedDays":["2026-12-18"],"returnDays":7},"example":"as GET","errors":[["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"get","path":"/api/v1/shop/areas","tag":"Shop: Cleany Mart","access":"shop","summary":"The areas Cleany serves (a branch's area and delivery zones)","example":[{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"}]},
  {"method":"get","path":"/api/v1/shop/branches","tag":"Shop: Cleany Mart","access":"shop","summary":"A shop's branches, the main one first","description":"`store`: one of the company's shops (none: its first). An order goes out from the first branch that's on (the main one, then in order) whose `zones` cover the address's area (no zones: every area); the order carries it (`branch`). A shop without branches delivers to every area. `prepMinutes`: to get an order ready. After delivery 8, `largeOrder`: `{ fromItems, extraMinutes }` (null: none): a basket of `fromItems` items or more takes `extraMinutes` more to get ready, added to a delivery now's arrival time (the customer is told why; delivery windows don't change). `radiusKm` (Mart step 3): the branch delivers within so many km of its map pin (null: no limit). An order goes out from the branch that delivers to the address (its zones and radius), is open, is nearest and has everything in stock.","query":["store"],"example":[{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"},"address":"Al Sadd Street","location":{"lat":25.2849,"lng":51.4925},"phone":"+97444001234","zones":[],"radiusKm":15,"opensAt":"07:00","closesAt":"23:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":12,"createdAt":"…","updatedAt":"…"}]},
  {"method":"post","path":"/api/v1/shop/branches","tag":"Shop: Cleany Mart","access":"shop","summary":"Add a branch (a shop's first one is its main one)","description":"`area`: the area it's in; `zones`: the areas it delivers to (keys from GET /shop/areas; empty: every area); `location`: its map pin, in Qatar; `phone`: +974 and 8 digits; `opensAt` / `closesAt`: both or neither (all day). `radiusKm` (Mart step 3): it delivers within so many km of its pin (0.5–100; needs `location`; null: no limit, its zones decide). `largeOrder` (after delivery 8): `{ fromItems (2–1000), extraMinutes (5–240) }`, or null for none.","body":{"store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","area":"al_sadd","address":"Al Sadd Street","location":{"lat":25.2849,"lng":51.4925},"phone":"+974 4400 1234","zones":[],"radiusKm":8,"opensAt":"07:00","closesAt":"23:00","prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15}},"example":{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"},"address":"Al Sadd Street","location":{"lat":25.2849,"lng":51.4925},"phone":"+97444001234","zones":[],"radiusKm":8,"opensAt":"07:00","closesAt":"23:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":12,"createdAt":"…","updatedAt":"…"},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"],["AREA_NOT_FOUND","Not an area Cleany serves (`details.areas`)"],["VALIDATION_ERROR","A radius without the map pin (`location`)"]]},
  {"method":"patch","path":"/api/v1/shop/branches/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Change a branch (`main: true` makes it the main one)","body":{"zones":["al_sadd","al_waab"],"active":true,"radiusKm":8},"example":{"id":"…","store":"sidra-mart","nameEn":"Al Sadd","nameAr":"السد","area":{"key":"al_sadd","nameEn":"Al Sadd","nameAr":"السد"},"address":"Al Sadd Street","location":{"lat":25.2849,"lng":51.4925},"phone":"+97444001234","zones":[],"radiusKm":8,"opensAt":"07:00","closesAt":"23:00","openNow":true,"prepMinutes":20,"largeOrder":{"fromItems":20,"extraMinutes":15},"main":true,"sortOrder":0,"active":true,"openOrders":0,"orders":12,"createdAt":"…","updatedAt":"…"},"errors":[["BRANCH_NOT_FOUND","Not one of the company's branches"],["AREA_NOT_FOUND","Not an area Cleany serves"]]},
  {"method":"delete","path":"/api/v1/shop/branches/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove a branch (the next one becomes the main one)","example":{"ok":true},"errors":[["BRANCH_BUSY","Orders under way from it"],["BRANCH_NOT_FOUND","Not one of the company's branches"]]},
  {"method":"get","path":"/api/v1/shop/categories","tag":"Shop: Cleany Mart","access":"shop","summary":"A shop's own categories in its order, with their subcategories","description":"`store`: one of the company's shops (none: its first). Each shop has its own categories (Cleany Mart): the company adds, names (English and Arabic), orders, switches off and removes them, with an icon, a colour and a photo for the app's tile. A product's `category` is one of its shop's, by its `key`. The app shows the categories that are on, not hidden by Cleany (`cleanyHidden`; why: `hiddenNote`) and have products in the app, with their subcategories that are on and have products; a category switched off or hidden takes its products out of the app. `products`: its products in the app (a product's sizes once); `allProducts`: every one.","query":["store"],"example":[{"id":"…","store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","descEn":"Dish soap and degreasers.","descAr":"صابون الأطباق ومزيلات الدهون.","icon":"utensils","tint":"#b38446","photo":null,"sortOrder":1,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":1,"allProducts":1,"subcategories":[{"id":"…","category":"kitchen_care","nameEn":"Dish care","nameAr":"العناية بالأطباق","sortOrder":0,"active":true,"products":1}]}]},
  {"method":"post","path":"/api/v1/shop/categories","tag":"Shop: Cleany Mart","access":"shop","summary":"Add a category to one of the company's shops","description":"At the end of the shop's order unless `sortOrder`; its `key` is made from the English name unless given (unique in the shop).","body":{"store":"sidra-mart","nameEn":"Floor Care","nameAr":"العناية بالأرضيات","icon":"brush","tint":"#80612f"},"example":{"id":"…","store":"sidra-mart","key":"floor_care","nameEn":"Floor Care","nameAr":"العناية بالأرضيات","descEn":"","descAr":"","icon":"brush","tint":"#80612f","photo":null,"sortOrder":6,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":0,"allProducts":0,"subcategories":[]},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"],["CATEGORY_KEY_TAKEN","The shop has a category with this key"]]},
  {"method":"patch","path":"/api/v1/shop/categories/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Change a category (its names, descriptions, icon, colour, place; `active: false` takes it and its products out of the app)","body":{"nameEn":"Kitchen","active":true},"example":{"id":"…","store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","descEn":"Dish soap and degreasers.","descAr":"صابون الأطباق ومزيلات الدهون.","icon":"utensils","tint":"#b38446","photo":null,"sortOrder":1,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":1,"allProducts":1,"subcategories":[{"id":"…","category":"kitchen_care","nameEn":"Dish care","nameAr":"العناية بالأطباق","sortOrder":0,"active":true,"products":1}]},"errors":[["SHOP_CATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"delete","path":"/api/v1/shop/categories/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove a category with no products in it (its subcategories go too)","example":{"ok":true},"errors":[["CATEGORY_IN_USE","Products are in it (`details.products`): move them to another category first, or switch it off"],["SHOP_CATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"put","path":"/api/v1/shop/categories/order","tag":"Shop: Cleany Mart","access":"shop","summary":"Put a shop's categories in a new order (every one of them, by id)","body":{"store":"sidra-mart","ids":["…","…"]},"example":[{"id":"…","store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","descEn":"Dish soap and degreasers.","descAr":"صابون الأطباق ومزيلات الدهون.","icon":"utensils","tint":"#b38446","photo":null,"sortOrder":1,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":1,"allProducts":1,"subcategories":[{"id":"…","category":"kitchen_care","nameEn":"Dish care","nameAr":"العناية بالأطباق","sortOrder":0,"active":true,"products":1}]}],"errors":[["VALIDATION_ERROR","Not each of the shop's categories once"],["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"post","path":"/api/v1/shop/categories/{id}/photo","tag":"Shop: Cleany Mart","access":"shop","summary":"Upload the category's photo (the app's tile; replaces the current one)","multipart":{"file":"A JPG, PNG or WebP picture, 10 MB at most"},"example":{"id":"…","store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","descEn":"Dish soap and degreasers.","descAr":"صابون الأطباق ومزيلات الدهون.","icon":"utensils","tint":"#b38446","photo":null,"sortOrder":1,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":1,"allProducts":1,"subcategories":[{"id":"…","category":"kitchen_care","nameEn":"Dish care","nameAr":"العناية بالأطباق","sortOrder":0,"active":true,"products":1}]},"errors":[["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_ALLOWED","Not a JPG, PNG or WebP picture"],["SHOP_CATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"delete","path":"/api/v1/shop/categories/{id}/photo","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove the category's photo (the tile shows its icon and colour)","example":{"id":"…","store":"sidra-mart","key":"kitchen_care","nameEn":"Kitchen & Dishes","nameAr":"المطبخ والأطباق","descEn":"Dish soap and degreasers.","descAr":"صابون الأطباق ومزيلات الدهون.","icon":"utensils","tint":"#b38446","photo":null,"sortOrder":1,"active":true,"cleanyHidden":false,"hiddenNote":null,"products":1,"allProducts":1,"subcategories":[{"id":"…","category":"kitchen_care","nameEn":"Dish care","nameAr":"العناية بالأطباق","sortOrder":0,"active":true,"products":1}]},"errors":[["PICTURE_NOT_FOUND","No photo"],["SHOP_CATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"post","path":"/api/v1/shop/subcategories","tag":"Shop: Cleany Mart","access":"shop","summary":"Add a subcategory to one of the shop's categories","description":"`category`: one of the shop's categories, by its key.","body":{"store":"sidra-mart","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات"},"example":{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3},"errors":[["SHOP_CATEGORY_NOT_FOUND","Not one of the shop's categories"],["STORE_NOT_FOUND","Not one of the company's shops"]]},
  {"method":"patch","path":"/api/v1/shop/subcategories/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Change a subcategory","body":{"nameEn":"Mops & buckets","sortOrder":1},"example":{"id":"…","category":"cleaning_tools","nameEn":"Mops","nameAr":"ممسحات","sortOrder":0,"active":true,"products":3},"errors":[["SUBCATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"delete","path":"/api/v1/shop/subcategories/{id}","tag":"Shop: Cleany Mart","access":"shop","summary":"Remove a subcategory (its products stay, in the category)","example":{"ok":true},"errors":[["SUBCATEGORY_NOT_FOUND","Not one of the company's"]]},
  {"method":"get","path":"/api/v1/shop/products","tag":"Shop: products","access":"shop","summary":"The products of the company's partner shops, with each tab's count (all · low · out · inactive · review) and the company's shops","description":"Cleany's own shop isn't kept here (Cleany's team keeps it in the main dashboard). Query: `store`, `stock` (all · low: at or under its low-stock line · out · inactive · review: waiting for Cleany's review, turned down, or hidden by Cleany), `category`, `q` (the names, SKU, barcode, brand and search words), `page`, `pageSize` (50, up to 100). `wasPrice`: the price before an offer (struck through in the app). Changes show in the customer app at once, except a new product of a shop whose new products Cleany reviews (`stores[].reviewProducts`): `review.status` pending until Cleany approves it.\n\nCleany Mart: `group` (its sizes and packs share it), `sku` (one per shop), `barcode`, `brandEn` / `brandAr`, `unit` (piece · bottle · can · bag · box · carton · pack · set · roll · litre · kg · metre), `warningEn` / `warningAr` (safety warnings shown with it), `sdsUrl` (its safety data sheet), `maxPerOrder` (null: the shop's limit), `gallery` (up to 5 more photos), `review` and `cleanyHidden` (with Cleany's note).","query":["store","stock","category","q","page","pageSize"],"example":{"items":[{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…"}],"total":1,"page":1,"pageSize":50,"counts":{"all":1,"low":0,"out":0,"inactive":0,"review":0},"stores":[{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو","reviewProducts":false}]}},
  {"method":"post","path":"/api/v1/shop/products","tag":"Shop: products","access":"shop","summary":"Add a product to one of the company's shops (its opening stock written as received, in `branch` or the main one)","description":"`variantOf`: another product's id: this one is another size or pack of it (one product in the app, with a choice of sizes; each its own price, SKU and stock). `sku`: one per shop. A shop whose new products Cleany reviews: it waits (`review.status` pending) and shows in the app once approved. `offer` (Mart delivery 7 part 5): Buy X, get Y free, `{ buy, get, from?, to? }` (1 to 10 each; `from`/`to` YYYY-MM-DD, Qatar days, both counted; none: from now, until it's taken off; `null` takes it off): every buy + get units in a basket, get are free. One offer at a time: it ends `wasPrice`, and a `wasPrice` ends it (both at once: VALIDATION_ERROR). Products show it as `offer { buy, get, from, to, on (today), text { en, ar } }`; the change log records it.","body":{"store":"lulu","category":"kitchen_care","subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","price":11,"wasPrice":null,"stock":90,"lowStock":5,"bestSeller":true,"active":true,"sku":"LULU-DISH-15","brandEn":"Fairy","unit":"bottle","maxPerOrder":null},"status":201,"example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["STORE_NOT_FOUND","Not one of the company's shops"],["SHOP_CATEGORY_NOT_FOUND","No such category"],["SKU_TAKEN","Another product of the shop has this SKU"],["VARIANT_NOT_FOUND","`variantOf` isn't one of the shop's products"],["BRANCH_NOT_FOUND","Not one of the shop's branches"]]},
  {"method":"get","path":"/api/v1/shop/products/{id}","tag":"Shop: products","access":"shop","summary":"One product with its last 30 stock changes (`moves`: an order, a cancelled order, a count, a delivery, damage, an import, a transfer from a removed branch; `by`: the login, or Cleany), its other sizes and packs (`variants`) and each branch's stock (`branches`)","example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"patch","path":"/api/v1/shop/products/{id}","tag":"Shop: products","access":"shop","summary":"Change a product (any field but its shop and the stock); a new price counts for new orders only","description":"`leaveGroup: true`: it isn't a size of the others any more. A product Cleany turned down goes back to Cleany's review once changed. `offer` (Mart delivery 7 part 5): Buy X, get Y free, `{ buy, get, from?, to? }` (1 to 10 each; `from`/`to` YYYY-MM-DD, Qatar days, both counted; none: from now, until it's taken off; `null` takes it off): every buy + get units in a basket, get are free. One offer at a time: it ends `wasPrice`, and a `wasPrice` ends it (both at once: VALIDATION_ERROR). Products show it as `offer { buy, get, from, to, on (today), text { en, ar } }`; the change log records it.","body":{"price":10,"wasPrice":11,"maxPerOrder":6},"example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["PRODUCT_NOT_FOUND","Not one of the company's products"],["SHOP_CATEGORY_NOT_FOUND","No such category"],["SKU_TAKEN","Another product of the shop has this SKU"]]},
  {"method":"delete","path":"/api/v1/shop/products/{id}","tag":"Shop: products","access":"shop","summary":"Delete a product (gone from the app and the baskets; kept on past orders)","example":{"ok":true},"errors":[["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"post","path":"/api/v1/shop/products/{id}/stock","tag":"Shop: products","access":"shop","summary":"Change the stock: `count` (the number on the shelf now) · `received` (added) · `damaged` (taken out), with a note, in `branch` (a shop with branches; none: the main one)","description":"A shop with branches keeps each branch's stock (`branches` in the answer): the product's `stock` is their total, and an order goes out from a branch that has it all. A branch manager (Mart step 5) changes its own branches' stock only, naming the branch.","body":{"reason":"received","qty":24,"note":"Delivery from the warehouse","branch":"…"},"example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["NO_CHANGE","Already that"],["OUT_OF_STOCK","Fewer in stock than taken out"],["BRANCH_NOT_FOUND","Not one of the shop's branches"],["PRODUCT_NOT_FOUND","Not one of the company's products"],["BRANCH_NOT_YOURS","A branch manager: name one of its own branches"]]},
  {"method":"post","path":"/api/v1/shop/products/{id}/photo","tag":"Shop: products","access":"shop","summary":"Upload the product's photo (live in the app at once; replaces the current one)","multipart":{"file":"A JPG, PNG or WebP picture, square, 10 MB at most"},"errors":[["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_ALLOWED","Not a JPG, PNG or WebP picture"],["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"delete","path":"/api/v1/shop/products/{id}/photo","tag":"Shop: products","access":"shop","summary":"Remove the product's photo","errors":[["PICTURE_NOT_FOUND","No photo"],["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"post","path":"/api/v1/shop/products/{id}/gallery","tag":"Shop: products","access":"shop","summary":"Add one more photo (up to 5; the app shows them after its photo)","multipart":{"file":"A JPG, PNG or WebP picture, square, 10 MB at most"},"example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["TOO_MANY_PHOTOS","It has 5 more photos already"],["FILE_TOO_LARGE","Over 10 MB"],["FILE_NOT_ALLOWED","Not a JPG, PNG or WebP picture"],["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"delete","path":"/api/v1/shop/products/{id}/gallery/{photoId}","tag":"Shop: products","access":"shop","summary":"Remove one of its more photos (`gallery[].id`)","example":{"id":"…","store":{"key":"lulu","nameEn":"Lulu Hypermarket","nameAr":"لولو"},"category":{"key":"kitchen_care","nameEn":"Kitchen Care","nameAr":"العناية بالمطبخ"},"subcategory":null,"nameEn":"Dishwashing Liquid, Lemon","nameAr":"سائل غسيل الأطباق، ليمون","sizeEn":"1.5 L","sizeAr":"1.5 لتر","price":11,"wasPrice":null,"stock":90,"lowStock":5,"stockState":"in","descEn":"…","descAr":"…","howEn":"","howAr":"","searchWords":"dish","bestSeller":true,"sortOrder":1,"active":true,"sold":12,"photo":{"small":"…","medium":"…","large":"…"},"gallery":[{"id":"…","small":"…","medium":"…","large":"…"}],"group":"…","sku":"LULU-DISH-15","barcode":"6281234567890","brandEn":"Fairy","brandAr":"فيري","unit":"bottle","warningEn":"Keep away from children.","warningAr":"يحفظ بعيدًا عن الأطفال.","sdsUrl":null,"maxPerOrder":null,"offer":null,"review":{"status":"approved","note":null},"cleanyHidden":{"hidden":false,"note":null},"createdAt":"…","updatedAt":"…","moves":[{"id":"…","change":24,"stockAfter":90,"reason":"received","order":null,"note":"Delivery from the warehouse","by":"Lulu Operations","branch":{"nameEn":"Al Sadd","nameAr":"السد"},"at":"…"}],"variants":[{"id":"…","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"500 ml","sizeAr":"500 مل","price":5,"stock":40,"active":true}],"branches":[{"id":"…","nameEn":"Al Sadd","nameAr":"السد","main":true,"active":true,"stock":60},{"id":"…","nameEn":"Al Waab","nameAr":"الوعب","main":false,"active":true,"stock":30}]},"errors":[["PICTURE_NOT_FOUND","Not one of its photos"],["PRODUCT_NOT_FOUND","Not one of the company's products"]]},
  {"method":"get","path":"/api/v1/shop/products/import-template","tag":"Shop: products","access":"shop","summary":"The import file's template: a CSV with every column and two example rows (a product in two sizes)","description":"Columns: sku, group (rows with the same group are sizes of one product), name_en, name_ar, category (Cleany's key, e.g. kitchen_care), subcategory (its name; a new one is added), size_en, size_ar, unit, brand_en, brand_ar, price, was_price, stock, branch (its English name; none: the main one), low_stock, max_per_order, barcode, description_en, description_ar, how_to_use_en, how_to_use_ar, warning_en, warning_ar, sds_url, search_words, active (yes/no). Only name_en, category and price are needed for a new product; an empty cell leaves a product's value as it is.","file":true,"fileTypes":["text/csv"]},
  {"method":"post","path":"/api/v1/shop/products/import","tag":"Shop: products","access":"shop","summary":"Add or change many products from an Excel (.xlsx) or CSV file: `apply=false` checks it (the preview), `apply=true` saves the rows that are fine","description":"`store`: one of the company's shops (none: its first). A row whose `sku` is one of the shop's products changes that product (its `stock`: the number on the shelf now, a count); the others are new (`stock`: the opening stock). `category`: one of the shop's categories, by its key or name (another name adds a new category); `subcategory`: by its name (another one is added). Each row answers `action` (create · update · error), its `errors` (the row is left out) and `notes`. Up to 1,000 rows and 5 MB. A shop whose new products Cleany reviews: the new ones wait for Cleany.","query":["store","apply"],"multipart":{"file":"The .xlsx or .csv file (the first sheet; its first row: the column names, as the template's)"},"example":{"store":"lulu","applied":false,"summary":{"rows":2,"create":1,"update":1,"errors":0},"rows":[{"line":2,"sku":"FC-1L","nameEn":"Floor Cleaner, Pine","sizeEn":"1 L","action":"create","errors":[],"notes":[]},{"line":3,"sku":"LULU-DISH-15","nameEn":"Dishwashing Liquid, Lemon","sizeEn":"1.5 L","action":"update","errors":[],"notes":["Stock counted: 84"]}]},"errors":[["IMPORT_EMPTY","No rows under the column names"],["IMPORT_TOO_MANY","Over 1,000 rows"],["IMPORT_NO_HEADER","Its first row doesn't name the columns (no sku or name_en column)"],["IMPORT_FILE_INVALID","Not an .xlsx or .csv file"],["IMPORT_TOO_LARGE","Over 5 MB"],["STORE_NOT_FOUND","Not one of the company's shops"]]},
  // ---------------------------------------------------------------- the Shop's orders (the company's own shops, C170)
  {
    method: "get",
    path: "/api/v1/shop/orders",
    tag: "Shop: orders",
    access: "shop",
    summary: "The company's shop orders: new (waiting to be accepted) · current (accepted, ready or on the way; inside it preparing, ready, out) · past (delivered or cancelled) · late (running late), with each tab's count",
    description:
      "The orders of the company's own shops only (GET /me → `company.stores`); each row's `store { id, nameEn, nameAr, logo }` says which shop the items come from. " +
      "A login kept to some branches (a branch manager, an orders login with branches; Mart step 5) sees those branches' orders only: another's answers SHOP_ORDER_NOT_FOUND. " +
      "Query: `tab` (new, the default · current · past; Mart step 4, inside current: preparing (accepted) · ready (for pickup, a failed delivery back at the shop too) · out (picked up or on the way); after delivery 8: late, the orders running late at whichever step, the most late first), `q` (the reference, the customer's name or phone), `day` (the delivery day, YYYY-MM-DD), `store` (one of its shops), `branch`, `page`, `pageSize` (20, up to 50). " +
      "`stage` (Mart step 4): the finer step: new · accepted · ready · driver_assigned · picked_up · on_the_way · arrived · with_team · delivered · failed (back at the shop with no driver: give it to a driver again or reject it) · rejected · cancelled. `failed`: the last failed delivery (`{ at, reason, reasonText, note, count, byStaffId }`), or null. " +
      "New: the oldest first; current: the soonest delivery first; past: the latest first. " +
      "After delivery 8, `complaint`: a customer's complaint about it (Help & Support: open · in_review while one is under way · resolved; null: none). `noPhoto`: its driver's request to deliver it without the photo, this attempt's (pending: approve or refuse it · approved · refused · withdrawn; null: none). `late`: running late, 10 minutes past the latest time the customer was given (the end of a delivery now's `eta` range, or of its window) and not delivered or cancelled yet (never an order coming with a visit): `{ minutes (past that time), toldAt (when the customer and the shop were told: once, by the job shop-late-orders every 5 minutes; null: not yet) }`; null: not late. " +
      "`delivery.type`: `now` (Cleany Mart: as soon as possible, from the shop's nearest open " +
      "branch: `delivery.eta` { min, max }, the arrival time it was given in minutes from when it was placed; no `slot`), `window` (the day and time the customer chose), `standard` " +
      "(free, in 2–3 days: `day` and `slot` are set too) or `visit` (it comes with the customer's visit: `delivery.visit`, the visit's team brings it, no driver to choose). `delivery.distanceKm`: km from its branch (null: not known). " +
      "`delivery.slot`: w10 (10 AM–2 PM) · w14 (2–6 PM) · w18 (6–9 PM). `customer.phone`: the number to call for this order. `driver`: the team member delivering it, or null. " +
      "`status`: placed · confirmed · packed · out_for_delivery · delivered · cancelled. `payment.method`: online · card_on_delivery · cash; `payment.status`: paid · due · collected · refunded · void. " +
      "Mart delivery 8: an order paid by card online shows once it's paid (`payment.status` paid: the driver collects nothing); one waiting for its card payment, or cancelled before it was paid, is never listed (its page answers SHOP_ORDER_NOT_FOUND), nor counted in the tabs or the reports.",
    query: ["tab", "q", "day", "store", "page", "pageSize"],
    example: { orders: [SHOP_ROW_EXAMPLE], counts: { new: 2, preparing: 1, ready: 3, out: 1, current: 5, past: 31, late: 1 }, total: 5, page: 1, pageSize: 20, pages: 1 },
  },
  {
    method: "get",
    path: "/api/v1/shop/orders/{id}",
    tag: "Shop: orders",
    access: "shop",
    summary: "One order: the customer, the address, the items with their photos, the totals, the payment, the delivery day and time, its driver, the timeline and what can be done now",
    description:
      "`delivery.visit`: an order coming with the customer's visit (`delivery.type: visit`): `{ id, ref, status, startAt }`, the visit's booking (`id`: GET /orders/{id} or /staff/jobs/{id}), its reference, its status and arrival time (null until it's accepted); null for a delivery on its own. " +
      "`branch.pin` (25 November 2026): the branch's map pin `{ lat, lng }` (null: none), with `address.lat/lng` and the driver's position for a map. `live.etaMin`: Google Maps' driving time with traffic when it's set up, else the distance's estimate. " +
      "`orderFee`: Cleany's order fee taken from the company's main wallet when it accepted the order (a partner's shop: the shop's commission of the products; given back if the order is cancelled or rejected); null for Cleany's shop or before it's accepted. `can.accept` (a new order), `can.reject` (until it's packed), `can.assign` (accepted, before it's on its way; not for an order coming with a visit). `times`: when it was placed, accepted, packed, " +
      "picked up, sent out, delivered or cancelled; the driver's steps are in the Team app (GET /staff/deliveries/{id}). `deliveryPhotos`: the photos taken when it was delivered (GET each `url` " +
      "with the same token). `delivery.window`: the delivery time's hours. `cancel`: `{ at, by (customer · admin · company · system), reason }`. `events[].by.type`: customer · admin (Cleany's team) · company_user (a login of " +
      "this company; `name`) · staff (a team member; `name`) · system. Mart step 4: `stage` and `stages` (the timeline by who does each step: the shop accepts, marks it ready and gives it to a driver; the driver picks it up, is on the way, arrives, delivers), " +
      "`failed` (the last failed delivery: back at the shop, ready, with no driver), `proof` (where the delivery photo was taken: `{ lat, lng, distanceM }` from the address's pin), `live` (where its driver is now while it's under way: `{ position { lat, lng, heading, speedKmh, at }, km, etaMin, eta }`; null otherwise; live: GET /shop/live), " +
      "`can.ready` (accepted: POST …/ready), `can.reject` (until its driver picks it up), `can.assign` (accepted, until its driver picks it up), `can.collect` (delivered, still owed). " +
      "After delivery 8: `complaints` (the customer's complaints about it from Help & Support, newest first, read-only: Cleany's team answers them: `{ id, ref, type { key, name { en, ar } }, status: open · in_review · resolved, resolution { key, name } | null, description, photos [{ id, url, width, height }] (GET each `url` with the same token), messages [{ kind: message · status, from: customer · cleany, body, status, photos, createdAt }] (never Cleany's internal notes), createdAt, resolvedAt }`); " +
      "`late` (running late: `{ minutes, toldAt }`, as in the list; null: not late); `photoException` (its driver's request to deliver it without the photo, this attempt's; null: none: `{ id, status: pending · approved · refused · withdrawn, reason, reasonText { en, ar }, note, askedAt, driver { id, name, nameAr }, decidedAt, decidedBy { type: shop · cleany, name }, decisionNote }`) and `can.decideNoPhoto` (waiting: POST …/no-photo). " +
      "Mart delivery 8: `card` (paid by card online; null: not by card): `{ provider, ref (the payment's reference), amount, paidAt, refunded (the order's money given back to the card so far), refunds: [{ id, amount, reason, status, ref, returnId, at }] }`; " +
      "a refund's `reason`: cancelled (the whole order: the customer cancelled it, the shop rejected it or Cleany cancelled it) · return (a return's refund) · late_payment (paid after it was cancelled) · duplicate (paid twice: the second payment back); `status`: pending · done · failed (tried again every minute).",
    example: { ...SHOP_ORDER_EXAMPLE, payment: { method: "online", status: "paid" }, live: LIVE_EXAMPLE, card: { provider: "test", ref: "test-5f0c2a1b", amount: 46, paidAt: "…", refunded: 0, refunds: [] } },
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/accept",
    tag: "Shop: orders",
    access: "shop",
    summary: "Accept a new order (placed → confirmed): the customer is told it's being prepared",
    example: { ...SHOP_ORDER_EXAMPLE, status: "confirmed", stage: "accepted", driver: null, events: SHOP_ORDER_EXAMPLE.events.slice(0, 2), can: { accept: false, reject: true, ready: true, assign: true, collect: false } },
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"], ["WRONG_STEP", "Cancelled (accepted already: 200, the order)"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/orders/{id}/complaints/{requestId}/photos/{photoId}",
    tag: "Shop: orders",
    access: "shop",
    summary: "A photo of a complaint about the order (after delivery 8): the customer's, with their request or a reply (WebP; `size=small`: its 400 px copy)",
    description: "The `url` of each photo in the order's `complaints` (and their `messages`). Only for the company whose shop runs the order (a login kept to some branches: its branches').",
    query: ["size"],
    file: true,
    fileTypes: ["image/webp"],
    errors: [["FILE_NOT_FOUND", "Not this order's complaint photo"], ["SHOP_ORDER_NOT_FOUND", "No such order"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/no-photo",
    tag: "Shop: orders",
    access: "shop",
    summary: "Turned off (P61): deliver it without the photo? Answers PHOTO_ALWAYS_REQUIRED",
    description:
      "**Turned off (P61, 26 November 2026): a delivery always needs its photo. This answers PHOTO_ALWAYS_REQUIRED (400); `can.askNoPhoto` is always false and delivered always needs a photo from this attempt.** The rest describes the earlier flow, kept for reference. While `can.decideNoPhoto` (its driver asked: POST /staff/deliveries/{id}/no-photo). `decision`: approve (the driver may mark it delivered without the photo, for this attempt only) · refuse (`note` needed: the driver reads why, then takes the photo, marks the delivery failed or asks again); `note` up to 500 characters. " +
      "The driver is told (`delivery_no_photo_approved` / `delivery_no_photo_refused`); the order's timeline has each step (kind `no_photo`: asked · approved · refused · withdrawn). Cleany's team can decide it too. The same decision sent twice: 200, as it is.",
    body: { decision: "refuse", note: "Use the shop's phone for the photo" },
    example: {
      ...SHOP_ORDER_EXAMPLE,
      status: "out_for_delivery",
      stage: "on_the_way",
      noPhoto: "refused",
      photoException: { id: "…", status: "refused", reason: "camera", reasonText: { en: "The phone's camera isn't working", ar: "كاميرا الهاتف لا تعمل" }, note: "The screen is cracked", askedAt: "…", driver: { id: "…", name: "Rashid", nameAr: "راشد" }, decidedAt: "…", decidedBy: { type: "shop", name: "Hamad Al Kuwari" }, decisionNote: "Use the shop's phone for the photo" },
    },
    errors: [["PHOTO_ALWAYS_REQUIRED", "Turned off: a delivery always needs its photo (P61)"], ["SHOP_ORDER_NOT_FOUND", "No such order"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/ready",
    tag: "Shop: orders",
    access: "shop",
    summary: "Ready for pickup (Mart step 4: accepted → packed, `stage: ready`): the customer isn't told (they are when it's accepted, on its way and delivered)",
    description: "Optional: a driver picking it up marks it ready if the shop didn't. A ready order can still be rejected until its driver picks it up. Sent again: 200, the order as it is.",
    example: { ...SHOP_ORDER_EXAMPLE, status: "packed", stage: "ready", driver: null, can: { accept: false, reject: true, ready: false, assign: true, collect: false } },
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"], ["WRONG_STEP", "Not accepted yet, or cancelled"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/reject",
    tag: "Shop: orders",
    access: "shop",
    summary: "Reject an order (new, accepted or ready, until its driver picks it up), with the reason: it's cancelled, the stock goes back, anything paid online is refunded to the card, and the customer is told why",
    description: "`reason` (1–500 characters) is shown to the customer with the cancellation: write it for them. Its driver, if it had one, is told it won't go out. Paid by card (Mart delivery 8): the whole amount goes back to the card at once (`payment.status` refunded; `card.refunds`).",
    body: { reason: "Sorry, this product just ran out of stock." },
    example: { ...SHOP_ORDER_EXAMPLE, status: "cancelled", tab: "past", payment: { method: "cash", status: "void" }, cancel: { at: "…", by: "company", reason: "Sorry, this product just ran out of stock." }, can: { accept: false, reject: false, assign: false } },
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"], ["TOO_LATE", "Its driver picked it up, or it's delivered"], ["ALREADY_CANCELLED", "Cancelled already"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/orders/{id}/candidates",
    tag: "Shop: orders",
    access: "shop",
    summary: "Who can deliver it: the company's active team members, with hints for the delivery's day and time",
    description:
      "Anyone listed can be chosen. Hints: `onShift` (works that day during the window), `jobs` (their jobs and site visits during the window), `deliveries` (the deliveries " +
      "they already have in the window), `appLogin` (can sign in to the Team app to see the delivery), `current` (delivering it now). `employeeId`: the Team app ID (E1001; null without a login), for the search. `driver` (Mart step 5): `{ isDriver, available (its switch in the Team app), servesBranch (delivers from the order's branch), vehicle, licence (valid · expiring · expired · null), photo }` (`photo`, after delivery 8: a driver's, `{ url, updatedAt }`, GET it with the same token; null: none, or not a driver). `assignable` (delivery 7): false for a driver whose licence has expired (choosing them answers LICENCE_EXPIRED; listed last). The shop's drivers available for that branch come first, then its other drivers, then the ones on shift, then the least busy. " +
      "`window.from` / `window.to`: when it goes out (a delivery now, Mart step 3: from now to the end of the arrival time it was given; `slot` null).",
    example: {
      window: { day: "2026-11-21", slot: "w14", label: { en: "Sat 21 Nov, 2 PM–6 PM", ar: "السبت 21 نوفمبر، 2 م–6 م" }, from: "2026-11-21T11:00:00.000Z", to: "2026-11-21T15:00:00.000Z" },
      members: [{ id: "…", employeeId: "E1005", name: "Rashid", nameAr: "راشد", jobTitle: "Driver", phone: "+974 5550 1201", onShift: true, jobs: 0, deliveries: 2, appLogin: true, current: false, assignable: true, driver: { isDriver: true, available: true, servesBranch: true, vehicle: "motorbike", licence: "valid", photo: { url: "/api/v1/team/…/driver/photo?v=…", updatedAt: "…" } } }],
    },
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"], ["VISIT_DELIVERY", "It comes with the customer's visit: the visit's team brings it"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/assign",
    tag: "Shop: orders",
    access: "shop",
    summary: "Give the delivery to a team member (after accepting it, until they pick it up; a delivery now too); choosing someone else takes it from the one before",
    description: "The team member gets `delivery_assigned` in the Team app (GET /staff/notices, and a push); the one it was taken from gets `delivery_removed`.",
    body: { staffId: "…" },
    example: SHOP_ORDER_EXAMPLE,
    errors: [
      ["SHOP_ORDER_NOT_FOUND", "No such order"],
      ["WRONG_STEP", "Not accepted yet, or its driver picked it up, or it's delivered or cancelled"],
      ["VISIT_DELIVERY", "It comes with the customer's visit"],
      ["STAFF_NOT_FOUND", "Not an active member of the company"],
      ["LICENCE_EXPIRED", "A driver whose licence has expired (details.expiredOn): update it in Team, or choose another"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/shop/orders/{id}/payment",
    tag: "Shop: orders",
    access: "shop",
    summary: "Record the money of an order delivered without it (`can.collect`: delivered, `payment.status: due`): collected",
    description: "`method`: cash (the default) or card_on_delivery, how the customer paid. The driver can do the same in the Team app (POST /staff/deliveries/{id}/payment).",
    body: { method: "cash" },
    example: { ...SHOP_ORDER_EXAMPLE, status: "delivered", payment: { method: "cash", status: "collected" } },
    errors: [["NOT_DUE", "Nothing owed: paid already, paid online, or not delivered yet (the delivered step takes it)"], ["SHOP_ORDER_NOT_FOUND", "No such order"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/orders/{id}/files/{fileId}",
    tag: "Shop: orders",
    access: "shop",
    summary: "A photo taken when the order was delivered (image/webp, private: load it with the token)",
    file: true,
    errors: [["SHOP_ORDER_NOT_FOUND", "No such order"], ["FILE_NOT_FOUND", "Not this order's"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/live",
    tag: "Shop: orders",
    access: "shop",
    summary: "A ticket for the live service (Socket.IO, Mart step 4): hear every change of the company's shops' orders, and where their drivers are",
    description:
      "Connect within 2 minutes: `io(url, { path, auth: { ticket } })` (socket.io-client 4). Events: `order { id, ref, status, at }` (a new order, a step, its driver: ask GET /shop/orders/{id} or the list again) and " +
      "`position { staffId, lat, lng, heading, speedKmh, at, orders: [{ id, km, etaMin, eta }] }` (a driver with deliveries under way). Each reconnection needs a new ticket. LIVE_OFF: the live service isn't set up; ask the list every few seconds. " +
      "A login kept to some branches (Mart step 5) hears those branches only (`rooms: [\"branch:…\"]`): their orders, and their drivers with those deliveries.",
    example: { url: "https://partner-api.cleany.qa", path: "/socket.io", ticket: "eyJ…", expiresIn: 120, rooms: ["company:…"], events: ["order", "position"] },
    errors: [["LIVE_OFF", "The live service isn't set up here"]],
  },
  // ---------------------------------------------------------------- Cleany Mart delivery 7: returns
  {
    method: "get",
    path: "/api/v1/shop/returns",
    tag: "Shop: orders",
    access: "shop",
    summary: "The company's shops' returns (Mart delivery 7), by tab: new (to accept or reject) · accepted (to collect and refund) · escalated (with Cleany) · done",
    description:
      "A customer asks within the shop's return days after delivery (its delivery settings: `returnDays`, 7 by default) to return some or all of an order's items for a problem " +
      "(damaged, wrong_item, missing, expired), with photos (none for a missing item). New and to collect: the oldest first; the others: the latest. `q`: RT-…, the order's CS-…, the " +
      "customer's name or phone. A login kept to some branches sees those branches' returns only. The company's notices: `shop_return_new`, `shop_return_escalated`, " +
      "`shop_return_decided` (Cleany's decision), `shop_return_cancelled`, `shop_return_failed` (`data`: shopReturnId, shopOrderId, ref, order).",
    query: ["tab", "q", "store", "branch", "page", "pageSize"],
    example: { returns: [{ id: "…", ref: "RT-2026-0001", status: "requested", tab: "new", order: { id: "…", ref: "CS-2026-0141", deliveredAt: "…" }, store: { id: "sidra-mart", nameEn: "Sidra Mart", nameAr: "سدرة مارت", logo: null }, customer: { id: "…", name: "Fatima Al Marri", phone: "+974 5571 3268" }, reason: "damaged", itemCount: 2, photoCount: 2, refund: { items: 22, deliveryFee: 0, total: 22, method: "cash" }, driver: null, failed: null, createdAt: "…" }], counts: { new: 1, accepted: 0, escalated: 0, done: 3 }, total: 1, page: 1, pageSize: 20, pages: 1 },
  },
  {
    method: "get",
    path: "/api/v1/shop/returns/{id}",
    tag: "Shop: orders",
    access: "shop",
    summary: "One return: its items (`restock`: back in stock when it's refunded), the customer's photos (`url`), the money back, the decisions, the driver, the timeline and `can`",
    description:
      "`shopDecision`: accepted, or rejected with the reason the customer read. `cleany`: the customer took the rejection to Cleany (`note`) and Cleany's decision (final; " +
      "accepted: collect it and give the money back). `failed`: the last pickup that failed. `refunded`: when, by whom (`byType` staff: the driver; company_user: the shop) and " +
      "`feeBack`, Cleany's order fee on the items given back to the wallet. `can`: accept and reject (new), assign and refund (accepted).",
    example: RETURN_EXAMPLE,
    errors: [["RETURN_NOT_FOUND", "Not one of the company's (or the login's branches')"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/returns/{id}/accept",
    tag: "Shop: orders",
    access: "shop",
    summary: "Accept a new return: the customer is told the shop collects the items and gives the money back",
    description: "`restock`: the products that go back in stock when it's refunded (the others don't; a wrong item does by default). Not sent: as they are.",
    body: { restock: [] },
    example: { ...RETURN_EXAMPLE, driver: null, history: RETURN_EXAMPLE.history.slice(0, 2), can: { accept: false, reject: false, assign: true, refund: true } },
    errors: [["RETURN_STEP", "Not new any more (decided, or cancelled by the customer)"], ["RETURN_NOT_FOUND", "No such return"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/returns/{id}/reject",
    tag: "Shop: orders",
    access: "shop",
    summary: "Reject a new return with the reason the customer reads (they can take it to Cleany within 3 days)",
    body: { reason: "The label in the photo shows it's the right item" },
    example: { ...RETURN_EXAMPLE, status: "rejected", shopDecision: { accepted: false, reason: "The label in the photo shows it's the right item", at: "…", by: "Hamad Al Kuwari" }, driver: null, can: { accept: false, reject: false, assign: false, refund: false } },
    errors: [["RETURN_STEP", "Not new any more"], ["RETURN_NOT_FOUND", "No such return"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/returns/{id}/candidates",
    tag: "Shop: orders",
    access: "shop",
    summary: "Who can collect it: the company's active team, its drivers available for the order's branch first (`pickups`: the returns each is collecting now)",
    description: "`assignable` (delivery 7): false for a driver whose licence has expired (LICENCE_EXPIRED; listed last). `driver.photo` (after delivery 8): a driver's photo, `{ url, updatedAt }` (GET it with the same token; null: none, or not a driver).",
    example: { members: [{ id: "…", employeeId: "E2001", name: "Joy Mendoza", nameAr: "جوي مندوزا", phone: "+974 5512 1002", appLogin: true, current: false, assignable: true, pickups: 0, driver: { isDriver: true, available: true, servesBranch: true, vehicle: "car", licence: "valid", photo: { url: "/api/v1/team/…/driver/photo?v=…", updatedAt: "…" } } }] },
    errors: [["RETURN_NOT_FOUND", "No such return"]],
  },
  {
    method: "post",
    path: "/api/v1/shop/returns/{id}/assign",
    tag: "Shop: orders",
    access: "shop",
    summary: "Give an accepted return to a team member to collect (in the Team app: GET /staff/returns); one it was taken from is told too",
    description: "`restock` as when accepting. A pickup that failed comes back here without a driver: give it again, or mark it refunded.",
    body: { staffId: "…", restock: ["…"] },
    example: RETURN_EXAMPLE,
    errors: [
      ["RETURN_STEP", "Not accepted (new: accept it first; or done)"],
      ["STAFF_NOT_FOUND", "Not an active member of the company"],
      ["LICENCE_EXPIRED", "A driver whose licence has expired (details.expiredOn)"],
      ["RETURN_NOT_FOUND", "No such return"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/shop/returns/{id}/refunded",
    tag: "Shop: orders",
    access: "shop",
    summary: "Mark an accepted return refunded (the shop gave the money back itself; paid by card: it goes back to the card): the chosen items go back in stock, Cleany's fee on them back to the wallet, the customer told",
    description: "`restock` as when accepting. Sent again: answers the return as it is. Mart delivery 8: an order paid by card online (`refund.method` card): the refund goes back to the card at once, not in cash (the order's `card.refunds`).",
    body: { restock: [] },
    example: { ...RETURN_EXAMPLE, status: "refunded", refunded: { at: "…", byType: "company_user", by: "Hamad Al Kuwari", feeBack: 2.2 }, can: { accept: false, reject: false, assign: false, refund: false } },
    errors: [["RETURN_STEP", "Not accepted (new: accept it first)"], ["RETURN_NOT_FOUND", "No such return"]],
  },
  {
    method: "get",
    path: "/api/v1/shop/returns/{id}/files/{fileId}",
    tag: "Shop: orders",
    access: "shop",
    summary: "One of the customer's photos of the problem (image/webp, private: load it with the token)",
    file: true,
    errors: [["RETURN_NOT_FOUND", "No such return"], ["FILE_NOT_FOUND", "Not this return's"]],
  },
  // ---------------------------------------------------------------- the Team app: a delivery (Cleany's own team)
  {
    method: "get",
    path: "/api/v1/staff/deliveries/{id}",
    tag: "Team app: employees",
    access: "staff",
    summary: "One delivery (the shop order's id): whom and where, what to bring, the money to collect, and the steps open to the member",
    description:
      "For the team member Cleany's company gave it to (`role: driver`; it's in their My jobs), or for the team of the visit it comes with (`role: visit_team`; it's on that visit's job). " +
      "`delivery.visit` (with a visit): `{ id, ref, status, startAt }`, as on GET /shop/orders/{id}. `customer.phone`: the number to call. `payment`: collect the total when `status` is `due` (cash or card on delivery); nothing when it's `paid` online. `delivery.window`: the delivery " +
      "time's hours. `can`: `pickUp` (accepted or ready, not picked up yet), `onTheWay` (not with a visit), `arrive` (on the way: at the door, optional), `photo` (picked up: the delivery photo), `deliver` (needs the photo first: `needsPhoto`; not for the visit's team), `fail` (picked up or on the way: it couldn't be delivered), `collect`. " +
      "Mart step 4: `stage`, `stages` (the timeline), `failed` (the last failed delivery), `failReasons` (the choices for POST …/failed). " +
      "After delivery 8, a delivery without its photo: `can.askNoPhoto` (picked up, no photo yet, nothing waiting or approved: POST …/no-photo), `noPhotoReasons` (its choices), `photoException` (this attempt's request, null: none: `{ id, status: pending · approved · refused · withdrawn, reason, reasonText { en, ar }, note, askedAt, driver, decidedAt, decidedBy { type: shop · cleany, name }, decisionNote }`); approved, `can.needsPhoto` is false. `role: was_driver`: it failed with this member (back at the shop): they can read it for 15 minutes, no step is open. Anyone else gets SHOP_ORDER_NOT_FOUND. " +
      "While a delivery is under way (picked up until delivered) the app sends where it is: POST /staff/position about every 5 seconds.",
    example: DELIVERY_EXAMPLE,
    errors: [["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/picked-up",
    tag: "Team app: employees",
    access: "staff",
    summary: "Picked up from the shop: ready, if the shop didn't mark it (Mart step 4: the customer isn't told; start sending POST /staff/position)",
    example: { ...DELIVERY_EXAMPLE, status: "packed", stage: "picked_up", can: { pickUp: false, onTheWay: true, arrive: false, photo: true, deliver: true, fail: true, needsPhoto: true, collect: false } },
    errors: [["WRONG_STEP", "Not accepted yet, or cancelled (picked up already: 200, the delivery)"], ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/on-the-way",
    tag: "Team app: employees",
    access: "staff",
    summary: "On the way: the customer is told and follows it, with the member's name and phone (not for an order coming with a visit)",
    example: DELIVERY_EXAMPLE,
    errors: [["WRONG_STEP", "With a visit, not accepted yet, or cancelled (on its way already: 200)"], ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/arrived",
    tag: "Team app: employees",
    access: "staff",
    summary: "At the customer's door (Mart step 4, optional): `stage: arrived`, the customer's app shows it",
    example: { ...DELIVERY_EXAMPLE, stage: "arrived", can: { ...DELIVERY_EXAMPLE.can, arrive: false } },
    errors: [["WRONG_STEP", "Not on its way, or with a visit (arrived already: 200)"], ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/photo",
    tag: "Team app: employees",
    access: "staff",
    summary: "The delivery photo (Mart step 4: needed before delivered): multipart/form-data with 1–4 `photos`, and `lat`, `lng` where the phone is",
    description:
      "Open the camera only (the server can't tell a camera photo from a gallery one). `lat` / `lng` (optional): where the phone is; without them the member's last position (from the last 2 minutes) is used. " +
      "The shop sees how far that is from the address's pin (`proof.distanceM` on GET /shop/orders/{id}). Up to 4 photos in all (with the ones sent with delivered). " +
      "A photo counts for its own delivery attempt: after a failed delivery the next attempt needs a new one (the earlier photos stay on the order).",
    multipart: { photos: "1–4 pictures (JPG, PNG or WebP, 10 MB each; iPhone photos as JPEG)", lat: "where the phone is (optional)", lng: "where the phone is (optional)" },
    example: { ...DELIVERY_EXAMPLE, deliveryPhotos: [{ id: "…", kind: "image", name: "door.webp", mimeType: "image/webp", sizeBytes: 96210, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/staff/deliveries/…/files/…" }], can: { ...DELIVERY_EXAMPLE.can, needsPhoto: false } },
    errors: [
      ["PHOTO_REQUIRED", "No photo sent"],
      ["WRONG_STEP", "Not picked up yet, delivered, cancelled, or with a visit"],
      ["TOO_MANY_PHOTOS", "More than 4 in all"],
      ["FILE_TOO_LARGE", "A photo over 10 MB"],
      ["FILE_NOT_ALLOWED", "Not a JPG, PNG or WebP picture"],
      ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/no-photo",
    tag: "Team app: employees",
    access: "staff",
    summary: "Turned off (P61): ask to deliver without the photo. Answers PHOTO_ALWAYS_REQUIRED",
    description:
      "**Turned off (P61, 26 November 2026): a delivery always needs its photo. This answers PHOTO_ALWAYS_REQUIRED (400); `can.askNoPhoto` is always false and delivered always needs a photo from this attempt.** The rest describes the earlier flow, kept for reference. The driver, once it's picked up and no photo is up (`can.askNoPhoto`). `reason`: camera (the phone's camera isn't working) · upload (the photo won't upload) · customer (the customer doesn't want a photo) · other (`note` needed); `note` up to 500 characters, for the shop. " +
      "The shop's company is told (`shop_no_photo`: its bell and the Team app) and approves or refuses (POST /shop/orders/{id}/no-photo), or Cleany's team does; the member is told (`delivery_no_photo_approved`, or `delivery_no_photo_refused` with why). " +
      "Approved: delivered needs no photo, for this attempt only (a failed delivery ends it). Refused: take the photo, mark the delivery failed, or ask again. A photo sent meanwhile withdraws the request. Sent again while it waits, or once approved: 200, as it is.",
    body: { reason: "camera", note: "The screen is cracked" },
    example: {
      ...DELIVERY_EXAMPLE,
      photoException: { id: "…", status: "pending", reason: "camera", reasonText: { en: "The phone's camera isn't working", ar: "كاميرا الهاتف لا تعمل" }, note: "The screen is cracked", askedAt: "…", driver: { id: "…", name: "Maria Santos", nameAr: "ماريا سانتوس" }, decidedAt: null, decidedBy: null, decisionNote: null },
      can: { ...DELIVERY_EXAMPLE.can, askNoPhoto: false, needsPhoto: true },
    },
    errors: [
      ["PHOTO_ALWAYS_REQUIRED", "Turned off: a delivery always needs its photo (P61)"],
      ["WRONG_STEP", "Not picked up yet, delivered, cancelled, or with a visit (its team needs no photo)"],
      ["PHOTO_TAKEN", "The photo is up already: mark it delivered"],
      ["VALIDATION_ERROR", "No reason, or `other` without a note"],
      ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/failed",
    tag: "Team app: employees",
    access: "staff",
    summary: "The delivery failed (Mart step 4: picked up or on the way), with the reason: it goes back to the shop, ready for pickup, with no driver; the customer and the shop are told",
    description:
      "`reason`: no_answer · wrong_address · refused · no_access · other (`note` needed; up to 500 characters, for the shop). The order leaves the member's list (`role: was_driver` for 15 minutes); the shop gives it to a driver again or rejects it. Sent twice: 200, as it is.",
    body: { reason: "no_answer", note: "Rang twice, no answer" },
    example: { ...DELIVERY_EXAMPLE, status: "packed", stage: "failed", role: "was_driver", failed: FAILED_EXAMPLE, can: { pickUp: false, onTheWay: false, arrive: false, photo: false, deliver: false, fail: false, needsPhoto: true, collect: false } },
    errors: [["WRONG_STEP", "Not picked up yet, or with a visit"], ["VALIDATION_ERROR", "No reason, or `other` without a note"], ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/delivered",
    tag: "Team app: employees",
    access: "staff",
    summary: "Delivered (straight from accepted too), with the payment: the customer is told; a driver's delivery needs its photo first (here or POST …/photo)",
    description:
      "No body; JSON `{ collected?, method? }`; or multipart/form-data with the same fields and `photos` (0–4 pictures, JPG, PNG or WebP, 10 MB each). Paid on delivery: `collected` " +
      "(true by default) marks the money taken; `false` leaves it owed (`payment.status: due`) and tells Cleany's company (`shop_unpaid`). `method` (`cash` · `card_on_delivery`) when " +
      "the customer paid another way than they chose. Paid online: nothing to collect. Mart step 4: a driver's delivery is refused without its photo (PHOTO_REQUIRED): send `photos` here, or POST …/photo first; the visit's team needs none. `lat`, `lng`: where the phone is (with the photos).",
    body: { collected: true, method: "card_on_delivery" },
    multipart: { collected: "true (default) or false", method: "cash or card_on_delivery (optional)", photos: "0–4 pictures of the delivery (needed unless sent with POST …/photo)", lat: "where the phone is (optional)", lng: "where the phone is (optional)" },
    optionalBody: true,
    example: { ...DELIVERY_EXAMPLE, status: "delivered", payment: { method: "card_on_delivery", status: "collected" }, times: { ...DELIVERY_EXAMPLE.times, delivered: "…" }, deliveryPhotos: [{ id: "…", kind: "image", name: "door.webp", mimeType: "image/webp", sizeBytes: 96210, width: 1600, height: 1200, createdAt: "…", url: "/api/v1/staff/deliveries/…/files/…" }], can: { pickUp: false, onTheWay: false, deliver: false } },
    errors: [
      ["WRONG_STEP", "Not accepted yet, or cancelled (delivered already: 200)"],
      ["PHOTO_REQUIRED", "A driver's delivery without its photo"],
      ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"],
      ["TOO_MANY_PHOTOS", "More than 4"],
      ["FILE_TOO_LARGE", "A photo over 10 MB"],
      ["FILE_NOT_ALLOWED", "Not a JPG, PNG or WebP picture (send iPhone photos as JPEG)"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/staff/deliveries/{id}/payment",
    tag: "Team app: employees",
    access: "staff",
    summary: "Record the money later, for a delivery made without it (`can.collect`): collected",
    description: "After `/delivered { collected: false }` the order stays delivered with `payment.status: due` (the app shows what's owed); when the customer pays, send this. JSON `{ method? }` (cash, the default; card_on_delivery) or no body. Cleany's office can do it too (POST /shop/orders/{id}/payment).",
    body: { method: "cash" },
    optionalBody: true,
    example: { ...DELIVERY_EXAMPLE, status: "delivered", stage: "delivered", payment: { method: "cash", status: "collected" }, can: { pickUp: false, onTheWay: false, arrive: false, photo: false, deliver: false, fail: false, needsPhoto: false, collect: false } },
    errors: [["NOT_DUE", "Nothing owed now"], ["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/position",
    tag: "Team app: employees",
    access: "staff",
    summary: "Where the driver is (Mart step 4): about every `every` seconds (5) while a delivery is under way, picked up until delivered; also from the background",
    description:
      "`lat`, `lng` (required), `heading` (degrees from north), `speedKmh`, `accuracyM`, `at` (when the phone took it, ISO 8601, up to an hour old: send the ones taken while offline with their time). " +
      "Kept 30 days, only while a delivery is under way: the customer of each delivery sees it (with the km and minutes left), so does the shop and Cleany's team, live (Socket.IO) and on their order pages. " +
      "`tracking: false`: nothing is under way: stop sending until the next pickup. One every 2 seconds at most is kept (`kept: false` for a faster one).",
    body: { lat: 25.29, lng: 51.513, heading: 90, speedKmh: 28, accuracyM: 8, at: "2026-11-23T09:01:00.000Z" },
    example: { tracking: true, every: 5, orders: [{ id: "…", ref: "CS-2026-0141", km: 2.06, etaMin: 7 }], kept: true },
    errors: [["VALIDATION_ERROR", "A position out of range, or `at` not in the last hour"]],
  },
  {
    method: "get",
    path: "/api/v1/staff/live",
    tag: "Team app: employees",
    access: "staff",
    summary: "A ticket for the live service (Socket.IO, Mart step 4): hear when the member's deliveries change (given to them, taken off, cancelled, a step done)",
    description:
      "Connect within 2 minutes: `io(url, { path, auth: { ticket } })` (socket.io-client 4). Events: `order { id, ref, status, at }` (ask GET /staff/deliveries/{id} or My jobs again). " +
      "Each reconnection needs a new ticket (pass `auth` as a function that gets one). LIVE_OFF: the live service isn't set up; check My jobs every so often.",
    example: { url: "https://partner-api.cleany.qa", path: "/socket.io", ticket: "eyJ…", expiresIn: 120, rooms: ["staff:…"], events: ["order", "position"] },
    errors: [["LIVE_OFF", "The live service isn't set up here"]],
  },
  { method: "get", path: "/api/v1/staff/deliveries/{id}/files/{fileId}", tag: "Team app: employees", access: "staff", summary: "A photo taken when it was delivered (image/webp, with the member's token)", file: true, errors: [["SHOP_ORDER_NOT_FOUND", "Not the member's delivery"], ["FILE_NOT_FOUND", "Not this delivery's"]] },
  // ---------------------------------------------------------------- the Team app: return pickups (Mart delivery 7)
  {
    method: "get",
    path: "/api/v1/staff/returns",
    tag: "Team app: employees",
    access: "staff",
    summary: "The member's return pickups: active (to collect: the oldest given first) or past (refunded by them, the last 30 days)",
    description: "The shop gave them the return: they go to the customer, collect the items (none for a missing item) and give the money back in cash; `refund.method` card (Mart delivery 8: the order was paid by card online): no cash, the money goes back to the card when they mark it done. Their notices: `return_assigned`, `return_removed`, `return_cancelled` (`data.shopReturnId`).",
    query: ["tab"],
    example: { returns: [{ id: "…", ref: "RT-2026-0001", status: "accepted", order: { id: "…", ref: "CS-2026-0141" }, store: { id: "sidra-mart", nameEn: "Sidra Mart", nameAr: "سدرة مارت", logo: null }, branch: { id: "…", nameEn: "Al Sadd", nameAr: "السد" }, customer: { name: "Fatima Al Marri", phone: "+974 5571 3268" }, address: { street: "Al Jazira Street", area: { key: "al_sadd", nameEn: "Al Sadd", nameAr: "السد" } }, reason: "damaged", itemCount: 2, refund: { total: 22, method: "cash" }, assignedAt: "…", refundedAt: null }], counts: { active: 1, past: 0 } },
  },
  {
    method: "get",
    path: "/api/v1/staff/returns/{id}",
    tag: "Team app: employees",
    access: "staff",
    summary: "One pickup: whom and where, what to collect (`collectItems` false: a missing item, just the money), the money to give back, the customer's photos, `can` and `failReasons`",
    example: { id: "…", ref: "RT-2026-0001", status: "accepted", refund: { total: 22, method: "cash" }, items: [{ productId: "…", nameEn: "Dishwashing Liquid, Lemon", nameAr: "سائل غسيل الأطباق، ليمون", sizeEn: "1.5 L", sizeAr: "1.5 لتر", qty: 2, photo: null }], collectItems: true, photos: [{ id: "…", url: "/api/v1/staff/returns/…/files/…" }], can: { done: true, fail: true }, failReasons: [{ key: "no_answer", name: { en: "No answer", ar: "لا يوجد رد" }, noteRequired: false }] },
    errors: [["RETURN_NOT_FOUND", "Not the member's pickup"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/returns/{id}/done",
    tag: "Team app: employees",
    access: "staff",
    summary: "Collected and the money given back: refunded (the customer is told; the shop's chosen items go back in stock; `refund.method` card: the money goes back to the card now). Sent again: as it is",
    example: { id: "…", ref: "RT-2026-0001", status: "refunded", refundedAt: "…", can: { done: false, fail: false } },
    errors: [["RETURN_STEP", "Not to collect any more"], ["RETURN_NOT_FOUND", "Not the member's pickup"]],
  },
  {
    method: "post",
    path: "/api/v1/staff/returns/{id}/failed",
    tag: "Team app: employees",
    access: "staff",
    summary: "The pickup failed, with why: it goes back to the shop (to give again or refund itself) and leaves the member's list; the customer and the shop are told",
    body: { reason: "no_answer", note: "Rang twice" },
    example: { id: "…", ref: "RT-2026-0001", status: "accepted" },
    errors: [["RETURN_STEP", "Not to collect any more"], ["RETURN_NOT_FOUND", "Not the member's pickup"]],
  },
  { method: "get", path: "/api/v1/staff/returns/{id}/files/{fileId}", tag: "Team app: employees", access: "staff", summary: "One of the customer's photos of the problem (image/webp, private)", file: true, errors: [["RETURN_NOT_FOUND", "Not the member's pickup"], ["FILE_NOT_FOUND", "Not this return's"]] },
  // ---------------------------------------------------------------- health
  {
    method: "get",
    path: "/api/v1/app/version",
    tag: "App",
    access: "public",
    summary: "The Team app's version check (call at start)",
    description:
      "Uses `X-Platform` and `X-App-Version`. `updateRequired` (older than `minVersion`): a sheet that can't be closed; Update opens `storeUrl`. " +
      "`updateAvailable` (older than `latestVersion`): an optional sheet. `message`: the super admin's note in the app's language, or null. " +
      "Set in the dashboard (Super Admin → App versions → Team app); a change reaches the apps within 30 seconds. `maintenance.on` is always false: " +
      "companies keep working during the customer app's maintenance.",
    example: {
      platform: "android",
      version: "1.0.1",
      minVersion: "1.0.0",
      latestVersion: "1.0.1",
      updateRequired: false,
      updateAvailable: false,
      storeUrl: "https://play.google.com/store/apps/details?id=com.sayndtech.cleanypartner",
      message: null,
      maintenance: { on: false, message: null, until: null },
    },
  },
  { method: "get", path: "/api/v1/health", tag: "Health", access: "public", summary: "Uptime check", example: { status: "ok", database: "ok", databaseMs: 2 } },
];

const ERROR = { $ref: "#/components/schemas/Error" };
const errorList = (list: [string, string][]) => list.map(([code, why]) => `- \`${code}\` — ${why}`).join("\n");
/** Mart step 5: the roles that may make a company call (null: every login), from the areas the route wrapper checks */
function rolesFor(r: RouteDoc) {
  if (r.access !== "signedIn" && r.access !== "owner" && r.access !== "shop") return null;
  const areas = areasOf(r.method.toUpperCase(), r.path);
  if (!areas) return null;
  return COMPANY_ROLES.filter((role) => areas.some((a) => roleCan(role, a)));
}

const ACCESS_TEXT: Record<Access, string> = {
  public: "No sign-in.",
  applicant: "The applicant token (POST /apply/verify): `Authorization: Bearer …`. No login.",
  signedIn: "A login of the company (some calls only for some roles: **Roles** below says which).",
  owner: "**The company's owner only** (a manager gets OWNER_ONLY).",
  staff: "A **team member** signed in to the Team app (the `accessToken` from POST /staff/auth/login). Company logins' tokens don't work here, nor this one elsewhere.",
  shop: "A login of a **company that runs a shop** on Cleany (**Roles** below says which roles): Cleany's own company (Cleany's shop) or a partner shop's (C170, e.g. Lulu). Each sees only its own shops' orders (another's: SHOP_ORDER_NOT_FOUND); a company without a shop gets NO_SHOP.",
};

function operation(r: RouteDoc) {
  const roles = rolesFor(r);
  const limited = roles && roles.length < COMPANY_ROLES.length;
  const usual: [string, string][] = [
    ["VALIDATION_ERROR", "A field is missing or invalid; `field` names it, `message` says why"],
    ...(r.access === "owner" ? ([["OWNER_ONLY", "Not the owner"]] as [string, string][]) : []),
    ...(limited && r.access !== "owner" ? ([["NOT_ALLOWED", "The login's role doesn't do this (a GET answers 200 with it)"]] as [string, string][]) : []),
    ...(r.access === "shop" ? ([["NO_SHOP", "The company doesn't run a shop on Cleany"]] as [string, string][]) : []),
    ...(r.errors ?? []),
  ];
  return {
    tags: [r.tag],
    summary: r.summary,
    description: [
      ACCESS_TEXT[r.access],
      limited && r.access !== "owner"
        ? `**Roles:** ${roles.map((x) => ROLE_TEXT[x].en.toLowerCase()).join(", ")} (others: NOT_ALLOWED).`
        : r.access === "signedIn" || r.access === "shop"
          ? "**Roles:** every login."
          : null,
      r.description,
    ]
      .filter(Boolean)
      .join("\n\n"),
    ...(r.access === "public" ? {} : { security: [{ bearerAuth: [] }] }),
    parameters: [
      ...[...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
      ...(r.query ?? []).map((name) => ({ name, in: "query", required: false, schema: { type: "string" } })),
      { $ref: "#/components/parameters/AcceptLanguage" },
    ],
    ...(r.body || r.multipart
      ? {
          requestBody: {
            required: !r.optionalBody,
            content: {
              ...(r.body ? { "application/json": { schema: RULES[`${r.method} ${r.path}`] ? fromZod(RULES[`${r.method} ${r.path}`]) : fromExample(r.body), example: r.body } } : {}),
              ...(r.multipart
                ? {
                    "multipart/form-data": {
                      schema: {
                        type: "object",
                        properties: Object.fromEntries(
                          Object.entries(r.multipart).map(([k, why]) => [
                            k,
                            k === "photos"
                              ? { type: "array", items: { type: "string", format: "binary" }, description: why }
                              : /file|slip/.test(k)
                                ? { type: "string", format: "binary", description: why }
                                : { type: "string", description: why },
                          ]),
                        ),
                      },
                    },
                  }
                : {}),
            },
          },
        }
      : {}),
    responses: {
      [r.status ?? 200]: r.file
        ? {
            description: "The file (errors answer JSON)",
            content: Object.fromEntries((r.fileTypes ?? ["image/webp", "video/mp4", "video/quicktime", "video/webm"]).map((t) => [t, { schema: { type: "string", format: "binary" } }])),
          }
        : {
            description: "OK",
            content: {
              "application/json": {
                schema: { type: "object", properties: { success: { type: "boolean", example: true }, data: r.example === undefined ? {} : fromExample(r.example) } },
                ...(r.example ? { example: { success: true, data: r.example } } : {}),
              },
            },
          },
      400: { description: `Failed. Codes:\n\n${errorList(usual)}`, content: { "application/json": { schema: ERROR } } },
      ...(r.access === "public"
        ? {}
        : {
            401: {
              description: errorList([
                ["AUTH_REQUIRED", "No Bearer token"],
                ["TOKEN_EXPIRED", "Refresh it (POST /auth/refresh)"],
                ["TOKEN_INVALID", "Sign in again"],
                ["SESSION_ENDED", "Signed out: sign in again"],
                ["ACCOUNT_SUSPENDED", "The login is suspended"],
              ]),
              content: { "application/json": { schema: ERROR } },
            },
          }),
    },
  };
}

const paths: Record<string, Record<string, object>> = {};
for (const r of ROUTES) (paths[r.path] ??= {})[r.method] = operation(r);

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: `${APP_NAME.en} Companies API`,
    version: "1.0.0",
    description: [
      "The API of the dashboard's company pages (admin.cleany.qa/company), the website's partner page and the Team app: partner companies'",
      "applications to the partner program, their logins, the agreement signed online, the profile, services and prices, wallets and bank transfers, colleagues, and",
      "(as the sections are built) their orders and team. Every answer uses the same envelope:",
      "",
      '- Success: `{ "success": true, "data": … }` (HTTP 200, or 201 when something is made).',
      '- Error: `{ "success": false, "message": "…", "code": "ERROR_CODE" }`: HTTP 400 (GET: 200 with empty `data`), or',
      "  401 for sign-in problems, 404 for an unknown address (`ROUTE_NOT_FOUND`). Branch on `code`; `message` is ready to show, in the `Accept-Language` language (en, ar).",
      "  A refused field (`VALIDATION_ERROR`) also has `field`: its path, e.g. `materials[1].price`; `message` is the reason alone, with its limit (Up to 100. / At least 0. / More than 0.).",
      "- Money is always QAR (numbers with up to 2 decimals). Times are ISO 8601 in UTC: show them in Qatar time (UTC+3);",
      "  days (`YYYY-MM-DD`) are Qatar days. Each request body's limits (lengths, numbers, patterns) are in its schema.",
      "- **Steps sent twice** (a retry, a second tap): accept, on the way, arrived, start and finish (an order), accept (a Shop",
      "  order), picked up, on the way and delivered (a delivery) answer 200 with the order as it is once that step is done;",
      "  nothing is done or told twice. `WRONG_STEP` is only for a step that isn't open from where it stands.",
      "- **At the same time:** accepting, assigning and booking a site visit run one at a time per company, so two requests",
      "  at once can't both take one member for overlapping visits (the second answers `MEMBER_NOT_FREE` / `NO_TEAM_FREE`).",
      "  A Shop delivery's driver: the last choice stands (each answer is the order then: read it again to see who has it).",
      "",
      "**Applying:** companies apply without a login (the website's partner page, the Team app): `POST /apply/start` emails a code,",
      "`POST /apply/verify` answers the applicant token for the /apply endpoints. The company's first login comes with Cleany's approval",
      "(an emailed link to set the owner's password: `POST /auth/accept-invite`).",
      "",
      "**Signing in:** `POST /auth/login` → `accessToken` (15 minutes; send `Authorization: Bearer …`) and `refreshToken`",
      "(30 days from the last use; `POST /auth/refresh` replaces it). A company only ever reaches its own data.",
      "",
      "**The Team app** sends `X-Platform` (android / ios), `X-Device-Id` and `X-App-Version` with every request.",
      "**App versions:** call `GET /api/v1/app/version` at start. When the app is older than the minimum version for its platform,",
      "**every** endpoint answers `APP_UPDATE_REQUIRED` with `details: { storeUrl, minVersion, latestVersion }`: show the update sheet.",
      "",
      "**Unknown addresses** answer HTTP 404 with `ROUTE_NOT_FOUND` (any method).",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "This server" }],
  tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The `accessToken` from /auth/login or /auth/refresh; on /apply, the applicant `token` from /apply/verify; on /staff, a team member's from /staff/auth/login" },
    },
    parameters: {
      AcceptLanguage: { name: "Accept-Language", in: "header", required: false, schema: { type: "string", enum: ["en", "ar"], default: "en" } },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["success", "message", "code"],
        properties: { success: { type: "boolean", example: false }, message: { type: "string" }, code: { type: "string" } },
      },
    },
  },
  paths,
};
