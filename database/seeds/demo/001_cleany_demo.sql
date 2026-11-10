-- Sample partner companies for trying things out locally (npm run db:seed:demo; never in production).
-- The same sample companies as the app prototype:
--   Sidra Cleaning Services: active and published, with a team, its own prices, a service and a change waiting
--     for Cleany's approval, and wallets: Residential and Deep cleaning funded, Office cleaning empty.
--     Logins: ops@sidra.qa (owner) and desk@sidra.qa (manager), password cleany123
--   Marjan Cleaning Services: new, documents approved, the agreement sent, an empty wallet.
--     Login: hello@marjan.qa (owner), password cleany123
--   Najma Home Services: applied on the website and active, with no login yet: signing up with
--     hello@najma.qa links the new login to it.
-- Names, numbers and amounts are made up.

INSERT INTO companies (id, kind, ref, legal_name, name_en, name_ar, tagline_en, tagline_ar, about_en, about_ar, cr_number, company_type,
                       address, city, contact_name, contact_phone, contact_email, color, categories, areas, hours, emergency,
                       partner_status, partner_status_at, account_status, activated_at, commission_pct, settlement_days,
                       profile_status, published_at, source, created_at)
VALUES
  ('5a1d0000-0000-4000-8000-000000000001', 'partner', 'CP-2026-0001', 'Sidra Cleaning Services W.L.L.', 'Sidra Cleaning Services', 'سدرة لخدمات التنظيف',
   'Homes and offices, spotless every week', 'منازل ومكاتب نظيفة كل أسبوع',
   'Sidra cleans homes and offices across Doha with trained teams of two to four, eco-friendly products and fixed weekly crews.',
   'تنظف سدرة المنازل والمكاتب في الدوحة بفرق مدرّبة من شخصين إلى أربعة، ومنتجات صديقة للبيئة، وفرق ثابتة أسبوعيًا.',
   '154321', 'wll', 'Al Sadd Street, Building 12', 'doha', 'Hamad Al Kuwari', '+974 5512 0001', 'ops@sidra.qa', '#3E7C6B',
   ARRAY['residential_cleaning', 'deep_cleaning', 'office_cleaning'], ARRAY['lusail', 'the_pearl', 'west_bay', 'al_sadd'],
   '{"days": "sat_thu", "from": "08:00", "to": "20:00"}', 'limited',
   'active', now() - interval '70 days', 'active', now() - interval '68 days', 15, 14, 'published', now() - interval '66 days', 'team_app', now() - interval '75 days'),
  ('5a1d0000-0000-4000-8000-000000000002', 'partner', 'CP-2026-0002', 'Marjan Cleaning Services W.L.L.', 'Marjan Cleaning Services', 'مرجان لخدمات التنظيف',
   '', '', '', '', '187654', 'wll', 'Old Airport Road, Building 4', 'doha', 'Sara Al Mannai', '+974 5512 0002', 'hello@marjan.qa', NULL,
   ARRAY['residential_cleaning', 'commercial_cleaning'], ARRAY['al_wakrah', 'old_airport'],
   '{"days": "sat_thu", "from": "09:00", "to": "18:00"}', 'no',
   'contract_sent', now() - interval '2 days', 'pending', NULL, 15, 14, 'draft', NULL, 'team_app', now() - interval '6 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'partner', 'CP-2026-0003', 'Najma Home Services W.L.L.', 'Najma Home Services', 'نجمة للخدمات المنزلية',
   'Friendly home cleaning', 'تنظيف منزلي ودود', 'Regular and deep home cleaning in Lusail and The Pearl.', 'تنظيف منزلي دوري وعميق في لوسيل واللؤلؤة.',
   '176543', 'wll', 'Lusail Marina, Tower 3', 'lusail', 'Mona Al Thani', '+974 5512 0003', 'hello@najma.qa', '#7A5C9E',
   ARRAY['residential_cleaning', 'deep_cleaning'], ARRAY['lusail', 'the_pearl'],
   '{"days": "all_week", "from": "08:00", "to": "20:00"}', 'no',
   'active', now() - interval '30 days', 'active', now() - interval '29 days', 15, 14, 'published', now() - interval '28 days', 'website', now() - interval '40 days')
ON CONFLICT (id) DO NOTHING;

SELECT setval('company_ref_seq', GREATEST((SELECT last_value FROM company_ref_seq), 3));

