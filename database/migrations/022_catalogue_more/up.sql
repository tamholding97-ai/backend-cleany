-- The customer app's Home, catalogue and companies (14 November 2026; docs/mobile/REQUESTS.md 2.6): each catalogue
-- service's summary, what's included and not, the team it needs, who it's for, its usual hours, Home's featured flag
-- (and a photo, as an attachment); each category's "Good to know" tips and search words; and how a company shows in
-- the app: badges, languages, listing level, a promotion line and where its cover photo is centred.

ALTER TABLE service_types
  ADD COLUMN summary_en     TEXT NOT NULL DEFAULT '' CHECK (char_length(summary_en) <= 200),
  ADD COLUMN summary_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(summary_ar) <= 200),
  ADD COLUMN included_en    TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(included_en) <= 12),
  ADD COLUMN included_ar    TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(included_ar) <= 12),
  ADD COLUMN excluded_en    TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(excluded_en) <= 12),
  ADD COLUMN excluded_ar    TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(excluded_ar) <= 12),
  -- The team it usually needs (null: worked out from the hours)
  ADD COLUMN team_size      SMALLINT CHECK (team_size BETWEEN 1 AND 5),
  ADD COLUMN audience       TEXT NOT NULL DEFAULT 'both' CHECK (audience IN ('home', 'business', 'both')),
  -- The hours the booking form starts with (null: the minimum)
  ADD COLUMN default_hours  NUMERIC(3,1) CHECK (default_hours BETWEEN 1 AND 8),
  ADD COLUMN is_featured    BOOLEAN NOT NULL DEFAULT false;

UPDATE service_types t
   SET audience = CASE c.key WHEN 'residential_cleaning' THEN 'home'
                             WHEN 'commercial_cleaning' THEN 'business' WHEN 'office_cleaning' THEN 'business'
                             WHEN 'facility_management' THEN 'business' ELSE 'both' END
  FROM service_categories c WHERE c.id = t.category_id;
UPDATE service_types SET default_hours = LEAST(GREATEST(min_hours, 1), 8) WHERE min_hours IS NOT NULL;
-- Home's first featured services (the team changes them in the dashboard)
UPDATE service_types SET is_featured = true WHERE key IN ('res_regular', 'deep_home', 'ac_service', 'pc_general');

ALTER TABLE service_categories
  ADD COLUMN tips_en      TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_en) <= 8),
  ADD COLUMN tips_ar      TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_ar) <= 8),
  ADD COLUMN keywords_en  TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(keywords_en) <= 30),
  ADD COLUMN keywords_ar  TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(keywords_ar) <= 30);

-- Search words for the categories there are (the team edits them in the dashboard)
UPDATE service_categories SET keywords_en = v.en, keywords_ar = v.ar FROM (VALUES
  ('residential_cleaning', ARRAY['home', 'house', 'apartment', 'flat', 'villa', 'maid', 'housekeeping', 'cleaner'], ARRAY['منزل', 'بيت', 'شقة', 'فيلا', 'خادمة', 'عاملة', 'تنظيف البيت']),
  ('commercial_cleaning', ARRAY['shop', 'store', 'restaurant', 'building', 'business', 'facade', 'hospital'], ARRAY['محل', 'متجر', 'مطعم', 'مبنى', 'واجهة', 'مستشفى']),
  ('deep_cleaning', ARRAY['deep', 'kitchen', 'bathroom', 'sofa', 'carpet', 'upholstery', 'mattress', 'sanitize'], ARRAY['عميق', 'مطبخ', 'حمام', 'كنب', 'سجاد', 'مفروشات', 'مراتب', 'تعقيم']),
  ('office_cleaning', ARRAY['office', 'workplace', 'company', 'desk'], ARRAY['مكتب', 'مكاتب', 'شركة', 'مقر العمل']),
  ('facility_management', ARRAY['facility', 'maintenance contract', 'pool', 'landscaping', 'building management'], ARRAY['إدارة المرافق', 'عقد صيانة', 'مسبح', 'حدائق', 'إدارة المباني']),
  ('ac_maintenance', ARRAY['ac', 'air conditioner', 'aircon', 'cooling', 'gas', 'duct', 'hvac'], ARRAY['مكيف', 'تكييف', 'تبريد', 'غاز', 'دكت', 'تنظيف المكيف']),
  ('electrical_maintenance', ARRAY['electrician', 'electric', 'power', 'lights', 'socket', 'wiring'], ARRAY['كهربائي', 'كهرباء', 'إضاءة', 'أفياش', 'مقابس', 'أسلاك']),
  ('plumbing', ARRAY['plumber', 'leak', 'water', 'pipe', 'drain', 'heater', 'blocked'], ARRAY['سباك', 'سباكة', 'تسريب', 'ماء', 'أنابيب', 'مجاري', 'سخان', 'انسداد']),
  ('general_repairs', ARRAY['handyman', 'carpenter', 'painting', 'paint', 'repair', 'fix', 'furniture'], ARRAY['صيانة عامة', 'نجار', 'دهان', 'صباغ', 'تصليح', 'إصلاح', 'أثاث']),
  ('pest_control', ARRAY['pest', 'insects', 'cockroach', 'bed bugs', 'rats', 'mice', 'termites', 'fumigation'], ARRAY['حشرات', 'صراصير', 'بق الفراش', 'فئران', 'نمل أبيض', 'رش', 'تعقيم']),
  ('other_services', ARRAY['car wash', 'babysitting', 'parking', 'hospitality'], ARRAY['غسيل سيارات', 'جليسة أطفال', 'مواقف', 'ضيافة'])
) AS v(key, en, ar) WHERE service_categories.key = v.key;

ALTER TABLE companies
  ADD COLUMN badges          TEXT[] NOT NULL DEFAULT '{}'
    CHECK (badges <@ ARRAY['verified', 'top_rated', 'insured', 'eco', 'fast_response', 'women_team']),
  ADD COLUMN languages       TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 12),
  ADD COLUMN listing         TEXT NOT NULL DEFAULT 'standard' CHECK (listing IN ('standard', 'featured', 'premium')),
  ADD COLUMN promo_en        TEXT NOT NULL DEFAULT '' CHECK (char_length(promo_en) <= 80),
  ADD COLUMN promo_ar        TEXT NOT NULL DEFAULT '' CHECK (char_length(promo_ar) <= 80),
  ADD COLUMN cover_position  TEXT NOT NULL DEFAULT '50% 50%' CHECK (cover_position ~ '^(100|[1-9]?[0-9])% (100|[1-9]?[0-9])%$');

UPDATE companies SET badges = ARRAY['verified', 'insured'], languages = ARRAY['en', 'ar'] WHERE kind = 'cleany';
UPDATE companies SET badges = ARRAY['verified'] WHERE kind = 'partner' AND partner_status = 'active';
