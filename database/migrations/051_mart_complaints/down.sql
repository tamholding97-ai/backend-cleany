-- Back to a delivery without its photo: support requests about a shop order become "something else" (their words and
-- conversation stay); the shops' notices of them go.
DELETE FROM company_notices WHERE kind = 'shop_complaint';
UPDATE support_requests SET type = 'other' WHERE type = 'shop_order';
ALTER TABLE support_requests DROP CONSTRAINT support_requests_type_check;
ALTER TABLE support_requests ADD CONSTRAINT support_requests_type_check
  CHECK (type IN ('booking', 'team', 'late', 'quality', 'damage', 'payment', 'app', 'account', 'other'));
DROP INDEX IF EXISTS idx_support_requests_shop_order;
ALTER TABLE support_requests DROP COLUMN IF EXISTS shop_order_id;