-- Logins (password cleany123)
INSERT INTO company_users (id, company_id, email, name, phone, role, status, password_hash, email_verified_at, lang, created_at) VALUES
  ('5a1d0000-0000-4000-8001-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'ops@sidra.qa', 'Hamad Al Kuwari', '+974 5512 0001', 'owner', 'active',
   '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now() - interval '75 days', 'en', now() - interval '75 days'),
  ('5a1d0000-0000-4000-8001-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'desk@sidra.qa', 'Reem Haddad', '+974 5512 0011', 'manager', 'active',
   '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now() - interval '60 days', 'ar', now() - interval '60 days'),
  ('5a1d0000-0000-4000-8001-000000000003', '5a1d0000-0000-4000-8000-000000000002', 'hello@marjan.qa', 'Sara Al Mannai', '+974 5512 0002', 'owner', 'active',
   '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now() - interval '6 days', 'en', now() - interval '6 days')
ON CONFLICT (id) DO NOTHING;

-- Sidra's team
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, skills, shift) VALUES
  ('5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'Maria Santos', 'ماريا سانتوس', '+974 5512 1001', 'Team leader',
   ARRAY['res_regular', 'res_move', 'deep_home', 'deep_kitchen', 'off_regular'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "17:00"}'),
  ('5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'Joy Mendoza', 'جوي مندوزا', '+974 5512 1002', 'Cleaner',
   ARRAY['res_regular', 'deep_home', 'deep_bath', 'off_regular'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "17:00"}'),
  ('5a1d0000-0000-4000-8002-000000000003', '5a1d0000-0000-4000-8000-000000000001', 'Grace Wanjiru', 'غريس وانجيرو', '+974 5512 1003', 'Cleaner',
   ARRAY['res_regular', 'res_move', 'off_regular', 'off_deep'], '{"days": ["sun", "mon", "tue", "wed", "thu"], "from": "12:00", "to": "20:00"}')
ON CONFLICT (id) DO NOTHING;

-- Services at each company's own prices. Sidra: four live services, a new one waiting for Cleany's approval
-- (sofa cleaning) and a new name waiting on a live one (move-out cleaning). Najma: two live services.
INSERT INTO company_services (id, company_id, category_key, type_key, name_en, name_ar, description_en, description_ar, price_type, price, min_hours, sort_order,
                              review_status, pending_changes, submitted_at, reviewed_at, updated_by_type) VALUES
  ('5a1d0000-0000-4000-8003-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'residential_cleaning', 'res_regular', 'Regular home cleaning', 'تنظيف منزلي دوري',
   'Weekly or one-off cleaning of every room, kitchen and bathroom.', 'تنظيف أسبوعي أو لمرة واحدة لكل الغرف والمطبخ والحمامات.', 'hourly', 37, 2, 10,
   'approved', NULL, now() - interval '67 days', now() - interval '66 days', 'company_user'),
  ('5a1d0000-0000-4000-8003-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'deep_cleaning', 'deep_home', 'Deep cleaning', 'التنظيف العميق',
   'Top-to-bottom cleaning, inside cupboards, appliances and tiles.', 'تنظيف شامل من الأعلى إلى الأسفل، داخل الخزائن والأجهزة والبلاط.', 'hourly', 51, 3, 20,
   'approved', NULL, now() - interval '67 days', now() - interval '66 days', 'company_user'),
  ('5a1d0000-0000-4000-8003-000000000003', '5a1d0000-0000-4000-8000-000000000001', 'residential_cleaning', 'res_move', 'Move-in / move-out cleaning', 'تنظيف الانتقال',
   'An empty home made ready to hand over or move into.', 'تجهيز منزل فارغ للتسليم أو للسكن.', 'hourly', 53, 4, 30,
   'approved', '{"nameEn": "Move-in / move-out deep clean", "nameAr": "تنظيف عميق عند الانتقال", "descriptionEn": "An empty home deep-cleaned, ready to hand over or move into: inside cupboards, appliances, windows and balconies.", "descriptionAr": "تنظيف عميق لمنزل فارغ جاهز للتسليم أو للسكن: داخل الخزائن والأجهزة والنوافذ والشرفات."}',
   now() - interval '1 day', now() - interval '66 days', 'company_user'),
  ('5a1d0000-0000-4000-8003-000000000004', '5a1d0000-0000-4000-8000-000000000001', 'office_cleaning', 'off_regular', 'Office cleaning', 'تنظيف المكاتب',
   'Desks, floors, kitchens and washrooms, before or after working hours.', 'المكاتب والأرضيات والمطابخ ودورات المياه قبل الدوام أو بعده.', 'hourly', 43, 2, 40,
   'approved', NULL, now() - interval '67 days', now() - interval '66 days', 'company_user'),
  ('5a1d0000-0000-4000-8003-000000000006', '5a1d0000-0000-4000-8000-000000000001', 'deep_cleaning', 'deep_upholstery', 'Sofa and carpet cleaning', 'تنظيف الكنب والسجاد',
   'Sofas, mattresses and carpets shampooed and dried on the spot.', 'غسيل الكنب والمراتب والسجاد بالشامبو وتجفيفها في المكان.', 'from', 150, NULL, 50,
   'pending', NULL, now() - interval '3 hours', NULL, 'company_user'),
  ('5a1d0000-0000-4000-8003-000000000005', '5a1d0000-0000-4000-8000-000000000003', 'residential_cleaning', 'res_regular', 'Regular home cleaning', 'تنظيف منزلي دوري',
   '', '', 'hourly', 35, 2, 10, 'approved', NULL, now() - interval '28 days', now() - interval '28 days', 'admin'),
  ('5a1d0000-0000-4000-8003-000000000007', '5a1d0000-0000-4000-8000-000000000003', 'deep_cleaning', 'deep_home', 'Deep home cleaning', 'تنظيف منزلي عميق',
   '', '', 'hourly', 50, 3, 20, 'approved', NULL, now() - interval '28 days', now() - interval '28 days', 'admin')
ON CONFLICT (id) DO NOTHING;

-- (only while it's still the default, so running the sample data again keeps a price changed since)
UPDATE companies SET materials_per_hour = 12 WHERE id = '5a1d0000-0000-4000-8000-000000000001' AND materials_per_hour = 10;

-- Wallets: money comes into the main wallet and is moved to the categories the company works in; each order's
-- fee comes from its category. Sidra: two deposits moved to Residential and Deep cleaning, order fees, a third
-- transfer waiting for Cleany to check, and nothing in Office cleaning (so its office service doesn't show).
-- Najma: its activation deposit, moved to its two categories. (Past orders carry their reference in the note.)
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, category_key, move_id, order_total, pct, reference, note, created_by_type, created_by, decided_at, created_at) VALUES
  ('5a1d0000-0000-4000-8004-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00001', 'deposit', 'bank_transfer', 500.00, 'successful', NULL, NULL, NULL, NULL, 'FT-26-104411', 'Activation amount', 'company_user', '5a1d0000-0000-4000-8001-000000000001', now() - interval '69 days', now() - interval '70 days'),
  ('5a1d0000-0000-4000-8004-000000000011', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00002', 'move', 'wallet', -300.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000001', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '68 days'),
  ('5a1d0000-0000-4000-8004-000000000012', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00003', 'move', 'wallet', 300.00, 'successful', 'residential_cleaning', '5a1d0000-0000-4000-8005-000000000001', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '68 days'),
  ('5a1d0000-0000-4000-8004-000000000013', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00004', 'move', 'wallet', -200.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000002', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '68 days'),
  ('5a1d0000-0000-4000-8004-000000000014', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00005', 'move', 'wallet', 200.00, 'successful', 'deep_cleaning', '5a1d0000-0000-4000-8005-000000000002', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '68 days'),
  ('5a1d0000-0000-4000-8004-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00006', 'order_fee', 'wallet', -27.00, 'successful', 'residential_cleaning', NULL, 180.00, 15, NULL, 'CLN-39532 · Regular home cleaning', 'system', NULL, NULL, now() - interval '52 days'),
  ('5a1d0000-0000-4000-8004-000000000003', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00007', 'order_fee', 'wallet', -91.50, 'successful', 'deep_cleaning', NULL, 610.00, 15, NULL, 'CLN-39335 · Deep cleaning', 'system', NULL, NULL, now() - interval '41 days'),
  ('5a1d0000-0000-4000-8004-000000000004', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00008', 'deposit', 'bank_transfer', 500.00, 'successful', NULL, NULL, NULL, NULL, 'FT-26-112907', NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', now() - interval '20 days', now() - interval '21 days'),
  ('5a1d0000-0000-4000-8004-000000000015', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00009', 'move', 'wallet', -200.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000003', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '20 days'),
  ('5a1d0000-0000-4000-8004-000000000016', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00010', 'move', 'wallet', 200.00, 'successful', 'deep_cleaning', '5a1d0000-0000-4000-8005-000000000003', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '20 days'),
  ('5a1d0000-0000-4000-8004-000000000017', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00011', 'move', 'wallet', -150.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000004', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '20 days'),
  ('5a1d0000-0000-4000-8004-000000000018', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00012', 'move', 'wallet', 150.00, 'successful', 'residential_cleaning', '5a1d0000-0000-4000-8005-000000000004', NULL, NULL, NULL, NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '20 days'),
  ('5a1d0000-0000-4000-8004-000000000005', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00013', 'order_fee', 'wallet', -67.08, 'successful', 'deep_cleaning', NULL, 447.20, 15, NULL, 'CLN-40232 · Deep cleaning', 'system', NULL, NULL, now() - interval '3 days'),
  ('5a1d0000-0000-4000-8004-000000000006', '5a1d0000-0000-4000-8000-000000000001', 'TX-2026-00014', 'deposit', 'bank_transfer', 200.00, 'pending', NULL, NULL, NULL, NULL, 'FT-26-118233', NULL, 'company_user', '5a1d0000-0000-4000-8001-000000000001', NULL, now() - interval '5 hours'),
  ('5a1d0000-0000-4000-8004-000000000007', '5a1d0000-0000-4000-8000-000000000003', 'TX-2026-00015', 'deposit', 'bank_transfer', 750.00, 'successful', NULL, NULL, NULL, NULL, 'FT-26-109876', 'Activation amount', 'admin', NULL, now() - interval '29 days', now() - interval '30 days'),
  ('5a1d0000-0000-4000-8004-000000000019', '5a1d0000-0000-4000-8000-000000000003', 'TX-2026-00016', 'move', 'wallet', -500.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000005', NULL, NULL, NULL, 'Moved by Cleany for the company', 'admin', NULL, NULL, now() - interval '29 days'),
  ('5a1d0000-0000-4000-8004-000000000020', '5a1d0000-0000-4000-8000-000000000003', 'TX-2026-00017', 'move', 'wallet', 500.00, 'successful', 'residential_cleaning', '5a1d0000-0000-4000-8005-000000000005', NULL, NULL, NULL, 'Moved by Cleany for the company', 'admin', NULL, NULL, now() - interval '29 days'),
  ('5a1d0000-0000-4000-8004-000000000021', '5a1d0000-0000-4000-8000-000000000003', 'TX-2026-00018', 'move', 'wallet', -250.00, 'successful', NULL, '5a1d0000-0000-4000-8005-000000000006', NULL, NULL, NULL, 'Moved by Cleany for the company', 'admin', NULL, NULL, now() - interval '29 days'),
  ('5a1d0000-0000-4000-8004-000000000022', '5a1d0000-0000-4000-8000-000000000003', 'TX-2026-00019', 'move', 'wallet', 250.00, 'successful', 'deep_cleaning', '5a1d0000-0000-4000-8005-000000000006', NULL, NULL, NULL, 'Moved by Cleany for the company', 'admin', NULL, NULL, now() - interval '29 days')
ON CONFLICT (id) DO NOTHING;

SELECT setval('wallet_tx_ref_seq', GREATEST((SELECT last_value FROM wallet_tx_ref_seq), 19));

-- A few notices in Sidra's inbox
INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT '5a1d0000-0000-4000-8000-000000000001', v.kind, v.title_en, v.title_ar, v.body_en, v.body_ar, v.data::jsonb, now() - v.ago::interval
FROM (VALUES
  ('transfer_received', 'Transfer received for checking', 'استلمنا التحويل للمراجعة', 'QAR 200.00 · FT-26-118233. We''ll add it to your wallet once it reaches our account.', '200.00 ر.ق · FT-26-118233. سنضيفه إلى محفظتك عند وصوله إلى حسابنا.', '{"ref": "TX-2026-00014"}', '5 hours'),
  ('order_charged', 'Order fee taken', 'تم خصم رسوم الطلب', 'CLN-40232 · Deep cleaning · 15% of QAR 447.20: QAR 67.08.', 'CLN-40232 · التنظيف العميق · 15% من 447.20 ر.ق: 67.08 ر.ق.', '{"ref": "TX-2026-00013"}', '3 days')
) AS v (kind, title_en, title_ar, body_en, body_ar, data, ago)
WHERE NOT EXISTS (SELECT 1 FROM company_notices n WHERE n.company_id = '5a1d0000-0000-4000-8000-000000000001');
