-- Back to the delay alerts: no deliveries without their photo. The requests and their notices go; the timeline's steps
-- stay as notes.
DROP TRIGGER IF EXISTS shop_photo_exceptions_live ON shop_photo_exceptions;
DROP FUNCTION IF EXISTS shop_photo_exceptions_live();

UPDATE shop_order_events SET kind = 'note', note = COALESCE(note, 'no photo ' || COALESCE(status, '')) WHERE kind = 'no_photo';
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up', 'arrived', 'failed', 'return'));

DELETE FROM company_notices WHERE kind = 'shop_no_photo';
DELETE FROM staff_notices WHERE kind IN ('delivery_no_photo_approved', 'delivery_no_photo_refused');

DROP TABLE IF EXISTS shop_photo_exceptions;
