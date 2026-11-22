-- Cleany Mart, step 3 (22 November 2026; docs/mart/README.md): each shop's own categories. A shop's categories are
-- its company's: it makes them, names them (English and Arabic), orders them, gives them an icon, colour and photo,
-- switches them off and removes them, with its own subcategories under them. Cleany's team keeps Cleany's own shop's,
-- can change any shop's, and can hide one from the app with a note its company sees.
--
-- The categories so far (Cleany's list, which every shop chose from) become Cleany's own shop's. Each partner shop
-- gets its own copy of the ones it chose or has products in, in its order (the ones it hid switched off; one Cleany
-- had switched off hidden by Cleany), without the photos. Products and subcategories keep their category's key,
-- now one of their own shop's.

ALTER TABLE shop_categories
  ADD COLUMN store_key     TEXT NOT NULL DEFAULT 'cleany' REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE CASCADE,
  -- Hidden from the app by Cleany's team, and why (its company sees the note)
  ADD COLUMN cleany_hidden BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN hidden_note   TEXT NOT NULL DEFAULT '' CHECK (char_length(hidden_note) <= 500),
  ADD COLUMN created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Removed (only with no products in it): kept for the products removed before, its key not used again in its shop
  ADD COLUMN deleted_at    TIMESTAMPTZ;
ALTER TABLE shop_categories ALTER COLUMN store_key DROP DEFAULT;

-- A category is one shop's: its key is unique within the shop
ALTER TABLE shop_products DROP CONSTRAINT shop_products_category_key_fkey;
ALTER TABLE shop_subcategories DROP CONSTRAINT shop_subcategories_category_key_fkey;
ALTER TABLE shop_store_categories DROP CONSTRAINT shop_store_categories_category_key_fkey;
ALTER TABLE shop_categories DROP CONSTRAINT shop_categories_pkey, DROP CONSTRAINT shop_categories_id_key;
ALTER TABLE shop_categories ADD PRIMARY KEY (id), ADD CONSTRAINT shop_categories_store_key_key UNIQUE (store_key, key);

-- Each partner shop's copy: the categories it chose, then the ones its products or subcategories are in (removed ones
-- too, for the products removed before; a category it had only for those is removed)
INSERT INTO shop_categories (store_key, key, name_en, name_ar, desc_en, desc_ar, icon, tint, sort_order, is_active, cleany_hidden, deleted_at)
SELECT s.key, c.key, c.name_en, c.name_ar, c.desc_en, c.desc_ar, c.icon, c.tint,
       row_number() OVER (PARTITION BY s.key ORDER BY sc.sort_order NULLS LAST, c.sort_order, c.name_en),
       NOT COALESCE(sc.is_hidden, false),
       NOT c.is_active,
       CASE WHEN sc.store_key IS NOT NULL
              OR EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = s.key AND p.category_key = c.key AND p.deleted_at IS NULL)
              OR EXISTS (SELECT 1 FROM shop_subcategories x WHERE x.store_key = s.key AND x.category_key = c.key AND x.deleted_at IS NULL)
            THEN NULL ELSE now() END
  FROM shop_stores s
  JOIN shop_categories c ON c.store_key = 'cleany'
  LEFT JOIN shop_store_categories sc ON sc.store_key = s.key AND sc.category_key = c.key
 WHERE s.key <> 'cleany'
   AND (sc.store_key IS NOT NULL
        OR EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = s.key AND p.category_key = c.key)
        OR EXISTS (SELECT 1 FROM shop_subcategories x WHERE x.store_key = s.key AND x.category_key = c.key));

-- Cleany's own shop: its order, and the ones it hid (or never had, with no products in them) switched off
WITH o AS (
  SELECT c.id,
         row_number() OVER (ORDER BY sc.sort_order NULLS LAST, c.sort_order, c.name_en) AS n,
         c.is_active AND CASE WHEN sc.store_key IS NULL
                              THEN EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = 'cleany' AND p.category_key = c.key AND p.deleted_at IS NULL)
                              ELSE NOT sc.is_hidden END AS on_now
    FROM shop_categories c LEFT JOIN shop_store_categories sc ON sc.store_key = 'cleany' AND sc.category_key = c.key
   WHERE c.store_key = 'cleany'
)
UPDATE shop_categories c SET sort_order = o.n, is_active = o.on_now FROM o WHERE o.id = c.id;

DROP TABLE shop_store_categories;

-- A product's and a subcategory's category is one of their own shop's
ALTER TABLE shop_products ADD CONSTRAINT shop_products_category_fkey
  FOREIGN KEY (store_key, category_key) REFERENCES shop_categories (store_key, key) ON UPDATE CASCADE;
ALTER TABLE shop_subcategories ADD CONSTRAINT shop_subcategories_category_fkey
  FOREIGN KEY (store_key, category_key) REFERENCES shop_categories (store_key, key) ON UPDATE CASCADE ON DELETE CASCADE;

CREATE INDEX idx_shop_categories_store ON shop_categories (store_key, sort_order) WHERE deleted_at IS NULL;
