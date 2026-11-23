-- Back to delivery 6: returns go. Their steps stay on the orders' timelines as notes, items put back in stock as
-- received, and Cleany's fee given back stays in the wallets (a refund of the order's fee); the return photos' rows go.

DROP INDEX IF EXISTS wallet_tx_one_return_fee;
ALTER TABLE wallet_tx DROP COLUMN IF EXISTS shop_return_id;

UPDATE shop_stock_moves SET reason = 'received', note = COALESCE(note, 'return') WHERE reason = 'return';
ALTER TABLE shop_stock_moves DROP CONSTRAINT IF EXISTS shop_stock_moves_reason_check;
ALTER TABLE shop_stock_moves ADD CONSTRAINT shop_stock_moves_reason_check
  CHECK (reason IN ('order', 'cancel', 'count', 'received', 'damaged', 'transfer', 'import'));

UPDATE shop_order_events SET kind = 'note', note = COALESCE(note, 'return ' || COALESCE(status, '')) WHERE kind = 'return';
ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_kind_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_kind_check
  CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note', 'picked_up', 'arrived', 'failed'));
ALTER TABLE shop_order_events DROP COLUMN IF EXISTS return_id;

DELETE FROM attachments WHERE owner_type = 'shop_return';
DROP TABLE IF EXISTS shop_return_items;
DROP TABLE IF EXISTS shop_returns;
DROP SEQUENCE IF EXISTS shop_return_seq;
