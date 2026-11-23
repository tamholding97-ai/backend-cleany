import { paymentsGateway, type PaymentGateway } from "@cleany/server/payments";
import { env } from "@/config/env";

/**
 * Cleany Mart's card payments (delivery 8): the gateway this API uses for refunds to the card (null: PAYMENTS=off, or
 * the stand-in on a production build that isn't a test server)
 */
export function payments(): PaymentGateway | null {
  const { PAYMENTS, PAYMENTS_TEST_SERVER } = env();
  if (PAYMENTS === "test" && process.env.NODE_ENV === "production" && PAYMENTS_TEST_SERVER !== "yes") return null;
  return paymentsGateway(PAYMENTS);
}
