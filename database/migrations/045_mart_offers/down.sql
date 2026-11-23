-- Back to delivery 7 part 4: no "Buy X, get Y free" (orders forget their free units).

ALTER TABLE shop_order_items DROP CONSTRAINT IF EXISTS shop_order_items_free;
ALTER TABLE shop_order_items DROP COLUMN IF EXISTS offer_get, DROP COLUMN IF EXISTS offer_buy, DROP COLUMN IF EXISTS free_qty;
ALTER TABLE shop_products DROP CONSTRAINT IF EXISTS shop_products_one_offer, DROP CONSTRAINT IF EXISTS shop_products_offer_whole;
ALTER TABLE shop_products DROP COLUMN IF EXISTS offer_to, DROP COLUMN IF EXISTS offer_from, DROP COLUMN IF EXISTS offer_get, DROP COLUMN IF EXISTS offer_buy;
