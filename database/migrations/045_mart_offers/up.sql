-- Cleany Mart, delivery 7 part 5 (23 November 2026; docs/mart/README.md "Buy X, get Y free"). A product can have a
-- "Buy X, get Y free" offer (X and Y from 1 to 10), from and to a day (Qatar; none: from now, until it's taken off):
-- every X + Y units of it in a basket, Y are free. One offer at a time: a price before the offer (was_price) or this.
-- An order's items keep the offer they had and how many units were free.

ALTER TABLE shop_products
  ADD COLUMN offer_buy  SMALLINT CHECK (offer_buy BETWEEN 1 AND 10),
  ADD COLUMN offer_get  SMALLINT CHECK (offer_get BETWEEN 1 AND 10),
  ADD COLUMN offer_from DATE,
  ADD COLUMN offer_to   DATE,
  ADD CONSTRAINT shop_products_offer_whole CHECK (
    (offer_buy IS NULL AND offer_get IS NULL AND offer_from IS NULL AND offer_to IS NULL)
    OR (offer_buy IS NOT NULL AND offer_get IS NOT NULL AND (offer_from IS NULL OR offer_to IS NULL OR offer_from <= offer_to))
  ),
  ADD CONSTRAINT shop_products_one_offer CHECK (offer_buy IS NULL OR was_price IS NULL);

ALTER TABLE shop_order_items
  ADD COLUMN free_qty  INT NOT NULL DEFAULT 0 CHECK (free_qty >= 0),
  ADD COLUMN offer_buy SMALLINT,
  ADD COLUMN offer_get SMALLINT,
  ADD CONSTRAINT shop_order_items_free CHECK (free_qty < qty AND (free_qty = 0 OR offer_buy IS NOT NULL));
