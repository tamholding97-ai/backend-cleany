-- Cleany Mart, delivery 7 part 1 (23 November 2026; docs/mart/README.md "Returns and refunds"). Within its shop's
-- return days after an order is delivered (7 by default, each shop sets its own: settings.return_days), the customer
-- asks to return some or all of its items for a problem (damaged, wrong item, missing, expired), with photos (none for
-- a missing item: attachments owner_type 'shop_return', purpose 'return_photo'). The shop accepts or rejects it with a
-- reason; a rejected one can be taken to Cleany within 3 days, and Cleany's team decides (final). An accepted return
-- is collected by one of the shop's drivers, who gives the money back (cash for now: refund_method), or the shop marks
-- it refunded itself. The refund: the items' price, and the delivery fee when the whole order comes back. Cleany's
-- order fee on the returned items goes back to the shop's wallet (a 'refund' of the order's fee); the items the shop
-- chooses go back in stock (reason 'return').

CREATE SEQUENCE shop_return_seq;

CREATE TABLE shop_returns (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref              TEXT NOT NULL UNIQUE DEFAULT ('RT-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('shop_return_seq')::text, 4, '0')),
  order_id         UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  member_id        UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  status           TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'rejected', 'escalated', 'refunded', 'cancelled')),
  reason           TEXT NOT NULL CHECK (reason IN ('damaged', 'wrong_item', 'missing', 'expired')),
  note             TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  -- The money back: the items' price, and the order's delivery fee when the whole order comes back with it
  items_amount     NUMERIC(10, 2) NOT NULL CHECK (items_amount >= 0),
  fee_amount       NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
  refund_amount    NUMERIC(10, 2) NOT NULL CHECK (refund_amount >= 0),
  -- How it's given back: cash when the items are collected (for now); card and Cleany credit later
  refund_method    TEXT NOT NULL DEFAULT 'cash' CHECK (refund_method IN ('cash', 'card', 'credit')),
  -- The shop's decision (its login) and, rejected, why (the customer reads it)
  decided_at       TIMESTAMPTZ,
  decided_by       UUID REFERENCES company_users(id) ON DELETE SET NULL,
  reject_reason    TEXT CHECK (char_length(reject_reason) <= 500),
  -- Taken to Cleany after the shop rejected it, and Cleany's decision (final; its note is for the customer)
  escalated_at     TIMESTAMPTZ,
  escalation_note  TEXT CHECK (char_length(escalation_note) <= 500),
  cleany_decision  TEXT CHECK (cleany_decision IN ('accepted', 'rejected')),
  cleany_note      TEXT CHECK (char_length(cleany_note) <= 500),
  cleany_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  cleany_at        TIMESTAMPTZ,
  -- The driver collecting it (one of the shop's team members), and the last failed pickup
  staff_id         UUID REFERENCES company_staff(id) ON DELETE SET NULL,
  assigned_at      TIMESTAMPTZ,
  failed_at        TIMESTAMPTZ,
  fail_reason      TEXT CHECK (fail_reason IN ('no_answer', 'wrong_address', 'refused', 'no_access', 'other')),
  fail_note        TEXT CHECK (char_length(fail_note) <= 500),
  fail_count       INT NOT NULL DEFAULT 0 CHECK (fail_count >= 0),
  -- Refunded: when and by whom (the driver who collected it, or the shop's login), and Cleany's fee given back
  refunded_at      TIMESTAMPTZ,
  refunded_by_type TEXT CHECK (refunded_by_type IN ('staff', 'company_user')),
  refunded_by      UUID,
  fee_back         NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (fee_back >= 0),
  cancelled_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL OR cleany_decision = 'rejected'),
  CHECK (status <> 'refunded' OR refunded_at IS NOT NULL)
);
-- One return under way per order at a time
CREATE UNIQUE INDEX uq_shop_returns_open ON shop_returns (order_id) WHERE status IN ('requested', 'accepted', 'escalated');
CREATE INDEX idx_shop_returns_order ON shop_returns (order_id, created_at);
CREATE INDEX idx_shop_returns_member ON shop_returns (member_id, created_at DESC);
CREATE INDEX idx_shop_returns_status ON shop_returns (status, created_at);
CREATE INDEX idx_shop_returns_staff ON shop_returns (staff_id) WHERE staff_id IS NOT NULL;
CREATE TRIGGER trg_shop_returns_updated BEFORE UPDATE ON shop_returns FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- What comes back: the order's items as they were sold (names, price), how many of each, and whether each goes back in
-- stock when it's refunded (the shop's choice)
CREATE TABLE shop_return_items (
  return_id   UUID NOT NULL REFERENCES shop_returns(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES shop_products(id) ON DELETE RESTRICT,
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL DEFAULT '',
  size_en     TEXT NOT NULL DEFAULT '',
  size_ar     TEXT NOT NULL DEFAULT '',
  price       NUMERIC(10, 2) NOT NULL,
  qty         INT NOT NULL CHECK (qty >= 1),
  total       NUMERIC(10, 2) NOT NULL,
  restock     BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (return_id, product_id)
);

-- The order's timeline shows its returns' steps (kind 'return', status: the return's)
ALTER TABLE shop_order_events ADD COLUMN return_id UUID REFERENCES shop_returns(id) ON DELETE CASCADE;
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up', 'arrived', 'failed', 'return'));

-- Returned items back in stock
ALTER TABLE shop_stock_moves DROP CONSTRAINT IF EXISTS shop_stock_moves_reason_check;
ALTER TABLE shop_stock_moves ADD CONSTRAINT shop_stock_moves_reason_check
  CHECK (reason IN ('order', 'cancel', 'count', 'received', 'damaged', 'transfer', 'import', 'return'));

-- Cleany's order fee given back for a return (once per return)
ALTER TABLE wallet_tx ADD COLUMN shop_return_id UUID REFERENCES shop_returns(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX wallet_tx_one_return_fee ON wallet_tx (shop_return_id) WHERE shop_return_id IS NOT NULL AND status = 'successful';
