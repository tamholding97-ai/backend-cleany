-- Cleany Mart's test data, for the test server (staging) and local testing: npm run db:seed:mart, after the sample
-- data (npm run db:seed:demo). Never on the live site: database/scripts/db.mjs refuses it with NODE_ENV=production
-- unless the database is the test server's (cleany_staging), and it needs the sample companies. It isn't part of
-- db:seed:demo, so the CI tests never see it.
--
-- Run it again to start it over: the test orders, returns, card money, complaint and notices come back with fresh dates
-- and their same numbers, whatever was done with them since (what the testers did to them goes: their returns, photos,
-- wallet rows and notices); the test products' stock and the accounts' passwords (cleany123) go back too. Everything
-- else on the server stays as it is.
--
-- What's in it (every password: cleany123):
--   Shops     Sidra Mart (sample data) gets a second branch, Al Wakrah; Najma Home Services runs a second live shop,
--             Najma Store (Al Waab, 12%, deliveries in a time window only, its products reviewed by Cleany first).
--   Logins    Sidra, the six roles: ops@sidra.qa (owner) and desk@sidra.qa (manager) from the sample data,
--             branch@sidra.qa (branch manager, Al Wakrah), products@sidra.qa, orders@sidra.qa, accounts@sidra.qa.
--             Najma: ops@najma.qa (owner).
--   Drivers   E1001 Maria and E1002 Joy (Sidra, sample data), E1101 Yusuf (Sidra, Al Wakrah: his licence expires in 12
--             days), E1102 Ibrahim (Najma).
--   Customers demo@cleany.qa (Mariam, sample data), demo2@cleany.qa (Noor, Al Wakrah), demo3@cleany.qa (Ahmed, Al Waab).
--   Products  Floor Cleaner in three sizes (1 L, 2 L, 5 L), Glass Cleaner on Buy 2 get 1 free, Microfibre Cloths running
--             low, Oven Degreaser out of stock (with a safety warning and its SDS), Bleach hidden by Cleany; Najma Store:
--             one product waiting for Cleany's review, one turned down.
--   Orders    Sidra Mart: new; preparing; ready with no driver; Maria's to pick up; on the way with Joy (her positions;
--             at the door, asking to deliver without the photo); on the way with Maria and late; failed (back at the
--             shop); delivered yesterday (cash, a complaint about it); paid by card two days ago; rejected by the shop;
--             cancelled by the customer; four delivered with a return each: new, accepted (Maria collects it), taken to
--             Cleany, refunded; Al Wakrah: new, Yusuf's to pick up, delivered with the cash not collected; two older
--             card sales (one paid out to Sidra, one owed now). Najma Store: new, delivered.
--   Also      Sidra's CR certificate expires in 20 days, its trade licence (TL-48213) in 12 with the renewal waiting for
--             Cleany's team; Najma's trade licence has no date yet. Unread notices for both companies, the drivers and
--             the customers. The Dashboard API's jobs add the rest: the documents' and Yusuf's licence reminders (within
--             the hour) and the late orders' alerts (within 5 minutes).

-- ---------------------------------------------------------------- helpers
-- Qatar time: day d from today (0 = today) at hh:mm
CREATE OR REPLACE FUNCTION pg_temp.qa(d int, t text) RETURNS timestamptz AS $$
  SELECT (((now() AT TIME ZONE 'Asia/Qatar')::date + d) + t::time) AT TIME ZONE 'Asia/Qatar'
$$ LANGUAGE sql STABLE;
-- The n-th delivery window (10 AM–2 PM, 2–6 PM, 6–10 PM) that starts after now (0: the next one): when it starts
CREATE OR REPLACE FUNCTION pg_temp.win(n int) RETURNS timestamptz AS $$
  SELECT w FROM (SELECT pg_temp.qa(d, h) AS w FROM generate_series(0, 3) AS d, unnest(ARRAY['10:00', '14:00', '18:00']) AS h) x
   WHERE w > now() ORDER BY w OFFSET n LIMIT 1
$$ LANGUAGE sql STABLE;
-- A window's day and slot (w10, w14, w18)
CREATE OR REPLACE FUNCTION pg_temp.wday(t timestamptz) RETURNS date AS $$ SELECT (t AT TIME ZONE 'Asia/Qatar')::date $$ LANGUAGE sql STABLE;
CREATE OR REPLACE FUNCTION pg_temp.wslot(t timestamptz) RETURNS text AS $$ SELECT 'w' || to_char(t AT TIME ZONE 'Asia/Qatar', 'FMHH24') $$ LANGUAGE sql STABLE;
-- A delivery's time as the notices write it: "Thu 26 Nov, 2 PM–6 PM" / "الخميس، 26 نوفمبر، 2 م–6 م" (a window);
-- "As soon as possible (35–50 min)" / "في أقرب وقت (35–50 دقيقة)" (now)
CREATE OR REPLACE FUNCTION pg_temp.when_text(dtype text, day date, slot text, eta_min int, eta_max int, lang text) RETURNS text AS $$
  SELECT CASE
    WHEN dtype = 'now' AND lang = 'en' THEN 'As soon as possible (' || eta_min || '–' || eta_max || ' min)'
    WHEN dtype = 'now' THEN 'في أقرب وقت (' || eta_min || '–' || eta_max || ' دقيقة)'
    WHEN lang = 'en' THEN to_char(day, 'Dy FMDD Mon') || ', ' || CASE slot WHEN 'w10' THEN '10 AM–2 PM' WHEN 'w14' THEN '2 PM–6 PM' ELSE '6 PM–10 PM' END
    ELSE (ARRAY['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'])[extract(dow FROM day)::int + 1] || '، '
         || to_char(day, 'FMDD') || ' '
         || (ARRAY['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'])[extract(month FROM day)::int]
         || '، ' || CASE slot WHEN 'w10' THEN '10 ص–2 م' WHEN 'w14' THEN '2 م–6 م' ELSE '6 م–10 م' END
  END
$$ LANGUAGE sql IMMUTABLE;
-- Km between two points (as the crow flies, as @cleany/rules/shop distanceKm)
CREATE OR REPLACE FUNCTION pg_temp.km(a_lat float8, a_lng float8, b_lat float8, b_lng float8) RETURNS numeric AS $$
  SELECT round((6371 * 2 * asin(sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
                                     + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))))::numeric, 2)
$$ LANGUAGE sql IMMUTABLE;
-- A wallet row's reference (TX-2026-00041), as the server makes it
CREATE OR REPLACE FUNCTION pg_temp.tx_ref() RETURNS text AS $$
  SELECT 'TX-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('wallet_tx_ref_seq')::text, 5, '0')
$$ LANGUAGE sql VOLATILE;
-- This file's ids: 5a1d0000-0000-4000-83xx-<n>
CREATE OR REPLACE FUNCTION pg_temp.mid(prefix text, n int) RETURNS uuid AS $$
  SELECT ('5a1d0000-0000-4000-' || prefix || '-' || lpad(n::text, 12, '0'))::uuid
$$ LANGUAGE sql IMMUTABLE;

-- ---------------------------------------------------------------- start over
-- The numbers the test orders, returns, wallet rows and complaint had (they come back with them)
DROP TABLE IF EXISTS pg_temp.mt_ref;
CREATE TEMP TABLE mt_ref AS
  SELECT id, ref FROM shop_orders WHERE id::text LIKE '5a1d0000-0000-4000-8301-%'
  UNION ALL SELECT id, ref FROM shop_returns WHERE id::text LIKE '5a1d0000-0000-4000-8302-%'
  UNION ALL SELECT id, ref FROM wallet_tx WHERE id::text LIKE '5a1d0000-0000-4000-8303-%'
  UNION ALL SELECT id, ref FROM support_requests WHERE id::text LIKE '5a1d0000-0000-4000-8305-%';

-- Everything hanging off them: wallet rows (refunds first), photos, notices, positions; then the orders themselves
-- (their lines, timelines, card payments and refunds, requests to deliver without the photo and returns go with them)
DELETE FROM wallet_tx WHERE refund_of IS NOT NULL
   AND (id::text LIKE '5a1d0000-0000-4000-8303-%' OR shop_order_id::text LIKE '5a1d0000-0000-4000-8301-%');
DELETE FROM wallet_tx WHERE id::text LIKE '5a1d0000-0000-4000-8303-%' OR shop_order_id::text LIKE '5a1d0000-0000-4000-8301-%';
DELETE FROM attachments
 WHERE (owner_type = 'shop_order' AND owner_id::text LIKE '5a1d0000-0000-4000-8301-%')
    OR (owner_type = 'shop_return' AND owner_id IN (SELECT id FROM shop_returns WHERE order_id::text LIKE '5a1d0000-0000-4000-8301-%'))
    OR (owner_type = 'support_request' AND owner_id::text LIKE '5a1d0000-0000-4000-8305-%');
DELETE FROM company_notices WHERE id::text LIKE '5a1d0000-0000-4000-8304-%' OR data->>'shopOrderId' LIKE '5a1d0000-0000-4000-8301-%';
DELETE FROM staff_notices WHERE id::text LIKE '5a1d0000-0000-4000-8313-%' OR data->>'shopOrderId' LIKE '5a1d0000-0000-4000-8301-%';
DELETE FROM notifications
 WHERE id::text LIKE '5a1d0000-0000-4000-8315-%' OR data->>'shopOrderId' LIKE '5a1d0000-0000-4000-8301-%'
    OR data->>'supportRequestId' LIKE '5a1d0000-0000-4000-8305-%';
DELETE FROM shop_driver_positions p
 WHERE EXISTS (SELECT 1 FROM unnest(p.order_ids) AS o(id) WHERE o.id::text LIKE '5a1d0000-0000-4000-8301-%');
DELETE FROM support_requests WHERE id::text LIKE '5a1d0000-0000-4000-8305-%';
DELETE FROM shop_orders WHERE id::text LIKE '5a1d0000-0000-4000-8301-%';
-- The documents' and Yusuf's licence reminders: the job sends them again for the new dates
DELETE FROM company_notices
 WHERE company_id IN ('5a1d0000-0000-4000-8000-000000000001', '5a1d0000-0000-4000-8000-000000000003')
   AND ((kind LIKE 'document_%' AND data->>'documentId' IN ('5a1d0000-0000-4000-8007-000000000001', '5a1d0000-0000-4000-8310-000000000001', '5a1d0000-0000-4000-8310-000000000003'))
     OR (kind LIKE 'driver_licence_%' AND data->>'staffId' = '5a1d0000-0000-4000-8309-000000000001'));
DELETE FROM expiry_reminders
 WHERE subject_id IN ('5a1d0000-0000-4000-8007-000000000001', '5a1d0000-0000-4000-8310-000000000001', '5a1d0000-0000-4000-8310-000000000003',
                      '5a1d0000-0000-4000-8309-000000000001');

-- ---------------------------------------------------------------- customers
INSERT INTO members (id, name, email, phone, status, source, password_hash, password_changed_at, email_verified_at, phone_verified_at, created_at)
SELECT v.id::uuid, v.name, v.email, v.phone, 'active', 'mobile_app', '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now(), now(), now(), now() - v.ago::interval
  FROM (VALUES ('5a1d0000-0000-4000-8314-000000000001', 'Noor Hassan', 'demo2@cleany.qa', '+97455123461', '25 days'),
               ('5a1d0000-0000-4000-8314-000000000002', 'Ahmed Karim', 'demo3@cleany.qa', '+97455123462', '60 days')) AS v(id, name, email, phone, ago)
 WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id <> v.id::uuid AND m.status <> 'deleted'
                      AND (lower(m.email) = v.email OR regexp_replace(m.phone, '[^0-9+]', '', 'g') = v.phone))
ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, status = 'active';

