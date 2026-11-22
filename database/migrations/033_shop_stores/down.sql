ALTER TABLE shop_stock_moves DROP COLUMN company_user_id;
ALTER TABLE shop_orders DROP COLUMN fee_amount, DROP COLUMN fee_pct;
DELETE FROM wallet_tx WHERE shop_order_id IS NOT NULL;
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_wallet_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_wallet_check CHECK (
  (kind IN ('deposit', 'order_payment', 'payout') AND category_key IS NULL)
  OR (kind = 'order_fee' AND category_key IS NOT NULL)
  OR kind IN ('move', 'refund', 'adjustment'));
DROP INDEX wallet_tx_one_shop_fee;
DROP INDEX idx_wallet_tx_shop_order;
ALTER TABLE wallet_tx DROP COLUMN shop_order_id;
DROP INDEX idx_shop_orders_store;
ALTER TABLE shop_orders DROP COLUMN store_key;
DROP INDEX idx_shop_products_store;
ALTER TABLE shop_products DROP COLUMN was_price, DROP COLUMN store_key;
DROP TABLE shop_stores;
