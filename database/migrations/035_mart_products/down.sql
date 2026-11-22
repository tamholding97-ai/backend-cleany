DELETE FROM shop_stock_moves WHERE reason IN ('transfer', 'import');
ALTER TABLE shop_stock_moves DROP CONSTRAINT IF EXISTS shop_stock_moves_reason_check;
ALTER TABLE shop_stock_moves ADD CONSTRAINT shop_stock_moves_reason_check CHECK (reason IN ('order', 'cancel', 'count', 'received', 'damaged'));
ALTER TABLE shop_stock_moves DROP COLUMN branch_id;
DROP TABLE shop_branch_stock;
ALTER TABLE shop_stores DROP COLUMN review_products;
DROP INDEX idx_shop_products_pending;
DROP INDEX shop_products_one_sku;
DROP INDEX idx_shop_products_group;
ALTER TABLE shop_products
  DROP COLUMN hidden_note, DROP COLUMN cleany_hidden, DROP COLUMN review_note, DROP COLUMN review_status, DROP COLUMN max_per_order,
  DROP COLUMN sds_url, DROP COLUMN warning_ar, DROP COLUMN warning_en, DROP COLUMN unit, DROP COLUMN brand_ar, DROP COLUMN brand_en,
  DROP COLUMN barcode, DROP COLUMN sku, DROP COLUMN group_id;
