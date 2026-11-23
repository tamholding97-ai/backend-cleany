-- Back to delivery 7 part 2: the items' price before an offer goes (the reports' discounts with it).

DROP INDEX IF EXISTS idx_shop_returns_refunded;
DROP INDEX IF EXISTS idx_shop_orders_store_delivered;
ALTER TABLE shop_order_items DROP COLUMN IF EXISTS list_price;
