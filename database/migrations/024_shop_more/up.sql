-- The customer app's Cleany Shop (14 November 2026; docs/mobile/REQUESTS.md 2.11): each shop category's icon, colour and
-- photo (an attachment, by its new id), and a product's "Used by our team" flag.

ALTER TABLE shop_categories
  ADD COLUMN id    UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  ADD COLUMN icon  TEXT NOT NULL DEFAULT 'bag' CHECK (icon ~ '^[a-z][a-z0-9-]{0,39}$'),
  ADD COLUMN tint  TEXT NOT NULL DEFAULT '#80612f' CHECK (tint ~ '^#[0-9a-f]{6}$');

UPDATE shop_categories SET icon = v.icon, tint = v.tint FROM (VALUES
  ('cleaning_solutions', 'spray', '#3e7c6b'),
  ('laundry_care', 'shirt', '#4a6fa5'),
  ('kitchen_care', 'utensils', '#b38446'),
  ('cleaning_tools', 'brush', '#80612f'),
  ('home_fragrance', 'flower', '#a35d7a'),
  ('bathroom_care', 'bath', '#2f7f9e')
) AS v(key, icon, tint) WHERE shop_categories.key = v.key;

ALTER TABLE shop_products ADD COLUMN used_by_team BOOLEAN NOT NULL DEFAULT false;
