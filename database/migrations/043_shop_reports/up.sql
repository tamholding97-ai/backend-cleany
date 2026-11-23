-- Cleany Mart, delivery 7 part 3 (23 November 2026; docs/mart/README.md "The shop's reports"). An order's items keep
-- the price before an offer (null: not on offer), so the reports show the discounts given; orders placed before have
-- none. The reports read a shop's orders by the day they were delivered.

ALTER TABLE shop_order_items ADD COLUMN list_price NUMERIC(10, 2) CHECK (list_price IS NULL OR list_price > 0);

CREATE INDEX idx_shop_orders_store_delivered ON shop_orders (store_key, delivered_at) WHERE delivered_at IS NOT NULL;
CREATE INDEX idx_shop_returns_refunded ON shop_returns (refunded_at) WHERE refunded_at IS NOT NULL;
