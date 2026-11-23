import { paymentsGateway, type PaymentGateway } from "@cleany/server/payments";
import { env } from "@/config/env";
import { requestOrigin } from "./client-info";
import { signedPath } from "./signed-url";

/** How long a payment page's link works (the order waits 15 minutes for its payment) */
const PAGE_MINUTES = 30;

/**
 * Cleany Mart's card payments (delivery 8): the gateway this API uses (null: PAYMENTS=off, or the stand-in on a
 * production build that isn't a test server). The stand-in's page is this API's own, at a signed link.
 */
export function payments(req?: Request): PaymentGateway | null {
  const { PAYMENTS, PAYMENTS_TEST_SERVER, PUBLIC_API_URL } = env();
  if (PAYMENTS === "test" && process.env.NODE_ENV === "production" && PAYMENTS_TEST_SERVER !== "yes") return null;
  const base = (PUBLIC_API_URL ?? (req ? requestOrigin(req) : null) ?? `http://localhost:${process.env.PORT ?? 4130}`).replace(/\/$/, "");
  // The page sends the customer back to the app's link (`back`), when it's one
  const back = (url: string | null) => (url && /^(https?|cleany):\/\/\S+$/i.test(url) ? `?back=${encodeURIComponent(url)}` : "");
  return paymentsGateway(PAYMENTS, (paymentId, returnUrl) => `${base}${signedPath(`/api/v1/shop/payments/test/${paymentId}${back(returnUrl)}`, PAGE_MINUTES)}`);
}
