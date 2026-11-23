-- Cleany Mart, step 4 (23 November 2026; docs/mart/README.md): an order's steps by who does them. The shop (its owner
-- or manager) accepts or rejects it, marks it ready for pickup and gives it to a driver; the driver picks it up, is on
-- the way, arrives (optional), takes the delivery photo and delivers it, or marks the delivery failed with a reason: it
-- goes back to the shop, ready for pickup, with no driver, and the shop gives it to a driver again or rejects it. While
-- a delivery is under way (picked up until delivered), its driver's phone sends where it is: kept 30 days, shown to the
-- customer of that delivery, its shop and Cleany's team. The live service (realtime/) relays the orders' changes and
-- the positions to the apps and dashboards (NOTIFY on the channel cleany_live), and new notices are pushed at once
-- (NOTIFY cleany_push, heard by the Dashboard API's jobs).

ALTER TABLE shop_orders
  -- When its driver was given it (the last time; null: no driver now)
  ADD COLUMN assigned_at TIMESTAMPTZ,
  -- The driver at the customer's door
  ADD COLUMN arrived_at TIMESTAMPTZ,
  -- The last failed delivery: why (and the driver's words), and how many times it failed
  ADD COLUMN failed_at TIMESTAMPTZ,
  ADD COLUMN fail_reason TEXT CHECK (fail_reason IN ('no_answer', 'wrong_address', 'refused', 'no_access', 'other')),
  ADD COLUMN fail_note TEXT CHECK (char_length(fail_note) <= 500),
  ADD COLUMN fail_count INT NOT NULL DEFAULT 0 CHECK (fail_count >= 0),
  -- The driver it failed with (they may still read it for a few minutes, a step sent twice)
  ADD COLUMN failed_by UUID REFERENCES company_staff(id) ON DELETE SET NULL,
  -- Where the driver's phone was when the delivery photo was taken, and how far that is from the address's pin
  ADD COLUMN proof_lat NUMERIC(9, 6) CHECK (proof_lat BETWEEN -90 AND 90),
  ADD COLUMN proof_lng NUMERIC(9, 6) CHECK (proof_lng BETWEEN -180 AND 180),
  ADD COLUMN proof_m INT CHECK (proof_m >= 0);

-- The orders that have a driver already
UPDATE shop_orders SET assigned_at = COALESCE(accepted_at, created_at) WHERE staff_id IS NOT NULL AND status NOT IN ('delivered', 'cancelled');

ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up', 'arrived', 'failed'));

-- Where a driver was, while they had a delivery under way (the Team app, about every 5 seconds); deleted after 30 days
CREATE TABLE shop_driver_positions (
  id          BIGSERIAL PRIMARY KEY,
  staff_id    UUID NOT NULL REFERENCES company_staff(id) ON DELETE CASCADE,
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- The deliveries under way then
  order_ids   UUID[] NOT NULL,
  lat         NUMERIC(9, 6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         NUMERIC(9, 6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  heading     SMALLINT CHECK (heading BETWEEN 0 AND 359),
  speed_kmh   NUMERIC(5, 1) CHECK (speed_kmh >= 0),
  accuracy_m  INT CHECK (accuracy_m >= 0),
  -- On the phone (it may send a few late, when it was offline)
  recorded_at TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_shop_driver_positions ON shop_driver_positions (staff_id, recorded_at DESC);
CREATE INDEX idx_shop_driver_positions_orders ON shop_driver_positions USING gin (order_ids);
CREATE INDEX idx_shop_driver_positions_old ON shop_driver_positions (recorded_at);

-- An order's change for the live service: who should hear of it (the customer, the company that runs its shop, its
-- driver and the one before, Cleany's team). The apps then ask the API for the order itself.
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
    'company', (SELECT COALESCE(s.company_id, (SELECT c.id FROM companies c WHERE c.kind = 'cleany' AND c.deleted_at IS NULL LIMIT 1))
                  FROM shop_stores s WHERE s.key = NEW.store_key),
    'staff', NEW.staff_id,
    'was', CASE WHEN TG_OP = 'UPDATE' AND OLD.staff_id IS DISTINCT FROM NEW.staff_id THEN OLD.staff_id END,
    'at', now())::text);
  RETURN NULL;
END $$;
CREATE TRIGGER shop_orders_live AFTER INSERT OR UPDATE ON shop_orders FOR EACH ROW EXECUTE FUNCTION shop_orders_live();

-- A new notice for the customers' or the Team app's phones: the Dashboard API pushes it at once (its jobs still run
-- every minute for any it missed)
CREATE OR REPLACE FUNCTION notices_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('cleany_push', TG_TABLE_NAME);
  RETURN NULL;
END $$;
CREATE TRIGGER notifications_push AFTER INSERT ON notifications FOR EACH STATEMENT EXECUTE FUNCTION notices_push();
CREATE TRIGGER company_notices_push AFTER INSERT ON company_notices FOR EACH STATEMENT EXECUTE FUNCTION notices_push();
CREATE TRIGGER staff_notices_push AFTER INSERT ON staff_notices FOR EACH STATEMENT EXECUTE FUNCTION notices_push();
