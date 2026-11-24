-- Back to the shop's notices by email: no extra preparation time for large orders
ALTER TABLE shop_branches
  DROP CONSTRAINT IF EXISTS shop_branches_large_order,
  DROP COLUMN IF EXISTS large_extra_minutes,
  DROP COLUMN IF EXISTS large_from_items;
