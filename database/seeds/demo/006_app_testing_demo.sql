-- Test accounts for the customer app and the Team app (the mobile team's C2 and P4), with sample bookings in every
-- state. Never in production: only with the sample companies (npm run db:seed:demo; run-local.cmd adds it to a
-- database that has them). Password for all of them: cleany123.
--   Customer:   +974 5512 3456 (or demo@cleany.qa), mobile and email confirmed
--   Employees:  E1001 Maria Santos and E1002 Joy Mendoza (Sidra); E1003 Ana Reyes and E1004 Rahul Nair (Cleany's team,
--               Rahul is the AC technician). An ID already taken in this database is left as it is.
--   Company logins (from 001/003): ops@sidra.qa (Sidra owner), ops@cleany.qa (Cleany's own company)
-- The sample bookings are made again, with fresh dates, every time this file runs (the ones below only, by their ids):
--   new (received), accepted (confirmed), assigned for today, under way, done and not rated yet, done and rated,
--   cancelled, an AC repair with its final quotation waiting, an AC service with the site visit booked (Rahul), and a
--   new leak repair request (an inspection service, waiting for the company).
-- Najma gets a team of two, so its free times are real ones.

-- Qatar time: day d from today (0 = today) at hh:mm; and the d-th next day that isn't a Friday
CREATE OR REPLACE FUNCTION pg_temp.qa(d int, t text) RETURNS timestamptz AS $$
  SELECT (((now() AT TIME ZONE 'Asia/Qatar')::date + d) + t::time) AT TIME ZONE 'Asia/Qatar'
$$ LANGUAGE sql STABLE;
CREATE OR REPLACE FUNCTION pg_temp.workday(n int) RETURNS int AS $$
  SELECT d FROM generate_series(1, 14) AS d
   WHERE extract(isodow FROM (now() AT TIME ZONE 'Asia/Qatar')::date + d) <> 5
   ORDER BY d OFFSET n - 1 LIMIT 1
$$ LANGUAGE sql STABLE;

-- ---------------------------------------------------------------- the customer
INSERT INTO members (id, name, email, phone, status, source, password_hash, password_changed_at, email_verified_at, phone_verified_at, created_at)
VALUES ('5a1d0000-0000-4000-8201-000000000001', 'Mariam Al Thani', 'demo@cleany.qa', '+97455123456', 'active', 'mobile_app',
        '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now(), now(), now(), now() - interval '40 days')
ON CONFLICT (id) DO NOTHING;

INSERT INTO customer_addresses (id, member_id, label, kind, property_type, area_key, zone, street, building, building_name, unit, floor, lat, lng, access_notes, is_default)
SELECT '5a1d0000-0000-4000-8201-000000000101', '5a1d0000-0000-4000-8201-000000000001', 'Home', 'home', 'apartment', 'the_pearl', '66', 'Porto Arabia Drive', '12',
       'Tower 12', '1504', '15', 25.370100, 51.551300, 'Ask the concierge for the lift card', true
 WHERE EXISTS (SELECT 1 FROM service_areas WHERE key = 'the_pearl')
ON CONFLICT (id) DO NOTHING;
INSERT INTO customer_addresses (id, member_id, label, kind, property_type, area_key, zone, street, building, building_name, unit, floor, lat, lng, access_notes, is_default)
SELECT '5a1d0000-0000-4000-8201-000000000102', '5a1d0000-0000-4000-8201-000000000001', 'Office', 'work', 'office', 'west_bay', '61', 'Majlis Al Taawon Street', '4',
       'Al Fardan Tower', '2201', '22', 25.320600, 51.530200, '', false
 WHERE EXISTS (SELECT 1 FROM service_areas WHERE key = 'west_bay')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- the employees' Team app sign-ins
UPDATE company_staff s SET login_id = v.login_id, login_enabled = true, password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby'
  FROM (VALUES ('5a1d0000-0000-4000-8002-000000000001'::uuid, 'E1001'), ('5a1d0000-0000-4000-8002-000000000002'::uuid, 'E1002'),
               ('5a1d0000-0000-4000-8102-000000000001'::uuid, 'E1003'), ('5a1d0000-0000-4000-8102-000000000002'::uuid, 'E1004')) AS v(id, login_id)
 WHERE s.id = v.id AND s.login_id IS NULL AND NOT EXISTS (SELECT 1 FROM company_staff o WHERE o.login_id = v.login_id);
SELECT setval('staff_login_seq', GREATEST((SELECT last_value FROM staff_login_seq), 1004));

-- Najma's team
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, skills, shift) VALUES
  ('5a1d0000-0000-4000-8202-000000000001', '5a1d0000-0000-4000-8000-000000000003', 'Lina Haddad', 'لينا حداد', '+974 5512 2001', 'Team leader',
   ARRAY['res_regular', 'res_move', 'deep_home', 'deep_kitchen', 'deep_bath'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "08:00", "to": "16:00"}'),
  ('5a1d0000-0000-4000-8202-000000000002', '5a1d0000-0000-4000-8000-000000000003', 'Rosa Cruz', 'روزا كروز', '+974 5512 2002', 'Cleaner',
   ARRAY['res_regular', 'deep_home'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "12:00", "to": "20:00"}')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- the sample bookings, made again with fresh dates
DELETE FROM booking_payments WHERE booking_id::text LIKE '5a1d0000-0000-4000-8203-%';
DELETE FROM reviews WHERE booking_id::text LIKE '5a1d0000-0000-4000-8203-%';
DELETE FROM attachments WHERE owner_type = 'booking' AND owner_id::text LIKE '5a1d0000-0000-4000-8203-%';
DELETE FROM bookings WHERE id::text LIKE '5a1d0000-0000-4000-8203-%';

INSERT INTO bookings (id, company_id, member_id, source, lang, customer_type, contact_name, contact_phone, contact_email, category_key, pricing, answers, instructions,
                      address_id, address, area_key, booking_type, preferred_date, time_window, start_at, end_at, time_confirmed_at, workers, hours, materials,
                      status, status_at, on_the_way_at, arrived_at, started_at, completed_at, cancelled_at, cancel_reason, estimate, subtotal, vat_amount, total,
                      payment_method, payment_status, terms_version, created_at)
SELECT v.id::uuid, COALESCE(v.company_id, (SELECT id FROM companies WHERE kind = 'cleany')), '5a1d0000-0000-4000-8201-000000000001', 'app', 'en', 'individual', 'Mariam Al Thani', '+97455123456', 'demo@cleany.qa',
       v.category, v.pricing, v.answers::jsonb, v.instructions, '5a1d0000-0000-4000-8201-000000000101',
       '{"zone": "66", "street": "Porto Arabia Drive", "building": "12", "buildingName": "Tower 12", "unit": "1504", "floor": "15", "lat": 25.3701, "lng": 51.5513, "propertyType": "apartment", "mapLink": "", "notes": "Ask the concierge for the lift card"}'::jsonb,
       'the_pearl', 'scheduled', (v.start_at AT TIME ZONE 'Asia/Qatar')::date, v.time_window,
       CASE WHEN v.confirmed THEN v.start_at END, CASE WHEN v.confirmed THEN v.start_at + make_interval(mins => (v.hours * 60)::int) END,
       CASE WHEN v.confirmed THEN v.created_at + interval '20 minutes' END, v.workers, v.hours, v.pricing = 'estimate',
       v.status, now(), v.on_the_way_at, v.arrived_at, v.started_at, v.completed_at, v.cancelled_at, v.cancel_reason,
       CASE WHEN v.total IS NULL THEN NULL ELSE jsonb_build_object('pricing', 'estimate', 'hours', v.hours, 'workers', v.workers, 'services', v.total - v.workers * v.hours * 10, 'materials', v.workers * v.hours * 10, 'vat', 0, 'total', v.total) END,
       v.total, 0, v.total, 'cash', v.payment_status, 1, v.created_at
  FROM (VALUES
    -- 1. New: waiting for Sidra to accept it at an exact time (the next working day's morning)
    ('5a1d0000-0000-4000-8203-000000000001', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 2, "size": 0, "workers": 2, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "weekly", "equipment": "cleany"}',
     'Please bring a ladder for the high shelves', pg_temp.qa(pg_temp.workday(1), '09:00'), 'morning', 3.0, 2, false, 'received', NULL::timestamptz, NULL::timestamptz, NULL::timestamptz, NULL::timestamptz, NULL::timestamptz, NULL, 282.0, 'due', now() - interval '25 minutes'),
    -- 2. Accepted at an exact time, no team yet (two working days ahead, afternoon)
    ('5a1d0000-0000-4000-8203-000000000002', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'deep_cleaning', 'estimate', '{"rooms": 3, "bathrooms": 2, "size": 140, "workers": 2, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.qa(pg_temp.workday(2), '13:00'), 'afternoon', 4.0, 2, true, 'confirmed', NULL, NULL, NULL, NULL, NULL, NULL, 488.0, 'due', now() - interval '1 day'),
    -- 3. Assigned for today (Maria, E1001): the Active tab
    ('5a1d0000-0000-4000-8203-000000000003', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 1, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.qa(0, '14:00'), 'afternoon', 3.0, 1, true, 'assigned', NULL, NULL, NULL, NULL, NULL, NULL, 141.0, 'due', now() - interval '2 days'),
    -- 4. Under way with Cleany's team (Ana, E1003)
    ('5a1d0000-0000-4000-8203-000000000004', NULL::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "monthly", "equipment": "cleany"}',
     NULL, pg_temp.qa(0, '09:00'), 'morning', 3.0, 1, true, 'in_progress', pg_temp.qa(0, '08:40'), pg_temp.qa(0, '09:02'), pg_temp.qa(0, '09:05'), NULL, NULL, NULL, 150.0, 'due', now() - interval '3 days'),
    -- 5. Done and paid in cash, not rated yet (Sidra, Joy)
    ('5a1d0000-0000-4000-8203-000000000005', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 2, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "weekly", "equipment": "cleany"}',
     NULL, pg_temp.qa(-2, '10:00'), 'morning', 3.0, 1, true, 'completed', pg_temp.qa(-2, '09:35'), pg_temp.qa(-2, '09:58'), pg_temp.qa(-2, '10:00'), pg_temp.qa(-2, '13:05'), NULL, NULL, 141.0, 'collected', now() - interval '6 days'),
    -- 6. Done, paid and rated (Cleany)
    ('5a1d0000-0000-4000-8203-000000000006', NULL::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 2, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.qa(-8, '09:00'), 'morning', 3.0, 1, true, 'completed', pg_temp.qa(-8, '08:30'), pg_temp.qa(-8, '08:55'), pg_temp.qa(-8, '09:00'), pg_temp.qa(-8, '12:10'), NULL, NULL, 150.0, 'collected', now() - interval '12 days'),
    -- 7. Cancelled at the customer's request, accepted by Sidra (no fee: early enough)
    ('5a1d0000-0000-4000-8203-000000000007', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.qa(pg_temp.workday(3), '16:00'), 'evening', 3.0, 1, true, 'cancelled', NULL, NULL, NULL, NULL, now() - interval '3 hours', 'Cancelled at the customer''s request', 141.0, 'void', now() - interval '2 days'),
    -- 8. AC repair (Cleany): Rahul inspected it yesterday, the final quotation waits for the customer (valid 3 days)
    ('5a1d0000-0000-4000-8203-000000000008', NULL::uuid, 'ac_maintenance', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "The bedroom AC blows warm air and drips water.", "started": "days", "urgency": "soon", "units": 1}',
     NULL, pg_temp.qa(-1, '14:00'), 'afternoon', 2.0, 1, false, 'quote_sent', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '3 days'),
    -- 9. AC service (Cleany): the site visit booked with Rahul (E1004), who records the inspection
    ('5a1d0000-0000-4000-8203-000000000009', NULL::uuid, 'ac_maintenance', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Yearly service for 3 split units.", "started": "unsure", "urgency": "flexible", "units": 3}',
     NULL, pg_temp.qa(pg_temp.workday(1), '14:00'), 'afternoon', 2.0, 1, false, 'visit_scheduled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '1 day'),
    -- 10. A leak repair request (Cleany, an inspection service): new, waiting for the company to book the visit
    ('5a1d0000-0000-4000-8203-000000000010', NULL::uuid, 'plumbing', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Water under the kitchen sink, the cabinet floor is wet.", "started": "today", "urgency": "urgent", "units": 1}',
     'The water valve is closed for now', pg_temp.qa(pg_temp.workday(1), '16:00'), 'evening', 2.0, 1, false, 'received', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '15 minutes')
  ) AS v(id, company_id, category, pricing, answers, instructions, start_at, time_window, hours, workers, confirmed, status, on_the_way_at, arrived_at, started_at, completed_at, cancelled_at, cancel_reason, total, payment_status, created_at)
 WHERE EXISTS (SELECT 1 FROM service_categories c WHERE c.key = v.category);

-- The services in each visit
INSERT INTO booking_lines (booking_id, type_key, name_en, name_ar, hours, rate, amount, sort_order)
SELECT b.id, l.type_key, t.name_en, t.name_ar, l.hours, l.rate, l.amount, 0
  FROM (VALUES
    ('5a1d0000-0000-4000-8203-000000000001', 'res_regular', 3.0, 37.0, 222.0), ('5a1d0000-0000-4000-8203-000000000002', 'deep_home', 4.0, 51.0, 408.0),
    ('5a1d0000-0000-4000-8203-000000000003', 'res_regular', 3.0, 37.0, 111.0), ('5a1d0000-0000-4000-8203-000000000004', 'res_regular', 3.0, 40.0, 120.0),
    ('5a1d0000-0000-4000-8203-000000000005', 'res_regular', 3.0, 37.0, 111.0), ('5a1d0000-0000-4000-8203-000000000006', 'res_regular', 3.0, 40.0, 120.0),
    ('5a1d0000-0000-4000-8203-000000000007', 'res_regular', 3.0, 37.0, 111.0), ('5a1d0000-0000-4000-8203-000000000008', 'ac_repair', NULL, NULL, NULL),
    ('5a1d0000-0000-4000-8203-000000000009', 'ac_service', NULL, NULL, NULL), ('5a1d0000-0000-4000-8203-000000000010', 'pl_leak', NULL, NULL, NULL)
  ) AS l(booking_id, type_key, hours, rate, amount)
  JOIN bookings b ON b.id = l.booking_id::uuid
  JOIN service_types t ON t.key = l.type_key;

-- The teams
INSERT INTO booking_assignments (booking_id, staff_id, assigned_by_type, assigned_at)
SELECT a.booking_id::uuid, a.staff_id::uuid, 'company_user', now() - interval '1 day'
  FROM (VALUES ('5a1d0000-0000-4000-8203-000000000003', '5a1d0000-0000-4000-8002-000000000001'), ('5a1d0000-0000-4000-8203-000000000004', '5a1d0000-0000-4000-8102-000000000001'),
               ('5a1d0000-0000-4000-8203-000000000005', '5a1d0000-0000-4000-8002-000000000002'), ('5a1d0000-0000-4000-8203-000000000006', '5a1d0000-0000-4000-8102-000000000001')) AS a(booking_id, staff_id)
 WHERE EXISTS (SELECT 1 FROM bookings b WHERE b.id = a.booking_id::uuid) AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = a.staff_id::uuid);

-- The timelines (the steps each went through)
INSERT INTO booking_events (booking_id, kind, status, actor_type, created_at)
SELECT b.id, 'status', e.status, e.actor, b.created_at + e.after
  FROM bookings b
  JOIN (VALUES
    ('received', 'customer', interval '0'), ('confirmed', 'company_user', interval '20 minutes'), ('assigned', 'company_user', interval '1 hour'),
    ('in_progress', 'staff', interval '2 hours'), ('completed', 'staff', interval '3 hours'), ('cancelled', 'company_user', interval '2 hours'),
    ('visit_scheduled', 'company_user', interval '30 minutes'), ('inspected', 'staff', interval '1 day'), ('quote_sent', 'staff', interval '1 day 1 hour')
  ) AS e(status, actor, after) ON
       e.status = 'received'
    OR (e.status = 'confirmed' AND b.status IN ('confirmed', 'assigned', 'in_progress', 'completed'))
    OR (e.status = 'assigned' AND b.status IN ('assigned', 'in_progress', 'completed'))
    OR (e.status = 'in_progress' AND b.status IN ('in_progress', 'completed'))
    OR (e.status = 'completed' AND b.status = 'completed')
    OR (e.status = 'cancelled' AND b.status = 'cancelled')
    OR (e.status = 'visit_scheduled' AND b.status IN ('visit_scheduled', 'inspected', 'quote_sent'))
    OR (e.status = 'inspected' AND b.status IN ('inspected', 'quote_sent'))
    OR (e.status = 'quote_sent' AND b.status = 'quote_sent')
 WHERE b.id::text LIKE '5a1d0000-0000-4000-8203-%';

-- Cash collected on the two done visits
INSERT INTO booking_payments (booking_id, kind, method, amount, status, recorded_by_type, created_at)
SELECT b.id, 'charge', 'cash', b.total, 'succeeded', 'staff', b.completed_at + interval '5 minutes'
  FROM bookings b WHERE b.id IN ('5a1d0000-0000-4000-8203-000000000005', '5a1d0000-0000-4000-8203-000000000006');

-- The rated one
INSERT INTO reviews (booking_id, company_id, member_id, rating, tags, comment, status, created_at)
SELECT b.id, b.company_id, b.member_id, 5, ARRAY['punctual', 'thorough'], 'Spotless, and on time. Thank you Ana!', 'published', b.completed_at + interval '1 day'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000006';

-- The cancellation request Sidra accepted
INSERT INTO cancellation_requests (booking_id, reason, note, fee_pct, fee_amount, status, decided_at, decided_by_type, created_at)
SELECT b.id, 'plans', 'We will be travelling that week', 0, 0, 'accepted', now() - interval '3 hours', 'company_user', now() - interval '5 hours'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000007';

-- The AC repair: the site visit done yesterday with its inspection, and the final quotation (valid 3 days)
INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, inspected_at, issue_en, findings, created_by_type)
SELECT b.id, pg_temp.qa(-1, '14:00'), pg_temp.qa(-1, '14:45'), '5a1d0000-0000-4000-8102-000000000002', 'done', pg_temp.qa(-1, '14:40'),
       'Low gas and a blocked drain line', 'The indoor unit''s drain pipe is blocked and the gas pressure is low.', 'company_user'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000008' AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = '5a1d0000-0000-4000-8102-000000000002');
INSERT INTO booking_quotes (booking_id, kind, amount, issue_en, work, materials, parts, labour, duration_value, duration_unit, valid_until, status, sent_by_type, sent_at)
SELECT b.id, 'final', 357.0, 'Low gas and a blocked drain line',
       '[{"en": "Clear the drain line and flush it"}, {"en": "Refill the gas (R410A) and check for leaks"}]'::jsonb,
       '[{"name": {"en": "R410A gas (1 kg)"}, "qty": 1, "price": 120, "amount": 120}, {"name": {"en": "Drain cleaner"}, "qty": 1, "price": 25, "amount": 25}]'::jsonb,
       145.0, 195.0, 2, 'hours', now() + interval '3 days', 'sent', 'company_user', now() - interval '20 hours'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000008';

-- The AC service: the site visit with Rahul on the next working day
INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, created_by_type)
SELECT b.id, pg_temp.qa(pg_temp.workday(1), '14:00'), pg_temp.qa(pg_temp.workday(1), '14:45'), '5a1d0000-0000-4000-8102-000000000002', 'scheduled', 'company_user'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000009' AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = '5a1d0000-0000-4000-8102-000000000002');
