-- Test accounts for the customer app and the Team app (the mobile team's C2 and P4), with sample bookings in every
-- state. Never in production: only with the sample companies (npm run db:seed:demo; run-local.cmd adds it to a
-- database that has them). Password for all of them: cleany123.
--   Customer:   +974 5512 3456 (or demo@cleany.qa), mobile and email confirmed
--   Employees:  E1001 Maria Santos and E1002 Joy Mendoza (Sidra); E1003 Ana Reyes and E1004 Rahul Nair (Cleany's team,
--               Rahul is the AC technician; both also drive Cleany Shop's deliveries). An ID already taken in this
--               database is left as it is.
--   Company logins (from 001/003): ops@sidra.qa (Sidra owner), ops@cleany.qa (Cleany's own company)
-- The sample bookings and the unread notices are made again, with fresh dates, every time this file runs (the ones
-- below only, by their ids):
--   Sidra: a new home cleaning (received), one accepted (confirmed), a job for Maria (E1001) and one for Joy (E1002)
--          that they can start now, done and not rated yet, cancelled, a new sofa and carpet cleaning request (priced by
--          quotation) and another with the site visit booked with Joy.
--   Cleany: a new home cleaning, a job under way and another one Ana (E1003) can start now, done and rated, an AC
--          repair with its final quotation waiting, an AC service with the site visit booked (Rahul), an AC service
--          whose quotation was accepted, Rahul's job to start now, and a new leak repair request.
--   Unread notices for both companies' admins and the four employees.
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
-- In half an hour (on a 5-minute mark): a job the team can start now (from an hour before); and its time of day
CREATE OR REPLACE FUNCTION pg_temp.soon() RETURNS timestamptz AS $$
  SELECT to_timestamp(ceil(extract(epoch FROM now()) / 300) * 300) + interval '30 minutes'
$$ LANGUAGE sql STABLE;
CREATE OR REPLACE FUNCTION pg_temp.win(t timestamptz) RETURNS text AS $$
  SELECT CASE WHEN extract(hour FROM t AT TIME ZONE 'Asia/Qatar') < 12 THEN 'morning'
              WHEN extract(hour FROM t AT TIME ZONE 'Asia/Qatar') < 16 THEN 'afternoon' ELSE 'evening' END
$$ LANGUAGE sql STABLE;
-- The VAT rate (a percent) the quotations are worked out with
CREATE OR REPLACE FUNCTION pg_temp.vat(net numeric) RETURNS numeric AS $$
  SELECT round(net * COALESCE((SELECT (value->>'vat_rate')::numeric FROM platform_settings WHERE key = 'booking'), 0) / 100, 2)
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
-- Every run gives the test accounts their password back (cleany123), in case a test changed it
UPDATE company_staff SET login_enabled = true, password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby'
 WHERE (id, login_id) IN (('5a1d0000-0000-4000-8002-000000000001', 'E1001'), ('5a1d0000-0000-4000-8002-000000000002', 'E1002'),
                          ('5a1d0000-0000-4000-8102-000000000001', 'E1003'), ('5a1d0000-0000-4000-8102-000000000002', 'E1004'));
-- Cleany Mart (the mobile team's P57): Cleany's two test employees drive Cleany Shop's deliveries (any branch), with
-- their vehicles, plates and licences, so the Team app has its Available switch and the driver choice its drivers.
-- Set once: what Cleany's team changes on the member's page (Team → the member → Driver) stays.
UPDATE company_staff s SET is_driver = true, vehicle = v.vehicle, plate = v.plate, licence_no = v.licence_no, licence_expiry = v.expiry::date, available = true
  FROM (VALUES ('5a1d0000-0000-4000-8102-000000000001'::uuid, 'car', '234567', 'QL-31204', '2028-06-30'),
               ('5a1d0000-0000-4000-8102-000000000002'::uuid, 'van', '345678', 'QL-32519', '2027-09-30')) AS v(id, vehicle, plate, licence_no, expiry)
 WHERE s.id = v.id AND NOT s.is_driver AND s.vehicle IS NULL;
UPDATE members SET password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', status = 'active'
 WHERE id = '5a1d0000-0000-4000-8201-000000000001' AND email = 'demo@cleany.qa';
-- The Team app in Arabic: the test employees' job titles and the company logins' names
-- (every sample employee: B6, Grace too)
UPDATE company_staff SET job_title_ar = CASE job_title WHEN 'Team leader' THEN 'قائدة الفريق' WHEN 'Cleaner' THEN 'عاملة نظافة' WHEN 'Technician' THEN 'فني' WHEN 'Driver' THEN 'سائق' ELSE job_title_ar END
 WHERE id::text LIKE '5a1d0000-%' AND job_title_ar = '';
UPDATE company_users u SET name_ar = v.name_ar
  FROM (VALUES ('ops@sidra.qa', 'Hamad Al Kuwari', 'حمد الكواري'), ('desk@sidra.qa', 'Reem Haddad', 'ريم حداد'), ('ops@cleany.qa', 'Noura Al Sulaiti', 'نورة السليطي')) AS v(email, name, name_ar)
 WHERE u.email = v.email AND u.name = v.name AND u.name_ar = '';

-- Joy also cleans sofas and carpets (Sidra's service priced by quotation), so she can take its site visits
UPDATE company_staff SET skills = array_append(skills, 'deep_upholstery')
 WHERE id = '5a1d0000-0000-4000-8002-000000000002' AND NOT ('deep_upholstery' = ANY (skills));

-- Rahul (Cleany's technician) does every plumbing service Cleany lists, so each can be booked in the test data (C137;
-- Cleany's real team: Team → skills, C131)
UPDATE company_staff SET skills = ARRAY(SELECT DISTINCT unnest(skills || ARRAY['pl_leak', 'pl_block', 'pl_heater', 'pl_fixtures', 'pl_pump']))
 WHERE id = '5a1d0000-0000-4000-8102-000000000002' AND NOT (skills @> ARRAY['pl_leak', 'pl_block', 'pl_heater', 'pl_fixtures', 'pl_pump']);

-- Cleany's sample team for every other service it lists (C152, 16 November): with only Ana and Rahul, 37 services had
-- nobody trained and couldn't be booked. Test data, removed at go-live with the rest; Cleany's real staff go in the
-- company dashboard (Team) before launch. One of them cleans homes until 8 PM, for Cleany's evenings.
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, job_title_ar, skills, shift)
SELECT v.id::uuid, c.id, v.name, v.name_ar, v.phone, v.title, v.title_ar, v.skills, v.shift::jsonb
  FROM companies c,
       (VALUES
         ('5a1d0000-0000-4000-8102-000000000003', 'Sample: Maribel Santos', 'عينة: ماريبل سانتوس', '+974 5500 0203', 'Cleaner', 'عاملة نظافة',
          ARRAY['res_regular', 'res_move', 'res_postfinish', 'deep_home', 'deep_kitchen', 'deep_bath', 'com_shop', 'com_restaurant', 'com_building', 'com_facade', 'com_hospital', 'off_regular', 'off_deep'],
          '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "12:00", "to": "20:00"}'),
         ('5a1d0000-0000-4000-8102-000000000004', 'Sample: Omar Haddad', 'عينة: عمر حداد', '+974 5500 0204', 'Technician', 'فني',
          ARRAY['el_power', 'el_lights', 'el_sockets', 'el_wiring', 'ac_gas', 'ac_install', 'ac_duct', 'fm_integrated', 'fm_hard', 'fm_soft', 'fm_pools'],
          '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "18:00"}'),
         ('5a1d0000-0000-4000-8102-000000000005', 'Sample: Bilal Khan', 'عينة: بلال خان', '+974 5500 0205', 'Technician', 'فني',
          ARRAY['gr_carpentry', 'gr_painting', 'gr_aluminium', 'gr_floors', 'gr_ceilings', 'gr_civil', 'gr_appliance', 'gr_other', 'pc_general', 'pc_bedbugs', 'pc_rodents', 'pc_termites', 'pc_flying'],
          '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "18:00"}'),
         ('5a1d0000-0000-4000-8102-000000000006', 'Sample: Joseph Mensah', 'عينة: جوزيف منساه', '+974 5500 0206', 'Team member', 'عضو الفريق',
          ARRAY['ot_hospitality', 'ot_carwash', 'ot_babysitting', 'ot_parking', 'ot_other'],
          '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "10:00", "to": "20:00"}')
       ) AS v(id, name, name_ar, phone, title, title_ar, skills, shift)
 WHERE c.kind = 'cleany' AND c.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;

-- Najma's team
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, skills, shift) VALUES
  ('5a1d0000-0000-4000-8202-000000000001', '5a1d0000-0000-4000-8000-000000000003', 'Lina Haddad', 'لينا حداد', '+974 5512 2001', 'Team leader',
   ARRAY['res_regular', 'res_move', 'deep_home', 'deep_kitchen', 'deep_bath'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "08:00", "to": "16:00"}'),
  ('5a1d0000-0000-4000-8202-000000000002', '5a1d0000-0000-4000-8000-000000000003', 'Rosa Cruz', 'روزا كروز', '+974 5512 2002', 'Cleaner',
   ARRAY['res_regular', 'deep_home'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu", "fri"], "from": "12:00", "to": "20:00"}')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- the sample bookings, made again with fresh dates
-- The notices about the sample bookings go too (P57): the bookings come back with the same ids and new references, so
-- an older notice would name one order and open another
DELETE FROM company_notices WHERE data->>'bookingId' LIKE '5a1d0000-0000-4000-8203-%';
DELETE FROM staff_notices WHERE data->>'bookingId' LIKE '5a1d0000-0000-4000-8203-%';
DELETE FROM notifications WHERE data->>'bookingId' LIKE '5a1d0000-0000-4000-8203-%';
-- And the order notices written before 12-hour times (P50, 16 November): test data only, this file never runs on a
-- server with real customers
DELETE FROM company_notices WHERE data ? 'bookingId' AND created_at < '2026-11-16T00:00:00+03:00';
DELETE FROM staff_notices WHERE data ? 'bookingId' AND created_at < '2026-11-16T00:00:00+03:00';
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
    -- 3. Assigned for today (Maria, E1001), in half an hour: she can start it now (the Active tab)
    ('5a1d0000-0000-4000-8203-000000000003', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 1, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.soon(), pg_temp.win(pg_temp.soon()), 3.0, 1, true, 'assigned', NULL, NULL, NULL, NULL, NULL, NULL, 141.0, 'due', now() - interval '2 days'),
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
     NULL, pg_temp.qa(pg_temp.workday(2), '14:00'), 'afternoon', 2.0, 1, false, 'quote_sent', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '3 days'),
    -- 9. AC service (Cleany): the site visit booked with Rahul (E1004), who records the inspection
    ('5a1d0000-0000-4000-8203-000000000009', NULL::uuid, 'ac_maintenance', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Yearly service for 3 split units.", "started": "unsure", "urgency": "flexible", "units": 3}',
     NULL, pg_temp.qa(pg_temp.workday(1), '14:00'), 'afternoon', 2.0, 1, false, 'visit_scheduled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '1 day'),
    -- 10. A leak repair request (Cleany, an inspection service): new, waiting for the company to book the visit
    ('5a1d0000-0000-4000-8203-000000000010', NULL::uuid, 'plumbing', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Water under the kitchen sink, the cabinet floor is wet.", "started": "today", "urgency": "urgent", "units": 1}',
     'The water valve is closed for now', pg_temp.qa(pg_temp.workday(1), '16:00'), 'evening', 2.0, 1, false, 'received', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '15 minutes'),
    -- 11. Sidra: a sofa and carpet cleaning request (priced by quotation), new: waiting for Sidra to book the site visit
    ('5a1d0000-0000-4000-8203-000000000011', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'deep_cleaning', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "A 3-seat fabric sofa with coffee stains, and a 2 x 3 m rug.", "started": "days", "urgency": "soon", "units": 2}',
     NULL, pg_temp.qa(pg_temp.workday(1), '11:00'), 'morning', 2.0, 1, false, 'received', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '20 minutes'),
    -- 12. Sidra: a mattress and carpet cleaning request with the site visit booked with Joy (E1002)
    ('5a1d0000-0000-4000-8203-000000000012', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'deep_cleaning', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Two king-size mattresses and the majlis carpet.", "started": "unsure", "urgency": "flexible", "units": 3}',
     NULL, pg_temp.qa(pg_temp.workday(2), '10:00'), 'morning', 2.0, 1, false, 'visit_scheduled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '1 day'),
    -- 13. Sidra: assigned to Joy (E1002) in half an hour: she can start it now
    ('5a1d0000-0000-4000-8203-000000000013', '5a1d0000-0000-4000-8000-000000000001'::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.soon(), pg_temp.win(pg_temp.soon()), 3.0, 1, true, 'assigned', NULL, NULL, NULL, NULL, NULL, NULL, 141.0, 'due', now() - interval '1 day'),
    -- 14. Cleany: assigned to Ana (E1003) in half an hour: she can start it now
    ('5a1d0000-0000-4000-8203-000000000014', NULL::uuid, 'residential_cleaning', 'estimate', '{"rooms": 1, "bathrooms": 1, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "once", "equipment": "cleany"}',
     NULL, pg_temp.soon(), pg_temp.win(pg_temp.soon()), 3.0, 1, true, 'assigned', NULL, NULL, NULL, NULL, NULL, NULL, 150.0, 'due', now() - interval '1 day'),
    -- 15. Cleany: an AC service whose final quotation the customer accepted, assigned to Rahul (E1004) in half an hour
    ('5a1d0000-0000-4000-8203-000000000015', NULL::uuid, 'ac_maintenance', 'quote', '{"workers": "auto", "hours": {}, "materials": "company", "wantsQuote": true, "propertyType": "apartment", "description": "Two split units cool badly; the yearly service is due.", "started": "weeks", "urgency": "soon", "units": 2}',
     NULL, pg_temp.soon(), pg_temp.win(pg_temp.soon()), 2.0, 1, true, 'assigned', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'due', now() - interval '4 days'),
    -- 16. Cleany: a new home cleaning, waiting for Cleany to accept it (the next working day's morning)
    ('5a1d0000-0000-4000-8203-000000000016', NULL::uuid, 'residential_cleaning', 'estimate', '{"rooms": 2, "bathrooms": 2, "size": 0, "workers": 1, "hours": {}, "materials": "company", "wantsQuote": false, "propertyType": "apartment", "frequency": "weekly", "equipment": "cleany"}',
     'Please call me when you arrive', pg_temp.qa(pg_temp.workday(1), '10:00'), 'morning', 3.0, 1, false, 'received', NULL, NULL, NULL, NULL, NULL, NULL, 150.0, 'due', now() - interval '10 minutes')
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
    ('5a1d0000-0000-4000-8203-000000000009', 'ac_service', NULL, NULL, NULL), ('5a1d0000-0000-4000-8203-000000000010', 'pl_leak', NULL, NULL, NULL),
    ('5a1d0000-0000-4000-8203-000000000011', 'deep_upholstery', NULL, NULL, NULL), ('5a1d0000-0000-4000-8203-000000000012', 'deep_upholstery', NULL, NULL, NULL),
    ('5a1d0000-0000-4000-8203-000000000013', 'res_regular', 3.0, 37.0, 111.0), ('5a1d0000-0000-4000-8203-000000000014', 'res_regular', 3.0, 40.0, 120.0),
    ('5a1d0000-0000-4000-8203-000000000015', 'ac_service', NULL, NULL, NULL), ('5a1d0000-0000-4000-8203-000000000016', 'res_regular', 3.0, 40.0, 120.0)
  ) AS l(booking_id, type_key, hours, rate, amount)
  JOIN bookings b ON b.id = l.booking_id::uuid
  JOIN service_types t ON t.key = l.type_key;

-- The teams
INSERT INTO booking_assignments (booking_id, staff_id, assigned_by_type, assigned_at)
SELECT a.booking_id::uuid, a.staff_id::uuid, 'company_user', now() - interval '1 day'
  FROM (VALUES ('5a1d0000-0000-4000-8203-000000000003', '5a1d0000-0000-4000-8002-000000000001'), ('5a1d0000-0000-4000-8203-000000000004', '5a1d0000-0000-4000-8102-000000000001'),
               ('5a1d0000-0000-4000-8203-000000000005', '5a1d0000-0000-4000-8002-000000000002'), ('5a1d0000-0000-4000-8203-000000000006', '5a1d0000-0000-4000-8102-000000000001'),
               ('5a1d0000-0000-4000-8203-000000000013', '5a1d0000-0000-4000-8002-000000000002'), ('5a1d0000-0000-4000-8203-000000000014', '5a1d0000-0000-4000-8102-000000000001'),
               ('5a1d0000-0000-4000-8203-000000000015', '5a1d0000-0000-4000-8102-000000000002')) AS a(booking_id, staff_id)
 WHERE EXISTS (SELECT 1 FROM bookings b WHERE b.id = a.booking_id::uuid) AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = a.staff_id::uuid);

-- The timelines (the steps each went through)
INSERT INTO booking_events (booking_id, kind, status, actor_type, created_at)
SELECT b.id, 'status', e.status, e.actor, b.created_at + e.after
  FROM bookings b
  JOIN (VALUES
    ('received', 'customer', interval '0'), ('confirmed', 'company_user', interval '20 minutes'), ('assigned', 'company_user', interval '1 hour'),
    ('in_progress', 'staff', interval '2 hours'), ('completed', 'staff', interval '3 hours'), ('cancelled', 'company_user', interval '2 hours'),
    ('visit_scheduled', 'company_user', interval '30 minutes'), ('inspected', 'staff', interval '1 day'), ('quote_sent', 'staff', interval '1 day 1 hour'),
    ('quote_accepted', 'customer', interval '1 day 3 hours')
  ) AS e(status, actor, after) ON
       e.status = 'received'
    OR (e.status = 'confirmed' AND b.status IN ('confirmed', 'assigned', 'in_progress', 'completed'))
    OR (e.status = 'assigned' AND b.status IN ('assigned', 'in_progress', 'completed'))
    OR (e.status = 'in_progress' AND b.status IN ('in_progress', 'completed'))
    OR (e.status = 'completed' AND b.status = 'completed')
    OR (e.status = 'cancelled' AND b.status = 'cancelled')
    -- a quoted request's own steps, before its work is booked
    OR (e.status = 'visit_scheduled' AND b.pricing = 'quote' AND b.status IN ('visit_scheduled', 'inspected', 'quote_sent', 'quote_accepted', 'confirmed', 'assigned'))
    OR (e.status = 'inspected' AND b.pricing = 'quote' AND b.status IN ('inspected', 'quote_sent', 'quote_accepted', 'confirmed', 'assigned'))
    OR (e.status = 'quote_sent' AND b.pricing = 'quote' AND b.status IN ('quote_sent', 'quote_accepted', 'confirmed', 'assigned'))
    OR (e.status = 'quote_accepted' AND b.pricing = 'quote' AND b.status IN ('quote_accepted', 'confirmed', 'assigned'))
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
SELECT b.id, 'final', 340.0 + pg_temp.vat(340.0), 'Low gas and a blocked drain line',
       '[{"en": "Clear the drain line and flush it"}, {"en": "Refill the gas (R410A) and check for leaks"}]'::jsonb,
       '[{"name": {"en": "R410A gas (1 kg)"}, "qty": 1, "price": 120, "amount": 120}, {"name": {"en": "Drain cleaner"}, "qty": 1, "price": 25, "amount": 25}]'::jsonb,
       145.0, 195.0, 2, 'hours', pg_temp.qa(-1, '15:30') + interval '3 days', 'sent', 'company_user', pg_temp.qa(-1, '15:30')
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000008';

-- The AC service: the site visit with Rahul on the next working day
INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, created_by_type)
SELECT b.id, pg_temp.qa(pg_temp.workday(1), '14:00'), pg_temp.qa(pg_temp.workday(1), '14:45'), '5a1d0000-0000-4000-8102-000000000002', 'scheduled', 'company_user'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000009' AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = '5a1d0000-0000-4000-8102-000000000002');

-- Sidra's mattress and carpet cleaning: the site visit with Joy two working days ahead
INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, created_by_type)
SELECT b.id, pg_temp.qa(pg_temp.workday(2), '10:00'), pg_temp.qa(pg_temp.workday(2), '10:45'), '5a1d0000-0000-4000-8002-000000000002', 'scheduled', 'company_user'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000012' AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = '5a1d0000-0000-4000-8002-000000000002');

-- The accepted AC service: Rahul's site visit three days ago, the final quotation the customer accepted two days ago,
-- and the booking's price from it
INSERT INTO booking_site_visits (booking_id, start_at, end_at, staff_id, status, inspected_at, issue_en, findings, created_by_type)
SELECT b.id, pg_temp.qa(-3, '14:00'), pg_temp.qa(-3, '14:45'), '5a1d0000-0000-4000-8102-000000000002', 'done', pg_temp.qa(-3, '14:40'),
       'Dirty coils and filters', 'Both units have clogged filters and dirty coils; the gas pressure is fine.', 'company_user'
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000015' AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = '5a1d0000-0000-4000-8102-000000000002');
INSERT INTO booking_quotes (booking_id, kind, amount, issue_en, work, materials, parts, labour, duration_value, duration_unit, valid_until, status, sent_by_type, sent_at, decided_at)
SELECT b.id, 'final', 210.0 + pg_temp.vat(210.0), 'Dirty coils and filters',
       '[{"en": "Clean the filters, coils and drain lines of both units"}, {"en": "Check the gas pressure and the thermostats"}]'::jsonb,
       '[{"name": {"en": "Coil cleaner"}, "qty": 2, "price": 15, "amount": 30}]'::jsonb,
       30.0, 180.0, 2, 'hours', pg_temp.qa(-3, '16:00') + interval '3 days', 'accepted', 'company_user', pg_temp.qa(-3, '16:00'), pg_temp.qa(-2, '10:00')
  FROM bookings b WHERE b.id = '5a1d0000-0000-4000-8203-000000000015';
UPDATE bookings b SET subtotal = 210.0, vat_amount = pg_temp.vat(210.0), total = 210.0 + pg_temp.vat(210.0), time_confirmed_at = pg_temp.qa(-2, '10:20')
 WHERE b.id = '5a1d0000-0000-4000-8203-000000000015';

-- A quoted request's steps at the times of its site visit and its quotation: the inspection when it was recorded, the
-- quotation when it was sent, then the customer's acceptance and the work booked
UPDATE booking_events e
   SET created_at = COALESCE(CASE e.status WHEN 'inspected' THEN v.inspected_at WHEN 'quote_sent' THEN q.sent_at WHEN 'quote_accepted' THEN q.decided_at
                                           WHEN 'confirmed' THEN q.decided_at + interval '20 minutes' WHEN 'assigned' THEN q.decided_at + interval '1 hour' END,
                             e.created_at)
  FROM bookings b
  JOIN booking_site_visits v ON v.booking_id = b.id AND v.status = 'done'
  JOIN booking_quotes q ON q.booking_id = b.id AND q.kind = 'final'
 WHERE e.booking_id = b.id AND b.id::text LIKE '5a1d0000-0000-4000-8203-%' AND b.pricing = 'quote';

-- The other steps at the booking's own times (C159: the timeline agrees with confirmed, started, completed, cancelled)
UPDATE booking_events e
   SET created_at = COALESCE(CASE e.status WHEN 'confirmed' THEN b.time_confirmed_at WHEN 'assigned' THEN b.time_confirmed_at + interval '40 minutes'
                                           WHEN 'in_progress' THEN b.started_at WHEN 'completed' THEN b.completed_at WHEN 'cancelled' THEN b.cancelled_at END,
                             e.created_at)
  FROM bookings b
 WHERE e.booking_id = b.id AND b.id::text LIKE '5a1d0000-0000-4000-8203-%' AND b.pricing = 'estimate';

-- ---------------------------------------------------------------- unread notices (made again every time)
DELETE FROM company_notices WHERE id::text LIKE '5a1d0000-0000-4000-8204-%';
DELETE FROM staff_notices WHERE id::text LIKE '5a1d0000-0000-4000-8205-%';

-- The admins' bell: the new orders, and Cleany's rating
INSERT INTO company_notices (id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT n.id::uuid, b.company_id, n.kind, n.title_en, n.title_ar, b.ref || ': ' || n.body_en, b.ref || ': ' || n.body_ar, jsonb_build_object('bookingId', b.id), now() - n.ago::interval
  FROM (VALUES
    ('5a1d0000-0000-4000-8204-000000000001', '5a1d0000-0000-4000-8203-000000000001', 'order_new', 'New order', 'طلب جديد', 'accept it at an exact arrival time.', 'اقبله وحدّد موعد الوصول.', '25 minutes'),
    ('5a1d0000-0000-4000-8204-000000000002', '5a1d0000-0000-4000-8203-000000000011', 'order_new', 'New order', 'طلب جديد', 'book the site visit.', 'احجز زيارة الموقع.', '20 minutes'),
    ('5a1d0000-0000-4000-8204-000000000003', '5a1d0000-0000-4000-8203-000000000010', 'order_new', 'New order', 'طلب جديد', 'book the site visit.', 'احجز زيارة الموقع.', '15 minutes'),
    ('5a1d0000-0000-4000-8204-000000000004', '5a1d0000-0000-4000-8203-000000000016', 'order_new', 'New order', 'طلب جديد', 'accept it at an exact arrival time.', 'اقبله وحدّد موعد الوصول.', '10 minutes'),
    ('5a1d0000-0000-4000-8204-000000000005', '5a1d0000-0000-4000-8203-000000000006', 'review_added', 'New rating', 'تقييم جديد', 'the customer rated the visit 5/5.', 'قيّم العميل الزيارة 5/5.', '2 hours')
  ) AS n(id, booking_id, kind, title_en, title_ar, body_en, body_ar, ago)
  JOIN bookings b ON b.id = n.booking_id::uuid;

-- The employees' bell: their jobs and site visits
INSERT INTO staff_notices (id, staff_id, company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT n.id::uuid, s.id, s.company_id, n.kind, n.title_en, n.title_ar,
       -- The time as the server writes it (12-hour): "Sun 15 Nov, 3:45 PM" / "الأحد، 15 نوفمبر، 3:45 م"
       b.ref || ', ' || to_char(w.at AT TIME ZONE 'Asia/Qatar', 'Dy FMDD Mon, FMHH12:MI AM') || ': ' || n.body_en,
       b.ref || '، ' || (ARRAY['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'])[extract(dow FROM w.at AT TIME ZONE 'Asia/Qatar')::int + 1]
         || '، ' || to_char(w.at AT TIME ZONE 'Asia/Qatar', 'FMDD') || ' '
         || (ARRAY['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'])[extract(month FROM w.at AT TIME ZONE 'Asia/Qatar')::int]
         || '، ' || to_char(w.at AT TIME ZONE 'Asia/Qatar', 'FMHH12:MI') || CASE WHEN extract(hour FROM w.at AT TIME ZONE 'Asia/Qatar') < 12 THEN ' ص' ELSE ' م' END
         || ': ' || n.body_ar,
       jsonb_build_object('bookingId', b.id, 'ref', b.ref, 'start', w.at), now() - n.ago::interval
  FROM (VALUES
    ('5a1d0000-0000-4000-8205-000000000001', '5a1d0000-0000-4000-8002-000000000001', '5a1d0000-0000-4000-8203-000000000003', 'job_assigned', 'New job', 'مهمة جديدة', 'you''re on the team.', 'أنت ضمن الفريق.', '1 hour'),
    ('5a1d0000-0000-4000-8205-000000000002', '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8203-000000000013', 'job_assigned', 'New job', 'مهمة جديدة', 'you''re on the team.', 'أنت ضمن الفريق.', '1 hour'),
    ('5a1d0000-0000-4000-8205-000000000003', '5a1d0000-0000-4000-8002-000000000002', '5a1d0000-0000-4000-8203-000000000012', 'visit_assigned', 'New site visit', 'زيارة موقع جديدة', 'inspect it and send the quotation.', 'عاين الموقع وأرسل عرض السعر.', '50 minutes'),
    ('5a1d0000-0000-4000-8205-000000000004', '5a1d0000-0000-4000-8102-000000000001', '5a1d0000-0000-4000-8203-000000000014', 'job_assigned', 'New job', 'مهمة جديدة', 'you''re on the team.', 'أنت ضمن الفريق.', '1 hour'),
    ('5a1d0000-0000-4000-8205-000000000005', '5a1d0000-0000-4000-8102-000000000002', '5a1d0000-0000-4000-8203-000000000015', 'job_assigned', 'New job', 'مهمة جديدة', 'you''re on the team.', 'أنت ضمن الفريق.', '1 hour'),
    ('5a1d0000-0000-4000-8205-000000000006', '5a1d0000-0000-4000-8102-000000000002', '5a1d0000-0000-4000-8203-000000000009', 'visit_assigned', 'New site visit', 'زيارة موقع جديدة', 'inspect it and send the quotation.', 'عاين الموقع وأرسل عرض السعر.', '50 minutes')
  ) AS n(id, staff_id, booking_id, kind, title_en, title_ar, body_en, body_ar, ago)
  JOIN company_staff s ON s.id = n.staff_id::uuid
  JOIN bookings b ON b.id = n.booking_id::uuid
  CROSS JOIN LATERAL (SELECT COALESCE((SELECT v.start_at FROM booking_site_visits v WHERE v.booking_id = b.id AND v.status = 'scheduled' AND n.kind = 'visit_assigned' LIMIT 1), b.start_at) AS at) w;

-- Cleany Shop's sample drivers Rashid and Imran (Cleany Shop -> Delivery & drivers, seeds/demo/004) as Cleany's team
-- members (26 November 2026), so they sign in to the Team app and deliver: Rashid E1005, Imran E1006 (another ID when
-- that one is taken), password cleany123, vans with their plates. Test data, removed at go-live with the rest.
INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, job_title_ar, skills, shift)
SELECT v.id::uuid, c.id, v.name, v.name_ar, v.phone, 'Driver', 'سائق', '{}', '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "20:00"}'::jsonb
  FROM companies c,
       (VALUES ('5a1d0000-0000-4000-8102-000000000007', 'Rashid', 'راشد', '+974 5550 1201'),
               ('5a1d0000-0000-4000-8102-000000000008', 'Imran', 'عمران', '+974 5550 1202')) AS v(id, name, name_ar, phone)
 WHERE c.kind = 'cleany' AND c.deleted_at IS NULL
ON CONFLICT (id) DO NOTHING;
SELECT setval('staff_login_seq', GREATEST((SELECT last_value FROM staff_login_seq), 1006));
UPDATE company_staff s
   SET login_id = CASE WHEN NOT EXISTS (SELECT 1 FROM company_staff o WHERE o.login_id = v.login_id) THEN v.login_id ELSE 'E' || nextval('staff_login_seq') END
  FROM (VALUES ('5a1d0000-0000-4000-8102-000000000007'::uuid, 'E1005'), ('5a1d0000-0000-4000-8102-000000000008'::uuid, 'E1006')) AS v(id, login_id)
 WHERE s.id = v.id AND s.login_id IS NULL;
UPDATE company_staff SET login_enabled = true, password_hash = '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby'
 WHERE id IN ('5a1d0000-0000-4000-8102-000000000007', '5a1d0000-0000-4000-8102-000000000008');
UPDATE company_staff s SET is_driver = true, vehicle = 'van', plate = v.plate, available = true
  FROM (VALUES ('5a1d0000-0000-4000-8102-000000000007'::uuid, '123456'), ('5a1d0000-0000-4000-8102-000000000008'::uuid, '234567')) AS v(id, plate)
 WHERE s.id = v.id AND NOT s.is_driver AND s.vehicle IS NULL;
UPDATE shop_drivers d SET staff_id = v.staff_id::uuid
  FROM (VALUES ('Rashid', '5a1d0000-0000-4000-8102-000000000007'), ('Imran', '5a1d0000-0000-4000-8102-000000000008')) AS v(name, staff_id)
 WHERE d.name = v.name AND d.deleted_at IS NULL AND d.staff_id IS NULL
   AND EXISTS (SELECT 1 FROM company_staff s WHERE s.id = v.staff_id::uuid)
   AND NOT EXISTS (SELECT 1 FROM shop_drivers o WHERE o.staff_id = v.staff_id::uuid AND o.deleted_at IS NULL);