INSERT INTO customer_addresses (id, member_id, label, kind, property_type, area_key, zone, street, building, building_name, unit, floor, lat, lng, access_notes, is_default)
SELECT v.id::uuid, v.member::uuid, 'Home', 'home', v.ptype, v.area, v.zone, v.street, v.building, v.bname, v.unit, v.floor, v.lat, v.lng, v.notes, true
  FROM (VALUES ('5a1d0000-0000-4000-8314-000000000101', '5a1d0000-0000-4000-8314-000000000001', 'villa', 'al_wakrah', '90', 'Al Wakrah Main Street', '21', '', '', '', 25.172000, 51.603000, 'Blue gate next to the pharmacy'),
               ('5a1d0000-0000-4000-8314-000000000102', '5a1d0000-0000-4000-8314-000000000002', 'apartment', 'al_waab', '55', 'Al Waab Street', '8', 'Al Waab Residence', '12', '2', 25.265000, 51.444000, '')
       ) AS v(id, member, ptype, area, zone, street, building, bname, unit, floor, lat, lng, notes)
 WHERE EXISTS (SELECT 1 FROM members m WHERE m.id = v.member::uuid) AND EXISTS (SELECT 1 FROM service_areas a WHERE a.key = v.area)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- Najma Store, and the branches
INSERT INTO shop_stores (key, company_id, name_en, name_ar, tagline_en, tagline_ar, promo_en, promo_ar, tags_en, tags_ar, eta_min, eta_max, min_order, commission_pct,
                         opens_at, closes_at, sort_order, settings, status, status_at, review_products, big_brand)
VALUES ('najma-store', '5a1d0000-0000-4000-8000-000000000003', 'Najma Store', 'متجر نجمة', 'Home cleaning essentials', 'أساسيات تنظيف المنزل', 'Free delivery over QAR 80', 'توصيل مجاني فوق 80 ر.ق',
        ARRAY['Cleaning', 'Laundry'], ARRAY['تنظيف', 'غسيل'], 45, 60, 25, 12, '08:00', '21:00', 20,
        '{"fee": 10, "fee_base_km": 3, "fee_per_km": 0, "deliver_now": false, "free_over": 80, "free_all": false, "standard_days": 2, "max_per_product": 10, "capacity": 0, "closed_days": [], "return_days": 7}'::jsonb,
        'active', now(), true, false)
ON CONFLICT (key) DO UPDATE SET company_id = EXCLUDED.company_id, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, tagline_en = EXCLUDED.tagline_en,
       tagline_ar = EXCLUDED.tagline_ar, promo_en = EXCLUDED.promo_en, promo_ar = EXCLUDED.promo_ar, tags_en = EXCLUDED.tags_en, tags_ar = EXCLUDED.tags_ar,
       eta_min = EXCLUDED.eta_min, eta_max = EXCLUDED.eta_max, min_order = EXCLUDED.min_order, commission_pct = EXCLUDED.commission_pct,
       opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at, settings = EXCLUDED.settings, review_products = true, status_reason = '',
       status_at = CASE WHEN shop_stores.status = 'active' AND shop_stores.deleted_at IS NULL THEN shop_stores.status_at ELSE now() END,
       status = 'active', deleted_at = NULL;

-- Sidra Mart's second branch (Al Wakrah: large orders from 20 items take 15 minutes more) and Najma Store's only one
INSERT INTO shop_branches (id, store_key, name_en, name_ar, area_key, address, lat, lng, phone, opens_at, closes_at, prep_minutes, is_main, sort_order, is_active,
                           radius_km, large_from_items, large_extra_minutes)
SELECT v.id::uuid, v.store, v.name_en, v.name_ar, v.area, v.address, v.lat, v.lng, v.phone, v.opens::time, v.closes::time, v.prep,
       v.main AND NOT EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = v.store AND b.is_main AND b.deleted_at IS NULL AND b.id <> v.id::uuid),
       v.sort, true, v.radius, v.large_from, v.large_extra
  FROM (VALUES ('5a1d0000-0000-4000-8307-000000000001', 'sidra-mart', 'Al Wakrah', 'الوكرة', 'al_wakrah', 'Sample address, Al Wakrah Main Street', 25.165900, 51.597600,
                '+97444005678', '08:00', '22:00', 25, false, 2, 12.0, 20, 15),
               ('5a1d0000-0000-4000-8307-000000000002', 'najma-store', 'Al Waab', 'الوعب', 'al_waab', 'Sample address, Al Waab Street', 25.261500, 51.456300,
                '+97444009876', '08:00', '21:00', 30, true, 1, 12.0, NULL, NULL)
       ) AS v(id, store, name_en, name_ar, area, address, lat, lng, phone, opens, closes, prep, main, sort, radius, large_from, large_extra)
ON CONFLICT (id) DO UPDATE SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, area_key = EXCLUDED.area_key, address = EXCLUDED.address, lat = EXCLUDED.lat,
       lng = EXCLUDED.lng, phone = EXCLUDED.phone, opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at, prep_minutes = EXCLUDED.prep_minutes,
       is_active = true, deleted_at = NULL, radius_km = EXCLUDED.radius_km, zones = '{}', large_from_items = EXCLUDED.large_from_items,
       large_extra_minutes = EXCLUDED.large_extra_minutes;

