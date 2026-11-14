ALTER TABLE companies
  DROP COLUMN IF EXISTS cover_position, DROP COLUMN IF EXISTS promo_ar, DROP COLUMN IF EXISTS promo_en,
  DROP COLUMN IF EXISTS listing, DROP COLUMN IF EXISTS languages, DROP COLUMN IF EXISTS badges;
ALTER TABLE service_categories
  DROP COLUMN IF EXISTS keywords_ar, DROP COLUMN IF EXISTS keywords_en, DROP COLUMN IF EXISTS tips_ar, DROP COLUMN IF EXISTS tips_en;
ALTER TABLE service_types
  DROP COLUMN IF EXISTS is_featured, DROP COLUMN IF EXISTS default_hours, DROP COLUMN IF EXISTS audience, DROP COLUMN IF EXISTS team_size,
  DROP COLUMN IF EXISTS excluded_ar, DROP COLUMN IF EXISTS excluded_en, DROP COLUMN IF EXISTS included_ar, DROP COLUMN IF EXISTS included_en,
  DROP COLUMN IF EXISTS summary_ar, DROP COLUMN IF EXISTS summary_en;
DELETE FROM attachments WHERE owner_type = 'service_type';
