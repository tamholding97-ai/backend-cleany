-- Cleany Mart, delivery 8 part 1 (23 November 2026; docs/mart/README.md "Card payments"). A shop order can be paid by
-- card at checkout ("online"): it waits for the payment (payment_status 'pending', its stock and delivery time held)
-- until pay_by (15 minutes after it's placed) and the shop sees it once it's paid; unpaid by then it's cancelled
-- (payment 'void') and its stock goes back. Each payment page (shop_payments) and each refund to the card
-- (shop_refunds: a cancelled order, a return) is kept with the gateway's reference.

ALTER TABLE shop_orders DROP CONSTRAINT shop_orders_payment_status_check;
ALTER TABLE shop_orders
  ADD CONSTRAINT shop_orders_payment_status_check CHECK (payment_status IN ('pending', 'paid', 'refunded', 'due', 'collected', 'void')),
  ADD COLUMN pay_by  TIMESTAMPTZ,
  ADD COLUMN paid_at TIMESTAMPTZ;
CREATE INDEX idx_shop_orders_unpaid ON shop_orders (pay_by) WHERE payment_status = 'pending';

CREATE TABLE shop_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  -- test (the stand-in page, on test servers only) or the gateway's name
  provider     TEXT NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 40),
  amount       NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  currency     TEXT NOT NULL DEFAULT 'QAR' CHECK (currency = 'QAR'),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  session_id   TEXT CHECK (char_length(session_id) <= 200),
  url          TEXT CHECK (char_length(url) <= 2000),
  provider_ref TEXT CHECK (char_length(provider_ref) <= 200),
  failure      TEXT CHECK (char_length(failure) <= 500),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at      TIMESTAMPTZ,
  failed_at    TIMESTAMPTZ
);
CREATE INDEX idx_shop_payments_order ON shop_payments (order_id, created_at DESC);
-- One payment taken per order
CREATE UNIQUE INDEX idx_shop_payments_paid ON shop_payments (order_id) WHERE status = 'paid';
CREATE UNIQUE INDEX idx_shop_payments_session ON shop_payments (provider, session_id) WHERE session_id IS NOT NULL;

CREATE TABLE shop_refunds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id   UUID NOT NULL REFERENCES shop_payments(id),
  order_id     UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  return_id    UUID REFERENCES shop_returns(id) ON DELETE SET NULL,
  amount       NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  -- cancelled (the customer, the shop or Cleany) · return · late_payment (paid after the order was cancelled) ·
  -- duplicate (a second payment of an order paid already: an older page of it paid too)
  reason       TEXT NOT NULL CHECK (reason IN ('cancelled', 'return', 'late_payment', 'duplicate')),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  provider_ref TEXT CHECK (char_length(provider_ref) <= 200),
  attempts     INT NOT NULL DEFAULT 0,
  last_error   TEXT CHECK (char_length(last_error) <= 500),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at      TIMESTAMPTZ
);
CREATE INDEX idx_shop_refunds_order ON shop_refunds (order_id, created_at);
CREATE INDEX idx_shop_refunds_waiting ON shop_refunds (created_at) WHERE status <> 'done';
CREATE UNIQUE INDEX idx_shop_refunds_return ON shop_refunds (return_id) WHERE return_id IS NOT NULL;

-- The live service (step 4): an order waiting for its card payment is heard by its customer only (the shop hears it
-- once it's paid)
CREATE OR REPLACE FUNCTION shop_orders_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.staff_id IS NOT DISTINCT FROM OLD.staff_id
     AND NEW.packed_at IS NOT DISTINCT FROM OLD.packed_at AND NEW.picked_up_at IS NOT DISTINCT FROM OLD.picked_up_at
     AND NEW.arrived_at IS NOT DISTINCT FROM OLD.arrived_at AND NEW.failed_at IS NOT DISTINCT FROM OLD.failed_at
     AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status AND NEW.delivery_day IS NOT DISTINCT FROM OLD.delivery_day
     AND NEW.delivery_slot IS NOT DISTINCT FROM OLD.delivery_slot AND NEW.delivery_type IS NOT DISTINCT FROM OLD.delivery_type THEN
    RETURN NULL;
  END IF;
  PERFORM pg_notify('cleany_live', json_build_object(
    't', 'order',
    'id', NEW.id,
    'ref', NEW.ref,
    'status', NEW.status,
    'member', NEW.member_id,
    -- Mart delivery 8: an order waiting for (or cancelled before) its card payment is the customer's only
    'company', CASE WHEN NEW.pay_method = 'online' AND NEW.payment_status IN ('pending', 'void') THEN NULL ELSE
                 (SELECT COALESCE(s.company_id, (SELECT c.id FROM companies c WHERE c.kind = 'cleany' AND c.deleted_at IS NULL LIMIT 1))
                    FROM shop_stores s WHERE s.key = NEW.store_key) END,
    'branch', CASE WHEN NEW.pay_method = 'online' AND NEW.payment_status IN ('pending', 'void') THEN NULL ELSE NEW.branch_id END,
    'staff', NEW.staff_id,
    'was', CASE WHEN TG_OP = 'UPDATE' AND OLD.staff_id IS DISTINCT FROM NEW.staff_id THEN OLD.staff_id END,
    'at', now())::text);
  RETURN NULL;
END $$;
