-- The customer app's defaults that migration 022 sets on the rows a database already has (14 November 2026). On a new
-- database the seeds run after every migration, so the catalogue and Cleany's company come later: this sets the same
-- values here, only where nothing has been chosen yet (never over the team's own changes).

-- Who each service is for, and the hours the booking form starts with
UPDATE service_types t
   SET audience = CASE c.key WHEN 'residential_cleaning' THEN 'home'
                             WHEN 'commercial_cleaning' THEN 'business' WHEN 'office_cleaning' THEN 'business'
                             WHEN 'facility_management' THEN 'business' ELSE 'both' END
  FROM service_categories c
 WHERE c.id = t.category_id AND NOT EXISTS (SELECT 1 FROM service_types WHERE audience <> 'both');
UPDATE service_types SET default_hours = LEAST(GREATEST(min_hours, 1), 8) WHERE default_hours IS NULL AND min_hours IS NOT NULL;

-- Home's first featured services, when none is featured
UPDATE service_types SET is_featured = true
 WHERE key IN ('res_regular', 'deep_home', 'ac_service', 'pc_general') AND NOT EXISTS (SELECT 1 FROM service_types WHERE is_featured);

-- The categories' search words, where a category has none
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
) AS v(key, en, ar) WHERE service_categories.key = v.key AND service_categories.keywords_en = '{}';

-- Cleany's own company in the app: verified and insured, English and Arabic (when nothing is set)
UPDATE companies SET badges = ARRAY['verified', 'insured'], languages = ARRAY['en', 'ar']
 WHERE kind = 'cleany' AND badges = '{}' AND languages = '{}';
