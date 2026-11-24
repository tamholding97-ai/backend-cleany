-- Back to delivery 8: no delay alerts (the ones sent leave the customers' and the companies' bells)
DELETE FROM notifications WHERE kind = 'shop_late';
DELETE FROM company_notices WHERE kind = 'shop_late';
DROP INDEX IF EXISTS idx_shop_orders_not_late;
ALTER TABLE shop_orders DROP COLUMN IF EXISTS late_at;
