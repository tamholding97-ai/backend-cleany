DROP INDEX IF EXISTS idx_attachments_shop_order;
DELETE FROM shop_order_events WHERE kind = 'picked_up';
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note'));
ALTER TABLE shop_orders DROP COLUMN IF EXISTS picked_up_at;
