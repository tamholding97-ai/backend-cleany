-- Back to one list (Cleany's) that shops choose from: a shop's own categories whose key Cleany's shop doesn't have go
-- into Cleany's list; each shop's live categories become its choices (the ones switched off hidden). Its photos,
-- Cleany's notes and the removed categories are lost.
CREATE TABLE shop_store_categories (
  store_key     TEXT NOT NULL REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE CASCADE,
  category_key  TEXT NOT NULL,
  sort_order    INT NOT NULL DEFAULT 0,
  is_hidden     BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (store_key, category_key)
);
INSERT INTO shop_categories (store_key, key, name_en, name_ar, desc_en, desc_ar, icon, tint, sort_order, is_active)
SELECT DISTINCT ON (c.key) 'cleany', c.key, c.name_en, c.name_ar, c.desc_en, c.desc_ar, c.icon, c.tint, 1000, true
  FROM shop_categories c
 WHERE c.store_key <> 'cleany' AND NOT EXISTS (SELECT 1 FROM shop_categories x WHERE x.store_key = 'cleany' AND x.key = c.key)
 ORDER BY c.key, c.deleted_at NULLS FIRST, c.created_at;
INSERT INTO shop_store_categories (store_key, category_key, sort_order, is_hidden)
SELECT store_key, key, sort_order, NOT is_active OR cleany_hidden FROM shop_categories WHERE deleted_at IS NULL;

ALTER TABLE shop_products DROP CONSTRAINT shop_products_category_fkey;
ALTER TABLE shop_subcategories DROP CONSTRAINT shop_subcategories_category_fkey;
DROP INDEX idx_shop_categories_store;
DELETE FROM shop_categories WHERE store_key <> 'cleany';
ALTER TABLE shop_categories DROP CONSTRAINT shop_categories_store_key_key, DROP CONSTRAINT shop_categories_pkey;
ALTER TABLE shop_categories ADD PRIMARY KEY (key), ADD CONSTRAINT shop_categories_id_key UNIQUE (id);
ALTER TABLE shop_categories DROP COLUMN deleted_at, DROP COLUMN created_at, DROP COLUMN hidden_note, DROP COLUMN cleany_hidden, DROP COLUMN store_key;

ALTER TABLE shop_products ADD CONSTRAINT shop_products_category_key_fkey FOREIGN KEY (category_key) REFERENCES shop_categories(key) ON UPDATE CASCADE;
ALTER TABLE shop_subcategories ADD CONSTRAINT shop_subcategories_category_key_fkey FOREIGN KEY (category_key) REFERENCES shop_categories(key) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE shop_store_categories ADD CONSTRAINT shop_store_categories_category_key_fkey FOREIGN KEY (category_key) REFERENCES shop_categories(key) ON UPDATE CASCADE ON DELETE CASCADE;
