-- Offers & news in the sample data (behind the app's bell): an offer linking to a category, news about the Shop,
-- and a tip. Placeholders; runs again without adding twice.

INSERT INTO app_updates (kind, title_en, title_ar, body_en, body_ar, link_kind, link_value, starts_at, ends_at, status, pinned)
SELECT v.kind, v.title_en, v.title_ar, v.body_en, v.body_ar, v.link_kind, v.link_value, now() - interval '1 day', v.ends_at, 'published', v.pinned
  FROM (VALUES
    ('offer', '15% off deep cleaning', 'خصم 15% على التنظيف العميق',
     'Book a full home deep clean this month and save 15%.', 'احجز تنظيفًا عميقًا لمنزلك هذا الشهر ووفّر 15%.',
     'category', 'deep_cleaning', now() + interval '30 days', true),
    ('news', 'Meet Cleany Shop', 'تعرّف على متجر كليني',
     'Everything your home needs to stay fresh between visits, delivered to your door.', 'كل ما يحتاجه منزلك ليبقى منعشًا بين الزيارات، يصلك حتى بابك.',
     'none', NULL, NULL::timestamptz, false),
    ('tip', 'Keep your AC fresh', 'حافظ على نظافة مكيفك',
     'Clean the filters every two weeks in summer: cooler air and lower bills.', 'نظّف الفلاتر كل أسبوعين في الصيف: هواء أبرد وفواتير أقل.',
     'category', 'ac_maintenance', NULL::timestamptz, false)
  ) AS v(kind, title_en, title_ar, body_en, body_ar, link_kind, link_value, ends_at, pinned)
 WHERE NOT EXISTS (SELECT 1 FROM app_updates u WHERE u.title_en = v.title_en AND u.deleted_at IS NULL)
   AND (v.link_kind <> 'category' OR EXISTS (SELECT 1 FROM service_categories c WHERE c.key = v.link_value));
