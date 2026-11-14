ALTER TABLE shop_products DROP COLUMN IF EXISTS used_by_team;
DELETE FROM attachments WHERE owner_type = 'shop_category';
ALTER TABLE shop_categories DROP COLUMN IF EXISTS tint, DROP COLUMN IF EXISTS icon, DROP COLUMN IF EXISTS id;
