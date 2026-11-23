-- Back to step 3: the drivers' positions go; the failed deliveries and arrivals stay as notes on the timeline.

DROP TRIGGER IF EXISTS notifications_push ON notifications;
DROP TRIGGER IF EXISTS company_notices_push ON company_notices;
DROP TRIGGER IF EXISTS staff_notices_push ON staff_notices;
DROP FUNCTION IF EXISTS notices_push();
DROP TRIGGER IF EXISTS shop_orders_live ON shop_orders;
DROP FUNCTION IF EXISTS shop_orders_live();

DROP TABLE IF EXISTS shop_driver_positions;

UPDATE shop_order_events SET kind = 'note', note = COALESCE(note, kind) WHERE kind IN ('arrived', 'failed');
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up'));

ALTER TABLE shop_orders
  DROP COLUMN IF EXISTS assigned_at,
  DROP COLUMN IF EXISTS arrived_at,
  DROP COLUMN IF EXISTS failed_at,
  DROP COLUMN IF EXISTS fail_reason,
  DROP COLUMN IF EXISTS fail_note,
  DROP COLUMN IF EXISTS fail_count,
  DROP COLUMN IF EXISTS failed_by,
  DROP COLUMN IF EXISTS proof_lat,
  DROP COLUMN IF EXISTS proof_lng,
  DROP COLUMN IF EXISTS proof_m;
