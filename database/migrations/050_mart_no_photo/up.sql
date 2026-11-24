-- Cleany Mart, after delivery 8: a delivery without its photo. When the driver can't take the delivery photo (the
-- camera, the upload, the customer's wish, something else), they ask the shop: its owner, a manager, a branch or orders
-- login, or Cleany's team approves or refuses, and the decision is kept. Approved, that driver may mark it delivered
-- without the photo, for this attempt only (a failed delivery ends it); a photo taken withdraws the request. An order
-- is never marked delivered by itself.
CREATE TABLE shop_photo_exceptions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  -- The driver who asked, and the delivery attempt (the order's fail_count then)
  staff_id        UUID NOT NULL REFERENCES company_staff(id) ON DELETE RESTRICT,
  attempt         INT NOT NULL DEFAULT 0,
  reason          TEXT NOT NULL CHECK (reason IN ('camera', 'upload', 'customer', 'other')),
  note            TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  -- pending: waiting for the shop · approved · refused (with why) · withdrawn (the photo taken, the delivery failed,
  -- or the order cancelled)
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused', 'withdrawn')),
  decided_at      TIMESTAMPTZ,
  decided_by_type TEXT CHECK (decided_by_type IN ('company_user', 'admin')),
  decided_by      UUID,
  decision_note   TEXT CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
  closed_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One waiting at a time per order
CREATE UNIQUE INDEX uq_shop_photo_exceptions_pending ON shop_photo_exceptions (order_id) WHERE status = 'pending';
CREATE INDEX idx_shop_photo_exceptions_order ON shop_photo_exceptions (order_id, created_at);

-- The order's timeline: kind 'no_photo' (status asked · approved · refused · withdrawn)
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up', 'arrived', 'failed', 'return', 'no_photo'));

-- The live service: a request or its decision is heard by the shop's company and branch, its driver and Cleany's team
-- (the apps then ask for the order), as a change of the order is
CREATE OR REPLACE FUNCTION shop_photo_exceptions_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('cleany_live', json_build_object(
    't', 'order',
    'id', o.id,
    'ref', o.ref,
    'status', o.status,
    'member', NULL,
    'company', (SELECT COALESCE(s.company_id, (SELECT c.id FROM companies c WHERE c.kind = 'cleany' AND c.deleted_at IS NULL LIMIT 1))
                  FROM shop_stores s WHERE s.key = o.store_key),
    'branch', o.branch_id,
    'staff', NEW.staff_id,
    'was', NULL,
    'at', now())::text)
    FROM shop_orders o WHERE o.id = NEW.order_id;
  RETURN NULL;
END $$;
CREATE TRIGGER shop_photo_exceptions_live AFTER INSERT OR UPDATE ON shop_photo_exceptions FOR EACH ROW EXECUTE FUNCTION shop_photo_exceptions_live();