-- ---------------------------------------------------------------- logins (company dashboard and the Team app's admins)
INSERT INTO company_users (id, company_id, email, name, name_ar, phone, role, branch_ids, status, password_hash, password_changed_at, email_verified_at, lang, created_at)
SELECT v.id::uuid, v.company::uuid, v.email, v.name, v.name_ar, v.phone, v.role, v.branches::uuid[], 'active', '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby',
       now(), now(), 'en', now() - interval '30 days'
  FROM (VALUES
    ('5a1d0000-0000-4000-8308-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'branch@sidra.qa', 'Khalid Al Marri', 'خالد المري', '+974 5512 3201', 'branch_manager', '{5a1d0000-0000-4000-8307-000000000001}'),
    ('5a1d0000-0000-4000-8308-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'products@sidra.qa', 'Aisha Rahman', 'عائشة رحمن', '+974 5512 3202', 'products', '{}'),
    ('5a1d0000-0000-4000-8308-000000000003', '5a1d0000-0000-4000-8000-000000000001', 'orders@sidra.qa', 'Omar Saleh', 'عمر صالح', '+974 5512 3203', 'orders', '{}'),
    ('5a1d0000-0000-4000-8308-000000000004', '5a1d0000-0000-4000-8000-000000000001', 'accounts@sidra.qa', 'Fatima Noor', 'فاطمة نور', '+974 5512 3204', 'accounts', '{}'),
    ('5a1d0000-0000-4000-8308-000000000005', '5a1d0000-0000-4000-8000-000000000003', 'ops@najma.qa', 'Mona Al Thani', 'منى آل ثاني', '+974 5512 3205', 'owner', '{}')
  ) AS v(id, company, email, name, name_ar, phone, role, branches)
 WHERE NOT EXISTS (SELECT 1 FROM company_users u WHERE lower(u.email) = v.email AND u.status <> 'removed' AND u.id <> v.id::uuid)
ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, role = EXCLUDED.role, branch_ids = EXCLUDED.branch_ids, status = 'active',
       password_hash = EXCLUDED.password_hash, failed_logins = 0, locked_until = NULL, email_verified_at = COALESCE(company_users.email_verified_at, now());
-- Sidra's two sample logins (ops@, desk@) get their password back too
UPDATE company_users SET status = 'active', password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', failed_logins = 0, locked_until = NULL
 WHERE id IN ('5a1d0000-0000-4000-8001-000000000001', '5a1d0000-0000-4000-8001-000000000002') AND email IN ('ops@sidra.qa', 'desk@sidra.qa');

-- ---------------------------------------------------------------- drivers (Team app sign-ins E1101, E1102)
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, job_title_ar, shift, is_driver, vehicle, plate, licence_no, licence_expiry, driver_branch_ids,
                           available, available_at, login_id, login_enabled, password_hash, status)
SELECT v.id::uuid, v.company::uuid, v.name, v.name_ar, v.phone, 'Driver', 'سائق', '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "20:00"}'::jsonb,
       true, v.vehicle, v.plate, v.licence, v.expiry, v.branches::uuid[], true, now(),
       CASE WHEN NOT EXISTS (SELECT 1 FROM company_staff o WHERE o.login_id = v.login AND o.id <> v.id::uuid) THEN v.login END,
       true, '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', 'active'
  FROM (VALUES
    ('5a1d0000-0000-4000-8309-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'Yusuf Ahmed', 'يوسف أحمد', '+974 5512 3101', 'van', '456789', 'QL-31877',
     (now() AT TIME ZONE 'Asia/Qatar')::date + 12, '{5a1d0000-0000-4000-8307-000000000001}', 'E1101'),
    ('5a1d0000-0000-4000-8309-000000000002', '5a1d0000-0000-4000-8000-000000000003', 'Ibrahim Musa', 'إبراهيم موسى', '+974 5512 3102', 'car', '778899', 'QL-33019',
     '2028-05-31'::date, '{}', 'E1102')
  ) AS v(id, company, name, name_ar, phone, vehicle, plate, licence, expiry, branches, login)
ON CONFLICT (id) DO UPDATE SET status = 'active', is_driver = true, vehicle = EXCLUDED.vehicle, plate = EXCLUDED.plate, licence_no = EXCLUDED.licence_no,
       licence_expiry = EXCLUDED.licence_expiry, driver_branch_ids = EXCLUDED.driver_branch_ids, available = true,
       login_id = COALESCE(company_staff.login_id, EXCLUDED.login_id), login_enabled = true, password_hash = EXCLUDED.password_hash, failed_logins = 0, locked_until = NULL;
SELECT setval('staff_login_seq', GREATEST((SELECT last_value FROM staff_login_seq), 1102));
-- Maria and Joy's passwords back too (006 does it when the sample data loads)
UPDATE company_staff SET login_enabled = true, password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', failed_logins = 0, locked_until = NULL
 WHERE id IN ('5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000002') AND login_id IS NOT NULL;
UPDATE members SET password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', status = 'active'
 WHERE id = '5a1d0000-0000-4000-8201-000000000001' AND email = 'demo@cleany.qa';

-- ---------------------------------------------------------------- products
-- Najma Store's categories
INSERT INTO shop_categories (store_key, key, name_en, name_ar, desc_en, desc_ar, icon, tint, sort_order)
VALUES ('najma-store', 'surfaces', 'Surfaces & Floors', 'الأسطح والأرضيات', 'Sprays and floor cleaners.', 'بخاخات ومنظفات أرضيات.', 'spray', '#3e7c6b', 1),
       ('najma-store', 'laundry', 'Laundry', 'الغسيل', 'Softeners and stain removers.', 'منعّمات ومزيلات بقع.', 'shirt', '#4a6fa5', 2),
       ('najma-store', 'bathroom', 'Bathroom', 'الحمام', 'Gels and drain cleaners.', 'جل ومنظفات مجاري.', 'bath', '#2f7f9e', 3)
ON CONFLICT (store_key, key) DO UPDATE SET deleted_at = NULL, is_active = true;

-- Sidra Mart's 2 L floor cleaner (sample data) is the first of its sizes
UPDATE shop_products SET group_id = id
 WHERE store_key = 'sidra-mart' AND name_en = 'Floor Cleaner, Pine' AND size_en = '2 L' AND group_id IS NULL
   AND id NOT IN (SELECT pg_temp.mid('8306', n) FROM generate_series(1, 6) AS n);

INSERT INTO shop_products (id, store_key, category_key, name_en, name_ar, size_en, size_ar, price, stock, low_stock, desc_en, desc_ar, search_words, sort_order, group_id,
                           sku, barcode, brand_en, brand_ar, unit, warning_en, warning_ar, sds_url, max_per_order, review_status, review_note, cleany_hidden, hidden_note,
                           offer_buy, offer_get, offer_from, offer_to, is_active)
SELECT pg_temp.mid('8306', v.n), v.store, v.cat, v.name_en, v.name_ar, v.size_en, v.size_ar, v.price, 0, v.low, v.desc_en, v.desc_ar, v.words, v.sort,
       CASE WHEN v.sized THEN (SELECT COALESCE(p.group_id, p.id) FROM shop_products p
                                WHERE p.store_key = 'sidra-mart' AND p.name_en = 'Floor Cleaner, Pine' AND p.size_en = '2 L' AND p.deleted_at IS NULL
                                ORDER BY p.created_at LIMIT 1) END,
       v.sku, v.barcode, v.brand_en, v.brand_ar, v.unit, v.warn_en, v.warn_ar, v.sds, v.max_qty, v.review, v.review_note, v.hidden, v.hidden_note,
       v.buy, v.get, CASE WHEN v.buy IS NOT NULL THEN (now() AT TIME ZONE 'Asia/Qatar')::date - 3 END, CASE WHEN v.buy IS NOT NULL THEN (now() AT TIME ZONE 'Asia/Qatar')::date + 14 END,
       true
  FROM (VALUES
    -- Sidra Mart
    (1, 'sidra-mart', 'cleaning_solutions', 'Floor Cleaner, Pine', 'منظف الأرضيات، صنوبر', '1 L', '1 لتر', 9.00, 5, 'Fresh pine floor cleaner, the small bottle.', 'منظف أرضيات بعطر الصنوبر، العبوة الصغيرة.',
     'floor pine أرضيات', 6, true, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', false, '', NULL::int, NULL::int),
    (2, 'sidra-mart', 'cleaning_solutions', 'Floor Cleaner, Pine', 'منظف الأرضيات، صنوبر', '5 L', '5 لتر', 35.00, 5, 'Fresh pine floor cleaner, the family size.', 'منظف أرضيات بعطر الصنوبر، الحجم العائلي.',
     'floor pine أرضيات', 7, true, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', false, '', NULL, NULL),
    (3, 'sidra-mart', 'cleaning_solutions', 'Glass Cleaner Spray', 'بخاخ منظف الزجاج', '750 ml', '750 مل', 13.00, 5, 'Streak-free shine on glass and mirrors.', 'لمعان بلا آثار على الزجاج والمرايا.',
     'glass window mirror زجاج', 8, false, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', false, '', 2, 1),
    (4, 'sidra-mart', 'cleaning_tools', 'Microfibre Cloths ×5', 'مناشف مايكروفايبر ×5', '5 pieces', '5 قطع', 15.00, 10, 'Soft cloths for dusting and polishing.', 'مناشف ناعمة لإزالة الغبار والتلميع.',
     'cloth microfibre مناشف', 9, false, '', '', '', '', 'pack', '', '', '', 10, 'approved', '', false, '', NULL, NULL),
    (5, 'sidra-mart', 'kitchen_care', 'Oven Degreaser', 'مزيل دهون الفرن', '500 ml', '500 مل', 24.00, 5, 'Lifts baked-on grease from ovens and grills.', 'يزيل الدهون المتراكمة من الأفران والشوايات.',
     'oven grease فرن دهون', 10, false, 'SM-OVN-500', '2000000000057', 'Sidra Home', 'سدرة هوم', 'bottle',
     'Wear gloves. Keep away from children. Don''t mix with bleach.', 'ارتدِ القفازات. يُحفظ بعيدًا عن متناول الأطفال. لا تخلطه مع المبيّض.',
     'https://example.com/sds/oven-degreaser.pdf', 3, 'approved', '', false, '', NULL, NULL),
    (6, 'sidra-mart', 'bathroom_care', 'Bleach, Original', 'مبيّض، أصلي', '2 L', '2 لتر', 8.00, 5, 'Bleach for whites and bathrooms.', 'مبيّض للملابس البيضاء والحمامات.',
     'bleach clorox مبيض', 11, false, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', true, 'Hidden until the label shows the Arabic safety text.', NULL, NULL),
    -- Najma Store (its products wait for Cleany's review)
    (101, 'najma-store', 'surfaces', 'All-Purpose Cleaner, Lavender', 'منظف متعدد الاستخدامات، لافندر', '750 ml', '750 مل', 14.00, 5, 'For counters, tiles and sinks.', 'للأسطح والبلاط والمغاسل.',
     'all purpose lavender منظف', 1, false, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', false, '', NULL, NULL),
    (102, 'najma-store', 'laundry', 'Fabric Softener, Spring', 'منعّم الأقمشة، نسيم الربيع', '2 L', '2 لتر', 18.00, 5, 'Soft, fresh laundry.', 'غسيل ناعم ومنعش.',
     'softener منعم', 2, false, '', '', '', '', 'bottle', '', '', '', 10, 'approved', '', false, '', NULL, NULL),
    (103, 'najma-store', 'bathroom', 'Grout Cleaning Gel', 'جل تنظيف الفواصل', '500 ml', '500 مل', 22.00, 5, 'Whitens the lines between tiles.', 'يبيّض الفواصل بين البلاط.',
     'grout tiles فواصل', 3, false, '', '', '', '', 'bottle', '', '', '', 10, 'pending', '', false, '', NULL, NULL),
    (104, 'najma-store', 'bathroom', 'Drain Unblocker', 'مسلّك المجاري', '1 L', '1 لتر', 25.00, 5, 'Clears blocked sinks and showers.', 'يفتح انسداد المغاسل والدش.',
     'drain مجاري', 4, false, '', '', '', '', 'bottle', '', '', '', 10, 'rejected', 'Add the safety warning and the safety data sheet (SDS), then send it again.', false, '', NULL, NULL)
  ) AS v(n, store, cat, name_en, name_ar, size_en, size_ar, price, low, desc_en, desc_ar, words, sort, sized, sku, barcode, brand_en, brand_ar, unit, warn_en, warn_ar, sds,
         max_qty, review, review_note, hidden, hidden_note, buy, get)
ON CONFLICT (id) DO UPDATE SET category_key = EXCLUDED.category_key, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, size_en = EXCLUDED.size_en,
       size_ar = EXCLUDED.size_ar, price = EXCLUDED.price, was_price = NULL, low_stock = EXCLUDED.low_stock, group_id = EXCLUDED.group_id, warning_en = EXCLUDED.warning_en,
       warning_ar = EXCLUDED.warning_ar, sds_url = EXCLUDED.sds_url, max_per_order = EXCLUDED.max_per_order, review_status = EXCLUDED.review_status,
       review_note = EXCLUDED.review_note, cleany_hidden = EXCLUDED.cleany_hidden, hidden_note = EXCLUDED.hidden_note, offer_buy = EXCLUDED.offer_buy,
       offer_get = EXCLUDED.offer_get, offer_from = EXCLUDED.offer_from, offer_to = EXCLUDED.offer_to, is_active = true, deleted_at = NULL;

-- The products this file uses, by a short code (the sample data's own by name; a tester's copy with the same name
-- comes after the original)
DROP TABLE IF EXISTS pg_temp.mt_p;
CREATE TEMP TABLE mt_p AS
SELECT DISTINCT ON (v.code) v.code, p.id, p.store_key, p.name_en, p.name_ar, p.size_en, p.size_ar, p.price, p.was_price, p.offer_buy, p.offer_get, p.offer_from, p.offer_to
  FROM (VALUES ('DL', 'Dishwashing Liquid, Lemon', '1.5 L', NULL::int), ('FC2', 'Floor Cleaner, Pine', '2 L', NULL), ('LP', 'Laundry Powder', '3 kg', NULL),
               ('KS', 'Kitchen Sponges ×6', '6 pieces', NULL), ('TR', 'Toilet Rolls ×10', '10 rolls', NULL),
               ('FC1', NULL, NULL, 1), ('FC5', NULL, NULL, 2), ('GC', NULL, NULL, 3), ('MC', NULL, NULL, 4), ('OD', NULL, NULL, 5), ('BL', NULL, NULL, 6),
               ('APC', NULL, NULL, 101), ('FS', NULL, NULL, 102)) AS v(code, name, size, n)
  JOIN shop_products p ON (v.n IS NOT NULL AND p.id = pg_temp.mid('8306', v.n))
                       OR (v.n IS NULL AND p.store_key = 'sidra-mart' AND p.name_en = v.name AND p.size_en = v.size AND p.id::text NOT LIKE '5a1d0000-0000-4000-8306-%')
 ORDER BY v.code, (p.deleted_at IS NULL) DESC, p.created_at;

-- Each branch's stock, back to these numbers every run (the product's stock is its branches' total)
INSERT INTO shop_branch_stock (product_id, branch_id, stock)
SELECT p.id, b.id, CASE WHEN b.is_main THEN v.main ELSE v.wakrah END
  FROM (VALUES ('DL', 90, 30), ('FC2', 40, 20), ('LP', 25, 10), ('KS', 60, 25), ('TR', 50, 20), ('FC1', 30, 15), ('FC5', 12, 6), ('GC', 50, 20), ('MC', 4, 3),
               ('OD', 0, 0), ('BL', 40, 20)) AS v(code, main, wakrah)
  JOIN mt_p p ON p.code = v.code
  JOIN shop_branches b ON b.store_key = 'sidra-mart' AND b.deleted_at IS NULL AND (b.is_main OR b.id = '5a1d0000-0000-4000-8307-000000000001')
UNION ALL
SELECT pg_temp.mid('8306', v.n), '5a1d0000-0000-4000-8307-000000000002', v.stock
  FROM (VALUES (101, 40), (102, 30), (103, 20), (104, 15)) AS v(n, stock)
ON CONFLICT (product_id, branch_id) DO UPDATE SET stock = EXCLUDED.stock;
UPDATE shop_products p SET stock = COALESCE((SELECT sum(s.stock) FROM shop_branch_stock s JOIN shop_branches b ON b.id = s.branch_id AND b.deleted_at IS NULL
                                              WHERE s.product_id = p.id), 0)
 WHERE p.id IN (SELECT id FROM mt_p) OR p.id IN (SELECT pg_temp.mid('8306', n) FROM unnest(ARRAY[103, 104]) AS n);

-- ---------------------------------------------------------------- documents
-- Sidra's CR certificate (sample data) expires in 20 days; its trade licence in 12, the renewed one waiting for Cleany's
-- team; Najma's trade licence has no date yet. The files: the sample PDF. These come back as they were (a renewal the
-- testers approved or rejected too); a document the testers sent themselves stays, and then this one isn't added
-- (one in force, and one renewal, per kind). The renewal first: once approved, it's the licence in force.
INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, storage, storage_key, status, created_at, company_user_id)
SELECT v.id::uuid, 'company', v.company::uuid, v.purpose, v.name, 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', 'active', now() - v.ago::interval, v.by::uuid
  FROM (VALUES ('5a1d0000-0000-4000-8310-000000000002', '5a1d0000-0000-4000-8000-000000000001', 'renew_trade', 'Sidra trade licence 2027.pdf', '1 day', '5a1d0000-0000-4000-8001-000000000001')
       ) AS v(id, company, purpose, name, ago, by)
 WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'company' AND a.owner_id = v.company::uuid AND a.purpose = v.purpose AND a.status = 'active' AND a.id <> v.id::uuid)
ON CONFLICT (id) DO UPDATE SET purpose = EXCLUDED.purpose, status = 'active', removed_at = NULL, removed_by = NULL, created_at = EXCLUDED.created_at;
INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, storage, storage_key, status, created_at, company_user_id)
SELECT v.id::uuid, 'company', v.company::uuid, v.purpose, v.name, 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', 'active', now() - v.ago::interval, NULL
  FROM (VALUES ('5a1d0000-0000-4000-8310-000000000001', '5a1d0000-0000-4000-8000-000000000001', 'doc_trade', 'Sidra trade licence.pdf', '70 days'),
               ('5a1d0000-0000-4000-8310-000000000003', '5a1d0000-0000-4000-8000-000000000003', 'doc_trade', 'Najma trade licence.pdf', '30 days')
       ) AS v(id, company, purpose, name, ago)
 WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'company' AND a.owner_id = v.company::uuid AND a.purpose = v.purpose AND a.status = 'active' AND a.id <> v.id::uuid)
ON CONFLICT (id) DO UPDATE SET purpose = EXCLUDED.purpose, status = 'active', removed_at = NULL, removed_by = NULL;

INSERT INTO company_documents (attachment_id, company_id, kind, expires_on, status, review_note, licence_no, created_at)
SELECT a.id, a.owner_id, v.kind, (now() AT TIME ZONE 'Asia/Qatar')::date + v.days, v.status, '', v.licence, a.created_at
  FROM (VALUES ('5a1d0000-0000-4000-8007-000000000001', 'doc_cr', 'cr', 20, 'approved', NULL),
               ('5a1d0000-0000-4000-8310-000000000001', 'doc_trade', 'trade', 12, 'approved', 'TL-48213'),
               ('5a1d0000-0000-4000-8310-000000000002', 'renew_trade', 'trade', 377, 'pending', 'TL-48213')) AS v(id, purpose, kind, days, status, licence)
  JOIN attachments a ON a.id = v.id::uuid AND a.status = 'active' AND a.purpose = v.purpose
ON CONFLICT (attachment_id) DO UPDATE SET expires_on = EXCLUDED.expires_on, status = EXCLUDED.status, review_note = '', reviewed_by = NULL, reviewed_at = NULL,
       licence_no = EXCLUDED.licence_no, updated_at = now();
DELETE FROM company_documents WHERE attachment_id = '5a1d0000-0000-4000-8310-000000000003';

-- ---------------------------------------------------------------- the orders
-- Where they go: Mariam's office and home (sample data), Noor's home (Al Wakrah), Ahmed's (Al Waab)
DROP TABLE IF EXISTS pg_temp.mt_addr;
CREATE TEMP TABLE mt_addr AS
SELECT v.code, COALESCE(m.id, '5a1d0000-0000-4000-8201-000000000001'::uuid) AS member, COALESCE(m.phone, '+97455123456') AS phone, v.area, v.addr::jsonb AS address
  FROM (VALUES
    ('MO', '5a1d0000-0000-4000-8201-000000000001', 'west_bay', '{"zone": "61", "street": "Majlis Al Taawon Street", "building": "4", "buildingName": "Al Fardan Tower", "unit": "2201", "floor": "22", "lat": 25.3206, "lng": 51.5302, "propertyType": "office", "mapLink": "", "notes": ""}'),
    ('MH', '5a1d0000-0000-4000-8201-000000000001', 'the_pearl', '{"zone": "66", "street": "Porto Arabia Drive", "building": "12", "buildingName": "Tower 12", "unit": "1504", "floor": "15", "lat": 25.3701, "lng": 51.5513, "propertyType": "apartment", "mapLink": "", "notes": "Ask the concierge for the lift card"}'),
    ('NW', '5a1d0000-0000-4000-8314-000000000001', 'al_wakrah', '{"zone": "90", "street": "Al Wakrah Main Street", "building": "21", "buildingName": "", "unit": "", "floor": "", "lat": 25.1720, "lng": 51.6030, "propertyType": "villa", "mapLink": "", "notes": "Blue gate next to the pharmacy"}'),
    ('AW', '5a1d0000-0000-4000-8314-000000000002', 'al_waab', '{"zone": "55", "street": "Al Waab Street", "building": "8", "buildingName": "Al Waab Residence", "unit": "12", "floor": "2", "lat": 25.2650, "lng": 51.4440, "propertyType": "apartment", "mapLink": "", "notes": ""}')
  ) AS v(code, member, area, addr)
  LEFT JOIN members m ON m.id = v.member::uuid AND m.status = 'active';

-- Each order's story. branch: none = the shop's main one. drv: the driver it went to (staff: the one it has now; a
-- failed delivery comes back without one); picked/out_at: when it left (gone from a failed one, kept in its timeline).
DROP TABLE IF EXISTS pg_temp.mt_o;
CREATE TEMP TABLE mt_o (
  n int PRIMARY KEY, store text, branch uuid, addr text, status text, dtype text, win timestamptz, pay text, pstatus text,
  created timestamptz, accepted timestamptz, drv uuid, staff uuid, packed timestamptz, picked timestamptz, out_at timestamptz, arrived timestamptz,
  delivered timestamptz, cancelled timestamptz, cancel_by text, cancel_reason text, failed timestamptz, fail_note text, notes text, proof_m int,
  -- worked out below
  id uuid, member uuid, address jsonb, area text, phone text, actor uuid, subtotal numeric, km numeric, fee numeric, eta_min int, eta_max int, pct numeric
);

INSERT INTO mt_o (n, store, branch, addr, status, dtype, win, pay, pstatus, created, accepted, drv, staff, packed, picked, out_at, arrived, delivered,
                  cancelled, cancel_by, cancel_reason, failed, fail_note, notes, proof_m) VALUES
  -- 1. New, for the next window but one: Sidra accepts it and chooses its driver
  (1, 'sidra-mart', NULL, 'MO', 'placed', 'window', pg_temp.win(1), 'cash', 'due', now() - interval '6 minutes', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, 'Please call when you''re downstairs', NULL),
  -- 2. Accepted, being prepared, no driver yet (card on delivery)
  (2, 'sidra-mart', NULL, 'AW', 'confirmed', 'window', pg_temp.win(0), 'card_on_delivery', 'due', now() - interval '40 minutes', now() - interval '32 minutes', NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 3. Ready, waiting for a driver
  (3, 'sidra-mart', NULL, 'MH', 'packed', 'window', pg_temp.win(0), 'cash', 'due', now() - interval '2 hours', now() - interval '110 minutes', NULL, NULL,
   now() - interval '80 minutes', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 4. Given to Maria (E1001), for her to pick up
  (4, 'sidra-mart', NULL, 'AW', 'confirmed', 'window', pg_temp.win(0), 'cash', 'due', now() - interval '55 minutes', now() - interval '50 minutes',
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 5. On the way with Joy (E1002), now at the door: she asks to deliver it without the photo (the camera)
  (5, 'sidra-mart', NULL, 'MH', 'out_for_delivery', 'now', NULL, 'cash', 'due', now() - interval '28 minutes', now() - interval '25 minutes',
   '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8002-000000000002', now() - interval '15 minutes', now() - interval '15 minutes',
   now() - interval '14 minutes', now() - interval '2 minutes', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 6. On the way with Maria and late (the job tells the customer and Sidra)
  (6, 'sidra-mart', NULL, 'MO', 'out_for_delivery', 'now', NULL, 'cash', 'due', now() - interval '75 minutes', now() - interval '72 minutes',
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', now() - interval '30 minutes', now() - interval '30 minutes',
   now() - interval '28 minutes', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  -- 7. Failed (Joy: no answer), back at the shop: give it to a driver again or reject it
  (7, 'sidra-mart', NULL, 'AW', 'packed', 'now', NULL, 'cash', 'due', now() - interval '100 minutes', now() - interval '95 minutes',
   '5a1d0000-0000-4000-8002-000000000002', NULL, now() - interval '75 minutes', now() - interval '75 minutes', now() - interval '73 minutes', NULL, NULL,
   NULL, NULL, NULL, now() - interval '45 minutes', 'Rang the bell twice and called, no answer', NULL, NULL),
  -- 8. Delivered yesterday, cash collected (Maria); the customer complained about it
  (8, 'sidra-mart', NULL, 'MO', 'delivered', 'window', pg_temp.qa(-1, '14:00'), 'cash', 'collected', pg_temp.qa(-1, '11:20'), pg_temp.qa(-1, '11:30'),
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', pg_temp.qa(-1, '14:05'), pg_temp.qa(-1, '14:05'), pg_temp.qa(-1, '14:07'),
   pg_temp.qa(-1, '14:38'), pg_temp.qa(-1, '14:41'), NULL, NULL, NULL, NULL, NULL, NULL, 12),
  -- 9. Paid by card online, delivered two days ago (Joy): its money is Sidra's in 12 days
  (9, 'sidra-mart', NULL, 'MH', 'delivered', 'window', pg_temp.qa(-2, '18:00'), 'online', 'paid', pg_temp.qa(-2, '16:05'), pg_temp.qa(-2, '16:13'),
   '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8002-000000000002', pg_temp.qa(-2, '18:10'), pg_temp.qa(-2, '18:10'), pg_temp.qa(-2, '18:12'),
   pg_temp.qa(-2, '18:52'), pg_temp.qa(-2, '18:55'), NULL, NULL, NULL, NULL, NULL, NULL, 9),
  -- 10. Rejected by Sidra
  (10, 'sidra-mart', NULL, 'AW', 'cancelled', 'now', NULL, 'cash', 'void', now() - interval '3 hours', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   now() - interval '170 minutes', 'company', 'Sorry, the oven degreaser is out of stock at the moment.', NULL, NULL, NULL, NULL),
  -- 11. Cancelled by the customer
  (11, 'sidra-mart', NULL, 'MO', 'cancelled', 'now', NULL, 'cash', 'void', pg_temp.qa(-1, '19:40'), NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   pg_temp.qa(-1, '19:46'), 'customer', 'Ordered by mistake', NULL, NULL, NULL, NULL),
  -- 12–15. Delivered, each with a return (below): new · accepted, Maria collects it · taken to Cleany · refunded
  (12, 'sidra-mart', NULL, 'MO', 'delivered', 'window', pg_temp.qa(-2, '10:00'), 'cash', 'collected', pg_temp.qa(-3, '21:10'), pg_temp.qa(-2, '08:05'),
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', pg_temp.qa(-2, '10:20'), pg_temp.qa(-2, '10:20'), pg_temp.qa(-2, '10:22'),
   pg_temp.qa(-2, '10:55'), pg_temp.qa(-2, '10:58'), NULL, NULL, NULL, NULL, NULL, NULL, 15),
  (13, 'sidra-mart', NULL, 'MH', 'delivered', 'window', pg_temp.qa(-3, '14:00'), 'cash', 'collected', pg_temp.qa(-3, '09:30'), pg_temp.qa(-3, '09:41'),
   '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8002-000000000002', pg_temp.qa(-3, '14:15'), pg_temp.qa(-3, '14:15'), pg_temp.qa(-3, '14:17'),
   pg_temp.qa(-3, '14:59'), pg_temp.qa(-3, '15:02'), NULL, NULL, NULL, NULL, NULL, NULL, 20),
  (14, 'sidra-mart', NULL, 'MO', 'delivered', 'now', NULL, 'cash', 'collected', pg_temp.qa(-5, '17:10'), pg_temp.qa(-5, '17:14'),
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', pg_temp.qa(-5, '17:30'), pg_temp.qa(-5, '17:30'), pg_temp.qa(-5, '17:32'),
   pg_temp.qa(-5, '17:55'), pg_temp.qa(-5, '17:58'), NULL, NULL, NULL, NULL, NULL, NULL, 11),
  (15, 'sidra-mart', NULL, 'AW', 'delivered', 'window', pg_temp.qa(-7, '10:00'), 'cash', 'collected', pg_temp.qa(-8, '20:00'), pg_temp.qa(-7, '08:10'),
   '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8002-000000000002', pg_temp.qa(-7, '10:15'), pg_temp.qa(-7, '10:15'), pg_temp.qa(-7, '10:17'),
   pg_temp.qa(-7, '10:44'), pg_temp.qa(-7, '10:47'), NULL, NULL, NULL, NULL, NULL, NULL, 18),
  -- 16–18. The Al Wakrah branch (Khalid, its manager, sees these): delivered by Yusuf (E1101) with the cash not
  -- collected; new; given to Yusuf to pick up (card on delivery)
  (16, 'sidra-mart', '5a1d0000-0000-4000-8307-000000000001', 'NW', 'delivered', 'now', NULL, 'cash', 'due', now() - interval '3 hours', now() - interval '170 minutes',
   '5a1d0000-0000-4000-8309-000000000001', '5a1d0000-0000-4000-8309-000000000001', now() - interval '150 minutes', now() - interval '150 minutes',
   now() - interval '148 minutes', now() - interval '127 minutes', now() - interval '125 minutes', NULL, NULL, NULL, NULL, NULL, NULL, 9),
  (17, 'sidra-mart', '5a1d0000-0000-4000-8307-000000000001', 'NW', 'placed', 'window', pg_temp.win(1), 'cash', 'due', now() - interval '12 minutes', NULL, NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (18, 'sidra-mart', '5a1d0000-0000-4000-8307-000000000001', 'NW', 'confirmed', 'window', pg_temp.win(0), 'card_on_delivery', 'due', now() - interval '50 minutes',
   now() - interval '45 minutes', '5a1d0000-0000-4000-8309-000000000001', '5a1d0000-0000-4000-8309-000000000001', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
   NULL, NULL, NULL, NULL),
  -- 19–20. Older card sales: 20 days ago (its money paid out to Sidra 3 days ago), 16 days ago (owed now)
  (19, 'sidra-mart', NULL, 'AW', 'delivered', 'window', pg_temp.qa(-20, '10:00'), 'online', 'paid', pg_temp.qa(-21, '19:30'), pg_temp.qa(-20, '08:00'),
   '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8002-000000000001', pg_temp.qa(-20, '10:20'), pg_temp.qa(-20, '10:20'), pg_temp.qa(-20, '10:22'),
   pg_temp.qa(-20, '10:55'), pg_temp.qa(-20, '10:58'), NULL, NULL, NULL, NULL, NULL, NULL, 14),
  (20, 'sidra-mart', NULL, 'MO', 'delivered', 'window', pg_temp.qa(-16, '14:00'), 'online', 'paid', pg_temp.qa(-16, '11:00'), pg_temp.qa(-16, '11:06'),
   '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8002-000000000002', pg_temp.qa(-16, '14:20'), pg_temp.qa(-16, '14:20'), pg_temp.qa(-16, '14:22'),
   pg_temp.qa(-16, '15:07'), pg_temp.qa(-16, '15:10'), NULL, NULL, NULL, NULL, NULL, NULL, 10),
  -- 21–22. Najma Store: new; delivered two days ago by Ibrahim (E1102)
  (21, 'najma-store', '5a1d0000-0000-4000-8307-000000000002', 'MO', 'placed', 'window', pg_temp.win(1), 'cash', 'due', now() - interval '9 minutes', NULL, NULL, NULL,
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (22, 'najma-store', '5a1d0000-0000-4000-8307-000000000002', 'AW', 'delivered', 'window', pg_temp.qa(-2, '10:00'), 'cash', 'collected', pg_temp.qa(-3, '18:00'),
   pg_temp.qa(-3, '18:20'), '5a1d0000-0000-4000-8309-000000000002', '5a1d0000-0000-4000-8309-000000000002', pg_temp.qa(-2, '10:10'), pg_temp.qa(-2, '10:10'),
   pg_temp.qa(-2, '10:12'), pg_temp.qa(-2, '10:28'), pg_temp.qa(-2, '10:31'), NULL, NULL, NULL, NULL, NULL, NULL, 7);

-- Its lines
DROP TABLE IF EXISTS pg_temp.mt_i;
CREATE TEMP TABLE mt_i (n int, code text, qty int);
INSERT INTO mt_i VALUES
  (1, 'DL', 2), (1, 'KS', 1), (1, 'GC', 3), (2, 'LP', 1), (2, 'FC2', 1), (3, 'TR', 2), (3, 'MC', 1), (4, 'FC5', 1), (4, 'DL', 1), (5, 'FC2', 2), (5, 'KS', 1),
  (6, 'LP', 1), (6, 'TR', 1), (6, 'DL', 1), (7, 'KS', 2), (7, 'MC', 1), (8, 'TR', 2), (8, 'FC2', 1), (8, 'KS', 1), (9, 'LP', 2), (9, 'GC', 3), (10, 'OD', 1),
  (10, 'DL', 1), (11, 'BL', 2), (11, 'TR', 1), (12, 'DL', 2), (12, 'TR', 1), (13, 'FC2', 1), (13, 'LP', 1), (14, 'KS', 2), (14, 'DL', 1), (14, 'TR', 1),
  (15, 'LP', 1), (15, 'DL', 1), (16, 'TR', 1), (16, 'DL', 2), (17, 'KS', 1), (17, 'FC2', 1), (17, 'MC', 1), (18, 'LP', 1), (18, 'GC', 3), (19, 'LP', 2),
  (19, 'FC2', 2), (20, 'DL', 3), (20, 'TR', 2), (21, 'APC', 2), (21, 'FS', 1), (22, 'APC', 1), (22, 'FS', 2);

-- The lines' amounts, as checkout works them out: a "was" price shows as the list price; Buy X get Y (on that day)
-- gives the free ones
DROP TABLE IF EXISTS pg_temp.mt_line;
CREATE TEMP TABLE mt_line AS
SELECT i.n, p.id AS product_id, p.name_en, p.name_ar, p.size_en, p.size_ar, p.price, i.qty,
       CASE WHEN p.was_price > p.price THEN p.was_price END AS list_price, x.free_qty, CASE WHEN x.on_offer THEN p.offer_buy END AS offer_buy,
       CASE WHEN x.on_offer THEN p.offer_get END AS offer_get, (i.qty - x.free_qty) * p.price AS total
  FROM mt_i i
  JOIN mt_o o ON o.n = i.n
  JOIN mt_p p ON p.code = i.code
  CROSS JOIN LATERAL (SELECT p.offer_buy IS NOT NULL AND (p.offer_from IS NULL OR (o.created AT TIME ZONE 'Asia/Qatar')::date >= p.offer_from)
                             AND (p.offer_to IS NULL OR (o.created AT TIME ZONE 'Asia/Qatar')::date <= p.offer_to) AS active) y
  CROSS JOIN LATERAL (SELECT y.active AS on_offer, CASE WHEN y.active THEN (i.qty / (p.offer_buy + p.offer_get)) * p.offer_get ELSE 0 END AS free_qty) x;

-- Who it is, where it goes from and to, its prices: the shop's delivery fee by distance, Cleany's fee once accepted
UPDATE mt_o o SET id = pg_temp.mid('8301', o.n), member = a.member, address = a.address, area = a.area, phone = a.phone,
       branch = COALESCE(o.branch, (SELECT b.id FROM shop_branches b WHERE b.store_key = o.store AND b.is_main AND b.deleted_at IS NULL LIMIT 1)),
       -- Who accepts it: the branch's manager (Al Wakrah), Najma's owner, else Sidra's manager (desk@sidra.qa)
       actor = CASE WHEN o.branch = '5a1d0000-0000-4000-8307-000000000001' THEN '5a1d0000-0000-4000-8308-000000000001'::uuid
                    WHEN o.store = 'najma-store' THEN '5a1d0000-0000-4000-8308-000000000005'::uuid
                    ELSE '5a1d0000-0000-4000-8001-000000000002'::uuid END,
       subtotal = COALESCE((SELECT sum(l.total) FROM mt_line l WHERE l.n = o.n), 0)
  FROM mt_addr a WHERE a.code = o.addr;
UPDATE mt_o o SET km = pg_temp.km(b.lat, b.lng, (o.address->>'lat')::float8, (o.address->>'lng')::float8),
       eta_min = CASE WHEN o.dtype = 'now' THEN s.eta_min END, eta_max = CASE WHEN o.dtype = 'now' THEN s.eta_max END, pct = s.commission_pct
  FROM shop_branches b, shop_stores s WHERE b.id = o.branch AND s.key = o.store;
UPDATE mt_o o SET fee = CASE WHEN COALESCE((s.settings->>'free_all')::boolean, false) OR o.subtotal >= COALESCE((s.settings->>'free_over')::numeric, 150) THEN 0
                             ELSE COALESCE((s.settings->>'fee')::numeric, 10)
                                  + ceil(greatest(0, o.km - COALESCE((s.settings->>'fee_base_km')::numeric, 3)) - 0.000000001) * COALESCE((s.settings->>'fee_per_km')::numeric, 0) END
  FROM shop_stores s WHERE s.key = o.store;

INSERT INTO shop_orders (id, ref, member_id, status, delivery_type, delivery_day, delivery_slot, address, area_key, contact_phone, notes, subtotal, fee, total, pay_method,
                         payment_status, cancel_reason, cancelled_by, packed_at, out_at, delivered_at, cancelled_at, created_at, accepted_at, staff_id, picked_up_at, store_key,
                         fee_pct, fee_amount, branch_id, distance_km, eta_min, eta_max, assigned_at, arrived_at, failed_at, fail_reason, fail_note, fail_count, failed_by,
                         proof_lat, proof_lng, proof_m, pay_by, paid_at)
SELECT o.id,
       COALESCE(r.ref, 'CS-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('shop_order_seq')::text, 4, '0')),
       o.member, o.status, o.dtype,
       CASE WHEN o.dtype = 'now' THEN (o.created AT TIME ZONE 'Asia/Qatar')::date ELSE pg_temp.wday(o.win) END,
       CASE WHEN o.dtype = 'now' THEN NULL ELSE pg_temp.wslot(o.win) END,
       o.address, o.area, o.phone, o.notes, o.subtotal, o.fee, o.subtotal + o.fee, o.pay, o.pstatus, o.cancel_reason,
       CASE o.cancel_by WHEN 'company' THEN 'company' WHEN 'customer' THEN 'customer' END,
       o.packed, CASE WHEN o.failed IS NULL THEN o.out_at END, o.delivered, o.cancelled, o.created, o.accepted, o.staff,
       CASE WHEN o.failed IS NULL THEN o.picked END, o.store,
       CASE WHEN o.accepted IS NOT NULL THEN o.pct END, CASE WHEN o.accepted IS NOT NULL THEN round(o.subtotal * o.pct / 100, 2) END,
       o.branch, o.km, o.eta_min, o.eta_max,
       CASE WHEN o.staff IS NOT NULL THEN o.accepted + interval '1 minute' END, CASE WHEN o.failed IS NULL THEN o.arrived END,
       o.failed, CASE WHEN o.failed IS NOT NULL THEN 'no_answer' END, o.fail_note, CASE WHEN o.failed IS NOT NULL THEN 1 ELSE 0 END,
       CASE WHEN o.failed IS NOT NULL THEN o.drv END,
       CASE WHEN o.delivered IS NOT NULL THEN (o.address->>'lat')::numeric + 0.00008 END, CASE WHEN o.delivered IS NOT NULL THEN (o.address->>'lng')::numeric + 0.00006 END,
       CASE WHEN o.delivered IS NOT NULL THEN o.proof_m END,
       CASE WHEN o.pay = 'online' THEN o.created + interval '15 minutes' END, CASE WHEN o.pay = 'online' THEN o.created + interval '1 minute' END
  FROM mt_o o LEFT JOIN mt_ref r ON r.id = o.id
 ORDER BY o.created;

INSERT INTO shop_order_items (order_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total, list_price, free_qty, offer_buy, offer_get)
SELECT pg_temp.mid('8301', l.n), l.product_id, l.name_en, l.name_ar, l.size_en, l.size_ar, l.price, l.qty, l.total, l.list_price, l.free_qty, l.offer_buy, l.offer_get
  FROM mt_line l;

-- The timelines: placed, paid, accepted, its driver, ready, picked up, on the way, at the door, failed, delivered and
-- the cash, or cancelled
INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id, created_at)
SELECT o.id, e.kind, e.status, e.note, e.actor_type, e.actor_id, e.at
  FROM mt_o o
  LEFT JOIN company_staff d ON d.id = o.drv
  CROSS JOIN LATERAL (VALUES
    ('status', 'placed', NULL, 'customer', o.member, o.created),
    ('payment', 'paid', NULL, 'customer', o.member, CASE WHEN o.pay = 'online' THEN o.created + interval '1 minute' END),
    ('status', 'confirmed', NULL, 'company_user', o.actor, o.accepted),
    ('driver', NULL, d.name, 'company_user', o.actor, CASE WHEN o.drv IS NOT NULL THEN o.accepted + interval '1 minute' END),
    ('status', 'packed', NULL, CASE WHEN o.picked IS NULL OR o.packed < o.picked THEN 'company_user' ELSE 'staff' END,
     CASE WHEN o.picked IS NULL OR o.packed < o.picked THEN o.actor ELSE o.drv END, o.packed),
    ('picked_up', NULL, NULL, 'staff', o.drv, o.picked),
    ('status', 'out_for_delivery', NULL, 'staff', o.drv, o.out_at),
    ('arrived', NULL, NULL, 'staff', o.drv, o.arrived),
    ('failed', 'packed', 'no_answer: ' || o.fail_note, 'staff', o.drv, o.failed),
    ('status', 'delivered', NULL, 'staff', o.drv, o.delivered),
    ('payment', 'collected', NULL, 'staff', o.drv, CASE WHEN o.pstatus = 'collected' AND o.pay <> 'online' THEN o.delivered END),
    ('status', 'cancelled', o.cancel_reason, CASE WHEN o.cancel_by = 'customer' THEN 'customer' ELSE 'company_user' END,
     CASE WHEN o.cancel_by = 'customer' THEN o.member ELSE o.actor END, o.cancelled),
    ('payment', 'void', NULL, CASE WHEN o.cancel_by = 'customer' THEN 'customer' ELSE 'company_user' END,
     CASE WHEN o.cancel_by = 'customer' THEN o.member ELSE o.actor END, o.cancelled)
  ) AS e(kind, status, note, actor_type, actor_id, at)
 WHERE e.at IS NOT NULL;

-- Joy, at the door of order 5, asks to deliver it without the photo
INSERT INTO shop_photo_exceptions (id, order_id, staff_id, attempt, reason, note, status, created_at)
VALUES (pg_temp.mid('8311', 1), pg_temp.mid('8301', 5), '5a1d0000-0000-4000-8002-000000000002', 0, 'camera', 'The camera shows a black screen', 'pending', now() - interval '1 minute');
INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id, created_at)
VALUES (pg_temp.mid('8301', 5), 'no_photo', 'asked', 'camera: The camera shows a black screen', 'staff', '5a1d0000-0000-4000-8002-000000000002', now() - interval '1 minute');

-- The card payments (the stand-in payment page's)
INSERT INTO shop_payments (id, order_id, provider, amount, currency, status, session_id, provider_ref, created_at, paid_at)
SELECT pg_temp.mid('8312', o.n), o.id, 'test', o.subtotal + o.fee, 'QAR', 'paid', 'test-' || pg_temp.mid('8312', o.n), 'test-' || left(pg_temp.mid('8312', o.n)::text, 8),
       o.created, o.created + interval '1 minute'
  FROM mt_o o WHERE o.pay = 'online';

-- Where the drivers on the way have been: Joy to order 5's door, Maria part of the way to order 6
INSERT INTO shop_driver_positions (staff_id, company_id, order_ids, lat, lng, heading, speed_kmh, accuracy_m, recorded_at)
SELECT o.drv, '5a1d0000-0000-4000-8000-000000000001', ARRAY[o.id],
       round((b.lat + ((o.address->>'lat')::numeric - b.lat) * v.f)::numeric, 6), round((b.lng + ((o.address->>'lng')::numeric - b.lng) * v.f)::numeric, 6),
       v.heading, v.speed, v.acc, now() - v.ago::interval
  FROM (VALUES (5, 0.05, 32, 35, 12, '14 minutes'), (5, 0.30, 31, 52, 9, '11 minutes'), (5, 0.55, 33, 48, 8, '8 minutes'), (5, 0.80, 30, 41, 10, '5 minutes'),
               (5, 0.97, 28, 18, 7, '3 minutes'), (5, 1.00, 0, 0, 6, '2 minutes'),
               (6, 0.10, 45, 38, 11, '26 minutes'), (6, 0.30, 44, 22, 9, '18 minutes'), (6, 0.45, 46, 8, 14, '9 minutes'), (6, 0.55, 45, 27, 8, '1 minute')
       ) AS v(n, f, heading, speed, acc, ago)
  JOIN mt_o o ON o.n = v.n
  JOIN shop_branches b ON b.id = o.branch;

-- The delivery photos (a made-up picture, database/seed-media-private/demo)
INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, sort_order, status, created_at)
SELECT pg_temp.mid('8310', 100 + o.n), 'shop_order', o.id, 'delivery_photo', 'door.webp', 'image/webp', 2306, 640, 480, 'private_local', 'demo/delivery-sample.webp', 1, 'active',
       o.delivered - interval '1 minute'
  FROM mt_o o WHERE o.delivered IS NOT NULL;

-- ---------------------------------------------------------------- the returns
-- 1. New (damaged, with a photo): Sidra accepts or rejects it · 2. Accepted, Maria collects it and gives the money back
-- · 3. Rejected by Sidra, taken to Cleany by the customer: Cleany's team decides · 4. Collected and refunded by Joy
-- (expired: not back in stock), Cleany's fee on it back to Sidra's wallet
DROP TABLE IF EXISTS pg_temp.mt_r;
CREATE TEMP TABLE mt_r AS
SELECT v.k, pg_temp.mid('8302', v.k) AS id, pg_temp.mid('8301', v.n) AS order_id, v.n, v.status, v.reason, v.note, v.code, v.qty, v.created,
       v.decided, v.reject_reason, v.escalated, v.escalation_note, v.staff::uuid AS staff, v.assigned, v.refunded
  FROM (VALUES
    (1, 12, 'requested', 'damaged', 'The cap was cracked and it leaked in the bag.', 'DL', 1, now() - interval '3 hours', NULL::timestamptz, NULL, NULL::timestamptz, NULL,
     NULL, NULL::timestamptz, NULL::timestamptz),
    (2, 13, 'accepted', 'wrong_item', 'I ordered the 2 L floor cleaner and got the 1 L.', 'FC2', 1, now() - interval '22 hours', now() - interval '20 hours', NULL, NULL, NULL,
     '5a1d0000-0000-4000-8002-000000000001', now() - interval '2 hours', NULL),
    (3, 14, 'escalated', 'missing', 'Only one pack of sponges was in the bag.', 'KS', 1, pg_temp.qa(-4, '10:15'), pg_temp.qa(-4, '12:00'),
     'Our packing check shows both packs went out.', pg_temp.qa(-3, '09:30'), 'I checked the bag twice: there was only one pack.', NULL, NULL, NULL),
    (4, 15, 'refunded', 'expired', 'The laundry powder was past its best-before date.', 'LP', 1, pg_temp.qa(-6, '11:00'), pg_temp.qa(-6, '12:00'), NULL, NULL, NULL,
     '5a1d0000-0000-4000-8002-000000000002', pg_temp.qa(-6, '12:05'), pg_temp.qa(-5, '16:40'))
  ) AS v(k, n, status, reason, note, code, qty, created, decided, reject_reason, escalated, escalation_note, staff, assigned, refunded);

INSERT INTO shop_returns (id, ref, order_id, member_id, status, reason, note, items_amount, fee_amount, refund_amount, refund_method, decided_at, decided_by, reject_reason,
                          escalated_at, escalation_note, staff_id, assigned_at, refunded_at, refunded_by_type, refunded_by, fee_back, created_at)
SELECT r.id, COALESCE(x.ref, 'RT-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('shop_return_seq')::text, 4, '0')),
       r.order_id, o.member, r.status, r.reason, r.note, l.price * r.qty, 0, l.price * r.qty, 'cash', r.decided,
       CASE WHEN r.decided IS NOT NULL THEN '5a1d0000-0000-4000-8001-000000000002'::uuid END, r.reject_reason, r.escalated, r.escalation_note,
       r.staff, r.assigned, r.refunded, CASE WHEN r.refunded IS NOT NULL THEN 'staff' END, CASE WHEN r.refunded IS NOT NULL THEN r.staff END,
       CASE WHEN r.refunded IS NOT NULL THEN least(round(o.subtotal * o.pct / 100, 2), round(round(o.subtotal * o.pct / 100, 2) * l.price * r.qty / o.subtotal, 2)) ELSE 0 END,
       r.created
  FROM mt_r r
  JOIN mt_o o ON o.n = r.n
  JOIN mt_line l ON l.n = r.n AND l.product_id = (SELECT p.id FROM mt_p p WHERE p.code = r.code)
  LEFT JOIN mt_ref x ON x.id = r.id
 ORDER BY r.created;

INSERT INTO shop_return_items (return_id, product_id, name_en, name_ar, size_en, size_ar, price, qty, total, restock)
SELECT r.id, l.product_id, l.name_en, l.name_ar, l.size_en, l.size_ar, l.price, r.qty, l.price * r.qty, false
  FROM mt_r r JOIN mt_line l ON l.n = r.n AND l.product_id = (SELECT p.id FROM mt_p p WHERE p.code = r.code);

-- Their steps on the orders' timelines
INSERT INTO shop_order_events (order_id, kind, status, note, actor_type, actor_id, return_id, created_at)
SELECT r.order_id, 'return', e.status, e.note, e.actor_type, e.actor_id, r.id, e.at
  FROM mt_r r
  JOIN shop_returns x ON x.id = r.id
  JOIN mt_o o ON o.n = r.n
  LEFT JOIN company_staff d ON d.id = r.staff
  CROSS JOIN LATERAL (VALUES
    ('requested', x.ref || ': ' || CASE r.reason WHEN 'damaged' THEN 'Damaged or leaking' WHEN 'wrong_item' THEN 'Wrong item' WHEN 'missing' THEN 'Missing from the order' ELSE 'Expired' END,
     'customer', o.member, r.created),
    ('accepted', x.ref, 'company_user', '5a1d0000-0000-4000-8001-000000000002'::uuid, CASE WHEN r.reject_reason IS NULL THEN r.decided END),
    ('rejected', x.ref || ': ' || r.reject_reason, 'company_user', '5a1d0000-0000-4000-8001-000000000002'::uuid, CASE WHEN r.reject_reason IS NOT NULL THEN r.decided END),
    ('escalated', x.ref || ': ' || r.escalation_note, 'customer', o.member, r.escalated),
    ('assigned', x.ref || ' · ' || d.name, 'company_user', '5a1d0000-0000-4000-8001-000000000002'::uuid, r.assigned),
    ('refunded', x.ref || ' · QAR ' || to_char(x.refund_amount, 'FM999990.00'), 'staff', r.staff, r.refunded)
  ) AS e(status, note, actor_type, actor_id, at)
 WHERE e.at IS NOT NULL;

-- The damaged one's photo
INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, width, height, storage, storage_key, sort_order, status, created_at)
SELECT pg_temp.mid('8310', 200 + r.k), 'shop_return', r.id, 'return_photo', 'problem-0.webp', 'image/webp', 3894, 640, 480, 'private_local', 'demo/return-sample.webp', 0, 'active', r.created
  FROM mt_r r WHERE r.reason = 'damaged';

-- ---------------------------------------------------------------- the wallets
-- Cleany's fee on each accepted order (from the company's main wallet)
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, shop_order_id, order_total, pct, note, created_by_type, created_at)
SELECT pg_temp.mid('8303', o.n), s.company_id, COALESCE(x.ref, pg_temp.tx_ref()), 'order_fee', 'wallet', -so.fee_amount, 'successful', o.id, so.subtotal, so.fee_pct,
       'Order fee · ' || so.ref, 'system', o.accepted
  FROM mt_o o JOIN shop_orders so ON so.id = o.id JOIN shop_stores s ON s.key = o.store LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8303', o.n)
 WHERE so.fee_amount > 0
 ORDER BY o.accepted;

-- Card sales: into Sidra's wallet once delivered, payable after its payout days
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, shop_order_id, order_total, note, payable_at, created_by_type, created_at)
SELECT pg_temp.mid('8303', 100 + o.n), c.id, COALESCE(x.ref, pg_temp.tx_ref()), 'order_payment', 'online', so.total, 'successful', o.id, so.total, 'Paid by card online',
       o.delivered + make_interval(days => COALESCE(c.settlement_days, 14)), 'system', o.delivered
  FROM mt_o o JOIN shop_orders so ON so.id = o.id JOIN shop_stores s ON s.key = o.store JOIN companies c ON c.id = s.company_id
  LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8303', 100 + o.n)
 WHERE o.pay = 'online' AND o.delivered IS NOT NULL
 ORDER BY o.delivered;

-- The refunded return: Cleany's fee on what came back
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, shop_order_id, shop_return_id, refund_of, note, created_by_type, created_at)
SELECT pg_temp.mid('8303', 200 + r.k), f.company_id, COALESCE(x.ref, pg_temp.tx_ref()), 'refund', 'wallet', rt.fee_back, 'successful', r.order_id, r.id, f.id,
       'Order fee back · ' || rt.ref || ' (' || so.ref || ')', 'system', r.refunded
  FROM mt_r r JOIN shop_returns rt ON rt.id = r.id JOIN shop_orders so ON so.id = r.order_id JOIN wallet_tx f ON f.id = pg_temp.mid('8303', r.n)
  LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8303', 200 + r.k)
 WHERE r.refunded IS NOT NULL AND rt.fee_back > 0;

-- Order 19's card money paid out to Sidra three days ago (by bank transfer), and Najma's top-up for its shop
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, reference, note, created_by_type, created_by, decided_by, decided_at, paid_on, created_at)
SELECT pg_temp.mid('8303', 301), '5a1d0000-0000-4000-8000-000000000001', COALESCE(x.ref, pg_temp.tx_ref()), 'payout', 'bank_transfer', -so.total, 'successful',
       'FT-26-120417', 'Card sales', 'admin', u.id, u.id, now() - interval '3 days', ((now() - interval '3 days') AT TIME ZONE 'Asia/Qatar')::date, now() - interval '3 days'
  FROM shop_orders so LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8303', 301)
  LEFT JOIN LATERAL (SELECT id FROM users ORDER BY created_at LIMIT 1) u ON true
 WHERE so.id = pg_temp.mid('8301', 19);
INSERT INTO wallet_tx (id, company_id, ref, kind, method, amount, status, reference, note, created_by_type, created_by, decided_at, created_at)
SELECT pg_temp.mid('8303', 401), '5a1d0000-0000-4000-8000-000000000003', COALESCE(x.ref, pg_temp.tx_ref()), 'deposit', 'bank_transfer', 200.00, 'successful',
       'FT-26-119002', 'Top-up for the shop', 'company_user', '5a1d0000-0000-4000-8308-000000000005', now() - interval '10 days', now() - interval '10 days 2 hours'
  FROM (SELECT 1) one LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8303', 401);
-- Both main wallets' balances worked out again (rows the testers made on these orders went at the start)
UPDATE wallet_tx SET status = status WHERE id IN (pg_temp.mid('8303', 301), pg_temp.mid('8303', 401));

-- ---------------------------------------------------------------- the complaint (Help & Support, about order 8)
INSERT INTO support_requests (id, ref, member_id, company_id, type, description, contact_phone, status, last_activity_at, created_at, shop_order_id)
SELECT pg_temp.mid('8305', 1), COALESCE(x.ref, 'SR-' || nextval('support_request_seq')), o.member, '5a1d0000-0000-4000-8000-000000000001', 'shop_order',
       'Two of the toilet roll packs were wet when they arrived; the bag was torn at the bottom.', o.phone, 'in_review', now() - interval '3 hours',
       now() - interval '5 hours', o.id
  FROM mt_o o LEFT JOIN mt_ref x ON x.id = pg_temp.mid('8305', 1)
 WHERE o.n = 8;
INSERT INTO support_request_events (request_id, kind, actor_type, actor_id, body, status, created_at)
SELECT pg_temp.mid('8305', 1), v.kind, 'admin', (SELECT id FROM users ORDER BY created_at LIMIT 1), v.body, v.status, now() - v.ago::interval
  FROM (VALUES ('message', 'Sorry about that, Mariam. We''ve asked Sidra Mart to check how the order was packed, and we''ll reply here.', NULL, '3 hours'),
               ('status', NULL, 'in_review', '3 hours')) AS v(kind, body, status, ago);

-- ---------------------------------------------------------------- notices
-- The companies' bells (their dashboards and the Team app's owners and managers): unread unless older than a day
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8304', v.k), s.company_id, v.kind, v.title_en, v.title_ar, so.ref || v.body_en, so.ref || v.body_ar,
       jsonb_build_object('ref', so.ref, 'shopOrderId', so.id), now() - v.ago::interval, NULL
  FROM (VALUES
    (1, 1, 'shop_new', 'New shop order', 'طلب جديد من المتجر', ': accept it and choose who delivers it.', ': اقبله واختر من يوصله.', '6 minutes'),
    (2, 17, 'shop_new', 'New shop order', 'طلب جديد من المتجر', ': accept it and choose who delivers it.', ': اقبله واختر من يوصله.', '12 minutes'),
    (3, 21, 'shop_new', 'New shop order', 'طلب جديد من المتجر', ': accept it and choose who delivers it.', ': اقبله واختر من يوصله.', '9 minutes'),
    (4, 7, 'shop_failed', 'Delivery failed', 'تعذّر التوصيل', ': The customer didn''t answer. It''s back with you, ready for pickup: give it to a driver again or reject it.',
     ': لم يرد العميل. عاد الطلب إليك جاهزًا للاستلام: أسنده إلى سائق مجددًا أو ارفضه.', '45 minutes'),
    (5, 16, 'shop_unpaid', 'Delivered, not paid', 'سُلِّم دون دفع', ': delivered, but the payment wasn''t collected.', ': سُلِّم الطلب، لكن لم يُحصَّل المبلغ.', '125 minutes'),
    (6, 8, 'shop_complaint', 'A complaint about an order', 'شكوى بشأن طلب',
     ': the customer wrote to Cleany (A shop order: “Two of the toilet roll packs were wet when they arrived; the bag was torn at the bottom.”). Cleany''s team answers it; read it on the order.',
     ': كتب العميل إلى كليني (طلب من المتجر: «Two of the toilet roll packs were wet when they arrived; the bag was torn at the bottom.»). يتولى فريق كليني الرد؛ اطّلع عليها في الطلب.',
     '5 hours')
  ) AS v(k, n, kind, title_en, title_ar, body_en, body_ar, ago)
  JOIN shop_orders so ON so.id = pg_temp.mid('8301', v.n)
  JOIN shop_stores s ON s.key = so.store_key;

-- Joy can't take order 5's photo: Sidra approves or refuses
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT pg_temp.mid('8304', 7), '5a1d0000-0000-4000-8000-000000000001', 'shop_no_photo', 'Delivery without the photo?', 'تسليم دون صورة؟',
       so.ref || ': ' || d.name || ' can''t take the delivery photo (the phone''s camera isn''t working: The camera shows a black screen). Approve delivering it without the photo, or refuse.',
       so.ref || ': تعذّر على ' || COALESCE(NULLIF(d.name_ar, ''), d.name) || ' التقاط صورة التوصيل (كاميرا الهاتف لا تعمل: The camera shows a black screen). وافق على تسليمه دون صورة، أو ارفض.',
       jsonb_build_object('ref', so.ref, 'shopOrderId', so.id), now() - interval '1 minute'
  FROM shop_orders so JOIN company_staff d ON d.id = '5a1d0000-0000-4000-8002-000000000002'
 WHERE so.id = pg_temp.mid('8301', 5);

-- The returns: a new one (order 12), and the one taken to Cleany (order 14, three days ago)
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8304', v.k), '5a1d0000-0000-4000-8000-000000000001', v.kind, v.title_en, v.title_ar,
       CASE v.kind WHEN 'shop_return_new' THEN rt.ref || ' for ' || so.ref || ': damaged or leaking. Accept or reject it.'
                   ELSE rt.ref || ' (' || so.ref || '): the customer asked Cleany to review your rejection.' END,
       CASE v.kind WHEN 'shop_return_new' THEN rt.ref || ' للطلب ' || so.ref || ': تالف أو يسرّب. اقبله أو ارفضه.'
                   ELSE rt.ref || ' (' || so.ref || '): طلب العميل من كليني مراجعة رفضك.' END,
       jsonb_build_object('ref', rt.ref, 'order', so.ref, 'shopOrderId', so.id, 'shopReturnId', rt.id), v.at, CASE WHEN v.at < now() - interval '1 day' THEN v.at + interval '1 hour' END
  FROM (VALUES (8, 1, 'shop_return_new', 'New return request', 'طلب إرجاع جديد', now() - interval '3 hours'),
               (9, 3, 'shop_return_escalated', 'Return taken to Cleany', 'طلب إرجاع لدى كليني', pg_temp.qa(-3, '09:30'))) AS v(k, r, kind, title_en, title_ar, at)
  JOIN shop_returns rt ON rt.id = pg_temp.mid('8302', v.r)
  JOIN shop_orders so ON so.id = rt.order_id;

-- Running low (Al Sadd), the payout (read), and Najma's product Cleany turned down
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT pg_temp.mid('8304', 10), '5a1d0000-0000-4000-8000-000000000001', 'shop_low_stock', 'Running low', 'المخزون منخفض',
       p.name_en || ': ' || s.stock || ' left.', p.name_ar || ': بقي ' || s.stock || '.',
       jsonb_build_object('stock', s.stock, 'store', 'sidra-mart', 'branchId', b.id, 'productId', p.id), now() - interval '4 hours'
  FROM shop_products p JOIN shop_branches b ON b.store_key = 'sidra-mart' AND b.is_main AND b.deleted_at IS NULL
  JOIN shop_branch_stock s ON s.product_id = p.id AND s.branch_id = b.id
 WHERE p.id = pg_temp.mid('8306', 4);
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8304', 11), t.company_id, 'payout_sent', 'Cleany sent you a payout', 'أرسلت كليني إليك دفعة',
       'QAR ' || to_char(-t.amount, 'FM999990.00') || ' · ' || t.reference || ' was sent to your bank account: your shop''s card sales. It''s in your wallet''s history.',
       'أُرسل ' || to_char(-t.amount, 'FM999990.00') || ' ر.ق · ' || t.reference || ' إلى حسابك البنكي: من مبيعات متجرك بالبطاقة. تجده في سجل محفظتك.',
       jsonb_build_object('ref', t.ref), t.created_at, t.created_at + interval '2 hours'
  FROM wallet_tx t WHERE t.id = pg_temp.mid('8303', 301);
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT pg_temp.mid('8304', 12), '5a1d0000-0000-4000-8000-000000000003', 'shop_product_review', 'Product not approved', 'لم تتم الموافقة على المنتج',
       p.name_en || ': ' || p.review_note, p.name_ar || ': ' || p.review_note, jsonb_build_object('action', 'reject', 'productId', p.id), now() - interval '1 day'
  FROM shop_products p WHERE p.id = pg_temp.mid('8306', 104);

-- The drivers' Team app: Maria's delivery (order 4) and return pickup, Yusuf's delivery (order 18), Joy's (order 5, read)
INSERT INTO staff_notices (id, staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8313', v.k), so.staff_id, s.company_id, 'delivery_assigned', 'New delivery', 'توصيل جديد',
       so.ref || ', ' || pg_temp.when_text(so.delivery_type, so.delivery_day, so.delivery_slot, so.eta_min, so.eta_max, 'en') || ': a shop order to deliver.',
       so.ref || '، ' || pg_temp.when_text(so.delivery_type, so.delivery_day, so.delivery_slot, so.eta_min, so.eta_max, 'ar') || ': طلب من المتجر لتوصيله.',
       jsonb_build_object('day', to_char(so.delivery_day, 'YYYY-MM-DD'), 'ref', so.ref, 'slot', so.delivery_slot, 'shopOrderId', so.id),
       so.assigned_at, CASE WHEN v.read THEN so.assigned_at + interval '2 minutes' END
  FROM (VALUES (1, 4, false), (2, 18, false), (3, 5, true)) AS v(k, n, read)
  JOIN shop_orders so ON so.id = pg_temp.mid('8301', v.n)
  JOIN shop_stores s ON s.key = so.store_key;
INSERT INTO staff_notices (id, staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT pg_temp.mid('8313', 4), rt.staff_id, '5a1d0000-0000-4000-8000-000000000001', 'return_assigned', 'Return to collect', 'مرتجع لاستلامه',
       rt.ref || ': collect the items and give the customer QAR ' || to_char(rt.refund_amount, 'FM999990.00') || ' in cash.',
       rt.ref || ': استلم المنتجات وأعطِ العميل ' || to_char(rt.refund_amount, 'FM999990.00') || ' ر.ق نقدًا.',
       jsonb_build_object('ref', rt.ref, 'order', so.ref, 'shopOrderId', so.id, 'shopReturnId', rt.id), rt.assigned_at
  FROM shop_returns rt JOIN shop_orders so ON so.id = rt.order_id
 WHERE rt.id = pg_temp.mid('8302', 2);

-- The customers' bells (the app): their orders' steps, the returns and Cleany's reply to the complaint
INSERT INTO notifications (id, member_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8315', v.k), so.member_id, v.kind, v.title_en, v.title_ar,
       CASE v.kind WHEN 'shop_placed' THEN so.ref || ': delivery ' || pg_temp.when_text(so.delivery_type, so.delivery_day, so.delivery_slot, so.eta_min, so.eta_max, 'en') || '.'
                   WHEN 'shop_cancelled' THEN so.ref || ' was cancelled. ' || so.cancel_reason
                   ELSE so.ref || v.body_en END,
       CASE v.kind WHEN 'shop_placed' THEN so.ref || ': التوصيل ' || pg_temp.when_text(so.delivery_type, so.delivery_day, so.delivery_slot, so.eta_min, so.eta_max, 'ar') || '.'
                   WHEN 'shop_cancelled' THEN 'تم إلغاء ' || so.ref || '. ' || so.cancel_reason
                   ELSE so.ref || v.body_ar END,
       jsonb_build_object('ref', so.ref, 'store', jsonb_build_object('id', s.key, 'nameEn', s.name_en, 'nameAr', COALESCE(NULLIF(s.name_ar, ''), s.name_en)), 'shopOrderId', so.id),
       v.at, CASE WHEN v.read THEN v.at + interval '10 minutes' END
  FROM (VALUES
    (1, 1, 'shop_placed', 'Order placed', 'تم تقديم طلبك', NULL, NULL, now() - interval '6 minutes', false),
    (2, 21, 'shop_placed', 'Order placed', 'تم تقديم طلبك', NULL, NULL, now() - interval '9 minutes', false),
    (3, 17, 'shop_placed', 'Order placed', 'تم تقديم طلبك', NULL, NULL, now() - interval '12 minutes', false),
    (4, 2, 'shop_accepted', 'Order accepted', 'تم قبول طلبك', ': we''re getting it ready.', ': نجهّزه لك الآن.', now() - interval '32 minutes', false),
    (5, 5, 'shop_out', 'Your order is on its way', 'طلبك في الطريق', ': track it in the app.', ': تابعه في التطبيق.', now() - interval '14 minutes', false),
    (6, 6, 'shop_out', 'Your order is on its way', 'طلبك في الطريق', ': track it in the app.', ': تابعه في التطبيق.', now() - interval '28 minutes', false),
    (7, 7, 'shop_failed', 'We couldn''t deliver your order', 'تعذّر توصيل طلبك', ': The customer didn''t answer. The shop will contact you.',
     ': لم يرد العميل. سيتواصل معك المتجر.', now() - interval '45 minutes', false),
    (8, 10, 'shop_cancelled', 'Order cancelled', 'تم إلغاء الطلب', NULL, NULL, now() - interval '170 minutes', false),
    (9, 8, 'shop_delivered', 'Delivered', 'تم التوصيل', ': enjoy! Buy again any time from your orders.', ': استمتع! يمكنك الشراء مجددًا من طلباتك.', pg_temp.qa(-1, '14:41'), true),
    (10, 16, 'shop_delivered', 'Delivered', 'تم التوصيل', ': enjoy! Buy again any time from your orders.', ': استمتع! يمكنك الشراء مجددًا من طلباتك.', now() - interval '125 minutes', false)
  ) AS v(k, n, kind, title_en, title_ar, body_en, body_ar, at, read)
  JOIN shop_orders so ON so.id = pg_temp.mid('8301', v.n)
  JOIN shop_stores s ON s.key = so.store_key;

INSERT INTO notifications (id, member_id, kind, title_en, title_ar, body_en, body_ar, data, created_at, read_at)
SELECT pg_temp.mid('8315', v.k), rt.member_id, v.kind, v.title_en, v.title_ar,
       rt.ref || ' (' || so.ref || '): ' || CASE v.kind
         WHEN 'shop_return_accepted' THEN 'the shop will collect the items and give you QAR ' || to_char(rt.refund_amount, 'FM999990.00') || ' in cash.'
         WHEN 'shop_return_rejected' THEN rt.reject_reason || ' If you disagree, ask Cleany to review it within 3 days.'
         ELSE 'QAR ' || to_char(rt.refund_amount, 'FM999990.00') || ' given back in cash.' END,
       rt.ref || ' (' || so.ref || '): ' || CASE v.kind
         WHEN 'shop_return_accepted' THEN 'سيستلم المتجر المنتجات ويعيد لك ' || to_char(rt.refund_amount, 'FM999990.00') || ' ر.ق نقدًا.'
         WHEN 'shop_return_rejected' THEN rt.reject_reason || ' إن لم توافق، اطلب من كليني مراجعته خلال 3 أيام.'
         ELSE 'أُعيد لك ' || to_char(rt.refund_amount, 'FM999990.00') || ' ر.ق نقدًا.' END,
       jsonb_build_object('ref', rt.ref, 'order', so.ref, 'store', jsonb_build_object('id', s.key, 'nameEn', s.name_en, 'nameAr', COALESCE(NULLIF(s.name_ar, ''), s.name_en)),
                          'shopOrderId', so.id, 'shopReturnId', rt.id),
       v.at, CASE WHEN v.read THEN v.at + interval '1 hour' END
  FROM (VALUES (11, 2, 'shop_return_accepted', 'Return accepted', 'قُبل طلب الإرجاع', now() - interval '20 hours', false),
               (12, 3, 'shop_return_rejected', 'Return not accepted', 'لم يُقبل طلب الإرجاع', pg_temp.qa(-4, '12:00'), true),
               (13, 4, 'shop_return_refunded', 'Refund given', 'تم رد المبلغ', pg_temp.qa(-5, '16:40'), true)) AS v(k, r, kind, title_en, title_ar, at, read)
  JOIN shop_returns rt ON rt.id = pg_temp.mid('8302', v.r)
  JOIN shop_orders so ON so.id = rt.order_id
  JOIN shop_stores s ON s.key = so.store_key;

INSERT INTO notifications (id, member_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT pg_temp.mid('8315', 14), r.member_id, 'support_request', 'Reply to your request ' || r.ref, 'رد على طلبك ' || r.ref, e.body, e.body,
       jsonb_build_object('ref', r.ref, 'requestId', r.id, 'supportRequestId', r.id), e.created_at
  FROM support_requests r JOIN support_request_events e ON e.request_id = r.id AND e.kind = 'message'
 WHERE r.id = pg_temp.mid('8305', 1);
