-- The apps' requests, step 3, part 2 (14 November 2026): Cleany Shop's deliveries in the Team app. The team member
-- delivering an order picks it up (picked_up_at; it's packed then if it wasn't), goes on the way and delivers it with
-- up to 4 photos (attachments, owner_type 'shop_order', purpose 'delivery_photo', kept private) and the payment. An
-- order coming with a visit is handed over by the visit's team the same way.

ALTER TABLE shop_orders ADD COLUMN picked_up_at TIMESTAMPTZ;

ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up'));

CREATE INDEX idx_attachments_shop_order ON attachments (owner_id, sort_order) WHERE owner_type = 'shop_order' AND status = 'active';
