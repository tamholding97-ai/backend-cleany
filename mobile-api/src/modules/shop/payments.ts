import { z } from "zod";
import { newPayment, paymentResult, runRefunds, savePaymentPage } from "@cleany/server/payments";
import { db, queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { escapeHtml } from "@/lib/mailer";
import { payments } from "@/lib/payments";
import { ok } from "@/lib/response";
import { hasValidSignature } from "@/lib/signed-url";
import { publicRoute, route } from "@/middleware/route";

// Cleany Mart's card payments (delivery 8, part 1): paying an order again (a new payment page), the gateway's notices,
// and the stand-in's page (PAYMENTS=test: test servers only) with Pay, Fail and Let it expire. The payments' steps:
// @cleany/server/payments.

const UUID = /^[0-9a-f-]{36}$/i;
const payBody = z.object({ returnUrl: z.string().trim().max(500).optional() });

// POST /api/v1/shop/orders/:id/pay { returnUrl? } (signed in) -> { url, payBy, amount }: a new payment page for an order
//   waiting for its card payment (the earlier pages stop counting) · ONLINE_PAYMENT_OFF · SHOP_ORDER_NOT_FOUND ·
//   NOT_PENDING (paid already, or not by card) · PAY_EXPIRED (its 15 minutes have passed: it was cancelled)
export const payRoute = route<{ id: string }>(async ({ req, params, member }) => {
  const gateway = payments(req);
  if (!gateway) throw new AppError("ONLINE_PAYMENT_OFF", "Online payment isn't available yet");
  const text = await req.text();
  let json: unknown = {};
  try {
    json = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new AppError("INVALID_REQUEST", "Request body must be valid JSON");
  }
  const b = payBody.parse(json);
  if (!UUID.test(params.id)) throw new AppError("SHOP_ORDER_NOT_FOUND", "This order doesn't exist");
  const p = await withTransaction((tx) => newPayment(tx, params.id, gateway.name, member.id));
  const page = await gateway.createPage({ paymentId: p.id, orderRef: p.ref, amount: p.amount, returnUrl: b.returnUrl ?? null });
  await savePaymentPage(db, p.id, page);
  return ok({ url: page.url, payBy: p.payBy?.toISOString() ?? null, amount: p.amount });
});

// POST /api/v1/shop/payments/notify/:provider (the gateway's server) -> { received: true }: a payment's result, checked
//   by the gateway's connector · PAYMENT_PROVIDER_UNKNOWN (not the gateway in use) · NOTICE_INVALID
export const notifyRoute = publicRoute<{ provider: string }>(
  async ({ req, params }) => {
    const gateway = payments(req);
    if (!gateway || gateway.name !== params.provider || !gateway.readNotice) throw new AppError("PAYMENT_PROVIDER_UNKNOWN", "Not the payment gateway in use");
    const notice = await gateway.readNotice({ headers: req.headers, body: await req.text() });
    if (!notice) throw new AppError("NOTICE_INVALID", "This notice can't be read");
    const res = await withTransaction((tx) =>
      paymentResult(tx, { provider: gateway.name, sessionId: notice.sessionId, status: notice.status, ref: notice.ref, failure: notice.failure ?? null }),
    );
    await runRefunds(db, gateway, [res.refundId]);
    return ok({ received: true });
  },
  { skipVersionCheck: true, skipMaintenance: true },
);

// ---------------------------------------------------------------- the stand-in's page (test servers only)

const html = (body: string, status = 200) =>
  new Response(
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Test payment · Cleany</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f6f3ee; color: #1c2233; margin: 0; padding: 24px; min-height: 100vh; display: grid; place-items: center; box-sizing: border-box; }
  main { background: #fff; border-radius: 16px; padding: 24px; width: 100%; max-width: 380px; box-shadow: 0 2px 12px rgba(0,0,0,.06); }
  .test { background: #fde8e8; color: #9b1c1c; border-radius: 8px; padding: 8px 12px; font-size: 13px; font-weight: 600; }
  .ar { direction: rtl; font-size: 14px; color: #6b7280; }
  .amount { font-size: 30px; font-weight: 700; margin: 16px 0 2px; }
  .muted { color: #6b7280; font-size: 14px; }
  button, a.button { display: block; width: 100%; box-sizing: border-box; margin-top: 10px; padding: 12px; border-radius: 10px; border: 0; font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; }
  .pay { background: #7a5c2e; color: #fff; } .fail { background: #eee; color: #1c2233; } .expire { background: none; color: #6b7280; font-size: 13px; font-weight: 500; }
</style></head><body><main>
<p class="test">TEST PAYMENT: no money is taken<br><span class="ar">دفع تجريبي: لا يُخصم أي مبلغ</span></p>
${body}
</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

async function testPayment(req: Request, id: string) {
  const gateway = payments(req);
  if (!gateway || gateway.name !== "test" || !UUID.test(id) || !hasValidSignature(req as never)) return null;
  const p = await queryOne<{ id: string; status: string; amount: string; ref: string; payment_status: string; pay_by: Date | null; order_status: string }>(
    `SELECT p.id, p.status, p.amount, o.ref, o.payment_status, o.pay_by, o.status AS order_status FROM shop_payments p JOIN shop_orders o ON o.id = p.order_id
      WHERE p.id = $1 AND p.provider = 'test'`,
    [id],
  );
  return p ? { gateway, p } : null;
}

const back = (req: Request) => {
  const url = new URL(req.url).searchParams.get("back");
  return url && /^(https?|cleany):\/\/\S+$/i.test(url) ? `<a class="button fail" href="${escapeHtml(url)}">Back to the app · العودة إلى التطبيق</a>` : `<p class="muted">You can go back to the app now. · يمكنك العودة إلى التطبيق الآن.</p>`;
};

// GET /api/v1/shop/payments/test/:id?back&exp&sig (the stand-in's page, from the order's `payment.url`)
export const testPageRoute = publicRoute<{ id: string }>(
  async ({ req, params }) => {
    const t = await testPayment(req, params.id);
    if (!t) return html(`<p>This payment link isn't valid any more. · رابط الدفع هذا لم يعد صالحًا.</p>`, 404);
    const { p } = t;
    const done = p.status !== "pending" || p.payment_status !== "pending" || p.order_status === "cancelled";
    return html(`<p class="muted">Order ${escapeHtml(p.ref)} · Cleany Mart</p>
<p class="amount">QAR ${Number(p.amount).toFixed(2)}</p>
${
  done
    ? `<p>This payment is ${escapeHtml(p.status)}; the order's payment: ${escapeHtml(p.payment_status)}.</p>${back(req)}`
    : `<form method="post"><button class="pay" name="outcome" value="paid">Pay · ادفع</button><button class="fail" name="outcome" value="failed">Fail · فشل الدفع</button>
<button class="expire" name="outcome" value="expire">Let the 15 minutes pass (test) · تجاوز الـ 15 دقيقة (تجربة)</button></form>`
}`);
  },
  { skipVersionCheck: true },
);

// POST /api/v1/shop/payments/test/:id?back&exp&sig outcome=paid|failed|expire (the stand-in page's buttons): the
//   payment's result as the gateway would send it; `expire` lets the order's 15 minutes pass (the job then cancels it)
export const testActRoute = publicRoute<{ id: string }>(
  async ({ req, params }) => {
    const t = await testPayment(req, params.id);
    if (!t) return html(`<p>This payment link isn't valid any more. · رابط الدفع هذا لم يعد صالحًا.</p>`, 404);
    const outcome = String((await req.formData()).get("outcome") ?? "");
    if (outcome === "expire") {
      await db.query(`UPDATE shop_orders SET pay_by = now() - interval '1 second' WHERE id = (SELECT order_id FROM shop_payments WHERE id = $1) AND payment_status = 'pending'`, [params.id]);
      return html(`<p><strong>Time's up (test).</strong> The order is cancelled at the next run of the job. · انتهى الوقت (تجربة).</p>${back(req)}`);
    }
    if (outcome !== "paid" && outcome !== "failed") return html(`<p>Choose Pay or Fail.</p>`, 400);
    const res = await withTransaction((tx) =>
      paymentResult(tx, { id: params.id, provider: "test", status: outcome, ref: outcome === "paid" ? `test-${params.id.slice(0, 8)}` : null, failure: outcome === "failed" ? "Declined (test)" : null }),
    );
    await runRefunds(db, t.gateway, [res.refundId]);
    const said =
      res.status === "paid"
        ? res.refundId
          ? "<strong>Paid, too late:</strong> the order was cancelled, so the money goes straight back. · دُفع بعد الإلغاء، فيُرد المبلغ."
          : "<strong>Paid.</strong> The order goes to the shop now. · تم الدفع، ويصل الطلب إلى المتجر الآن."
        : res.status === "failed"
          ? "<strong>The payment failed.</strong> Try again from the order in the app. · فشل الدفع. أعد المحاولة من الطلب في التطبيق."
          : "<strong>This order was paid already,</strong> so this payment goes straight back. · الطلب مدفوع من قبل، فيُرد هذا المبلغ.";
    return html(`<p>${said}</p>${back(req)}`);
  },
  { skipVersionCheck: true },
);
