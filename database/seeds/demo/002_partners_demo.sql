-- The partner program in the sample data (npm run db:seed:demo; never in production):
--   Sidra and Najma: their application, agreement (verified) and timeline; Sidra has a change to its published
--     profile waiting for Cleany (a new tagline).
--   Marjan: the agreement sent, ready to sign (hello@marjan.qa).
--   Rawda Technical Services: applied yesterday, waiting for review. Login hello@rawda.qa, password cleany123
--   Areej Pest Control: asked for its pest control licence. Login hello@areej.qa, password cleany123
-- Each one's CR certificate is the same sample PDF (database/seed-media-private/demo, copied into the private
-- uploads folder). Names, numbers and bank details are made up.
-- Every statement only adds what's missing, so this file can run again on a database that has the sample data.

-- Rawda and Areej are CP-2026-0004 and -0005, unless companies that signed up on this computer took those
-- numbers: then they get the next free ones
SELECT setval('company_ref_seq', GREATEST((SELECT last_value FROM company_ref_seq), 5));

INSERT INTO companies (id, kind, ref, legal_name, name_en, name_ar, cr_number, company_type, address, city, contact_name, contact_title,
                       contact_phone, contact_email, categories, areas, hours, emergency, employees, services_other,
                       partner_status, partner_status_at, account_status, commission_pct, settlement_days, profile_status, source,
                       applied_at, submitted_at, consent_at, created_at)
VALUES
  ('5a1d0000-0000-4000-8000-000000000004', 'partner',
   CASE WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = '5a1d0000-0000-4000-8000-000000000004')
         AND EXISTS (SELECT 1 FROM companies WHERE ref = 'CP-2026-0004')
        THEN 'CP-2026-' || lpad(nextval('company_ref_seq')::text, 4, '0') ELSE 'CP-2026-0004' END,
   'Rawda Technical Services W.L.L.', 'Rawda Technical Services', 'الروضة للخدمات الفنية',
   '201987', 'wll', 'Salwa Road, Building 88', 'doha', 'Khalid Al Marri', 'Operations manager', '+974 5512 0004', 'hello@rawda.qa',
   ARRAY['ac_maintenance', 'electrical_maintenance', 'plumbing'], ARRAY['al_waab', 'al_rayyan', 'al_gharrafa', 'education_city'],
   '{"days": "sat_thu", "from": "07:00", "to": "19:00"}', '24_7', '11_50', '',
   'submitted', now() - interval '1 day', 'pending', 15, 14, 'draft', 'team_app',
   now() - interval '1 day', now() - interval '1 day', now() - interval '1 day', now() - interval '2 days'),
  ('5a1d0000-0000-4000-8000-000000000005', 'partner',
   CASE WHEN NOT EXISTS (SELECT 1 FROM companies WHERE id = '5a1d0000-0000-4000-8000-000000000005')
         AND EXISTS (SELECT 1 FROM companies WHERE ref = 'CP-2026-0005')
        THEN 'CP-2026-' || lpad(nextval('company_ref_seq')::text, 4, '0') ELSE 'CP-2026-0005' END,
   'Areej Pest Control W.L.L.', 'Areej Pest Control', 'أريج لمكافحة الحشرات',
   '198765', 'wll', 'Industrial Area, Street 24', 'al_rayyan', 'Noura Al Sulaiti', 'Owner', '+974 5512 0005', 'hello@areej.qa',
   ARRAY['pest_control'], ARRAY['al_rayyan', 'al_waab', 'al_sadd', 'msheireb'],
   '{"days": "sun_thu", "from": "08:00", "to": "17:00"}', 'limited', '1_10', 'Bird control and disinfection',
   'info_required', now() - interval '20 hours', 'pending', 15, 14, 'draft', 'team_app',
   now() - interval '3 days', now() - interval '3 days', now() - interval '3 days', now() - interval '4 days')
ON CONFLICT (id) DO NOTHING;

-- The sample companies' application details the first demo file left out
UPDATE companies SET contact_title = 'General manager', employees = '11_50' WHERE id = '5a1d0000-0000-4000-8000-000000000001' AND employees IS NULL;
UPDATE companies SET contact_title = 'Owner', employees = '1_10' WHERE id = '5a1d0000-0000-4000-8000-000000000002' AND employees IS NULL;
UPDATE companies SET contact_title = 'Operations lead', employees = '1_10' WHERE id = '5a1d0000-0000-4000-8000-000000000003' AND employees IS NULL;

-- Sidra: a new tagline waiting for Cleany on its published profile (only the first time, before its timeline
-- below: once Cleany has published or returned it, it stays that way)
UPDATE companies
   SET profile_status = 'changes_in_review', profile_sent_at = now() - interval '2 hours',
       profile_changes = '{"taglineEn": "Homes and offices, spotless every week, with the same crew each time", "taglineAr": "منازل ومكاتب نظيفة كل أسبوع، مع الفريق نفسه في كل زيارة"}'::jsonb
 WHERE id = '5a1d0000-0000-4000-8000-000000000001' AND profile_changes IS NULL AND profile_status = 'published'
   AND NOT EXISTS (SELECT 1 FROM company_events e WHERE e.company_id = '5a1d0000-0000-4000-8000-000000000001');

INSERT INTO company_users (id, company_id, email, name, phone, role, status, password_hash, email_verified_at, lang, created_at) VALUES
  ('5a1d0000-0000-4000-8001-000000000004', '5a1d0000-0000-4000-8000-000000000004', 'hello@rawda.qa', 'Khalid Al Marri', '+974 5512 0004', 'owner', 'active',
   '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now() - interval '2 days', 'en', now() - interval '2 days'),
  ('5a1d0000-0000-4000-8001-000000000005', '5a1d0000-0000-4000-8000-000000000005', 'hello@areej.qa', 'Noura Al Sulaiti', '+974 5512 0005', 'owner', 'active',
   '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now() - interval '4 days', 'ar', now() - interval '4 days')
ON CONFLICT (id) DO NOTHING;

-- The documents: each company's CR certificate (one sample PDF), and Rawda's licence
INSERT INTO attachments (id, owner_type, owner_id, purpose, original_name, mime_type, size_bytes, storage, storage_key, company_user_id, created_at) VALUES
  ('5a1d0000-0000-4000-8007-000000000001', 'company', '5a1d0000-0000-4000-8000-000000000001', 'doc_cr', 'Sidra CR certificate.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', '5a1d0000-0000-4000-8001-000000000001', now() - interval '75 days'),
  ('5a1d0000-0000-4000-8007-000000000002', 'company', '5a1d0000-0000-4000-8000-000000000002', 'doc_cr', 'Marjan CR.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', '5a1d0000-0000-4000-8001-000000000003', now() - interval '6 days'),
  ('5a1d0000-0000-4000-8007-000000000003', 'company', '5a1d0000-0000-4000-8000-000000000003', 'doc_cr', 'Najma commercial registration.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', NULL, now() - interval '40 days'),
  ('5a1d0000-0000-4000-8007-000000000004', 'company', '5a1d0000-0000-4000-8000-000000000004', 'doc_cr', 'Rawda CR 2026.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', '5a1d0000-0000-4000-8001-000000000004', now() - interval '1 day'),
  ('5a1d0000-0000-4000-8007-000000000005', 'company', '5a1d0000-0000-4000-8000-000000000004', 'doc_license', 'Rawda civil defence licence.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', '5a1d0000-0000-4000-8001-000000000004', now() - interval '1 day'),
  ('5a1d0000-0000-4000-8007-000000000006', 'company', '5a1d0000-0000-4000-8000-000000000005', 'doc_cr', 'Areej CR.pdf', 'application/pdf', 760, 'private_local', 'demo/cr-sample.pdf', '5a1d0000-0000-4000-8001-000000000005', now() - interval '3 days')
ON CONFLICT (id) DO NOTHING;

-- The agreements: Sidra's and Najma's verified, Marjan's sent and waiting for its signature
INSERT INTO company_agreements (id, company_id, version, status, commission_pct, settlement_days, notice_days, term_months, start_date, sent_at,
                                signatory_name, signatory_title, legal_name, cr_number, address, bank_name, account_name, iban, swift,
                                signed_by, signed_at, verified_at, created_at)
VALUES
  ('5a1d0000-0000-4000-8006-000000000001', '5a1d0000-0000-4000-8000-000000000001', 1, 'verified', 15, 14, 30, 12, (now() - interval '68 days')::date, now() - interval '72 days',
   'Hamad Al Kuwari', 'General manager', 'Sidra Cleaning Services W.L.L.', '154321', 'Al Sadd Street, Building 12, Doha', 'Qatar National Bank',
   'Sidra Cleaning Services W.L.L.', 'QA78QNBA000000000123456789012', 'QNBAQAQA', '5a1d0000-0000-4000-8001-000000000001', now() - interval '71 days',
   now() - interval '70 days', now() - interval '72 days'),
  ('5a1d0000-0000-4000-8006-000000000003', '5a1d0000-0000-4000-8000-000000000003', 1, 'verified', 15, 14, 30, 12, (now() - interval '29 days')::date, now() - interval '35 days',
   'Mona Al Thani', 'Operations lead', 'Najma Home Services W.L.L.', '176543', 'Lusail Marina, Tower 3, Lusail', 'Qatar Islamic Bank',
   'Najma Home Services W.L.L.', 'QA63QISB000000000987654321098', NULL, NULL, now() - interval '33 days', now() - interval '31 days', now() - interval '35 days'),
  ('5a1d0000-0000-4000-8006-000000000002', '5a1d0000-0000-4000-8000-000000000002', 1, 'sent', 15, 14, 30, 12, (now() + interval '7 days')::date, now() - interval '2 days',
   NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, now() - interval '2 days')
ON CONFLICT (id) DO NOTHING;

-- The timelines
INSERT INTO company_events (company_id, kind, actor_type, actor_name, message, data, internal, created_at)
SELECT v.company_id::uuid, v.kind, v.actor_type, v.actor_name, v.message, v.data::jsonb, v.internal, now() - v.ago::interval
FROM (VALUES
  ('5a1d0000-0000-4000-8000-000000000001', 'applied', 'company_user', 'Hamad Al Kuwari', NULL, '{}', false, '75 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'review_started', 'admin', 'Cleany', NULL, '{}', false, '74 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'approved', 'admin', 'Cleany', NULL, '{}', false, '73 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'agreement_sent', 'admin', 'Cleany', NULL, '{"commissionPct": 15, "settlementDays": 14}', false, '72 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'agreement_signed', 'company_user', 'Hamad Al Kuwari', NULL, '{}', false, '71 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'agreement_verified', 'admin', 'Cleany', NULL, '{}', false, '70 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'deposit_confirmed', 'admin', 'Cleany', NULL, '{"amount": 500, "ref": "TX-2026-00001"}', false, '69 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'activated', 'admin', 'Cleany', NULL, '{}', false, '68 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'profile_sent', 'company_user', 'Hamad Al Kuwari', NULL, '{}', false, '67 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'profile_published', 'admin', 'Cleany', NULL, '{}', false, '66 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'deposit_confirmed', 'admin', 'Cleany', NULL, '{"amount": 500, "ref": "TX-2026-00008"}', false, '20 days'),
  ('5a1d0000-0000-4000-8000-000000000001', 'deposit_sent', 'company_user', 'Hamad Al Kuwari', NULL, '{"amount": 200, "ref": "TX-2026-00014"}', false, '5 hours'),
  ('5a1d0000-0000-4000-8000-000000000001', 'changes_sent', 'company_user', 'Hamad Al Kuwari', NULL, '{"fields": ["taglineEn", "taglineAr"]}', false, '2 hours'),
  ('5a1d0000-0000-4000-8000-000000000002', 'applied', 'company_user', 'Sara Al Mannai', NULL, '{}', false, '6 days'),
  ('5a1d0000-0000-4000-8000-000000000002', 'review_started', 'admin', 'Cleany', NULL, '{}', false, '5 days'),
  ('5a1d0000-0000-4000-8000-000000000002', 'note', 'admin', 'Cleany', 'CR checked on the MOCI site: valid until 2027.', '{}', true, '4 days'),
  ('5a1d0000-0000-4000-8000-000000000002', 'approved', 'admin', 'Cleany', NULL, '{}', false, '3 days'),
  ('5a1d0000-0000-4000-8000-000000000002', 'agreement_sent', 'admin', 'Cleany', 'Welcome to Cleany! Your agreement is ready to sign.', '{"commissionPct": 15, "settlementDays": 14}', false, '2 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'applied', 'system', 'cleany.qa', NULL, '{"source": "website"}', false, '40 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'approved', 'admin', 'Cleany', NULL, '{}', false, '36 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'agreement_sent', 'admin', 'Cleany', NULL, '{"commissionPct": 15, "settlementDays": 14}', false, '35 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'agreement_signed', 'system', 'Mona Al Thani', NULL, '{}', false, '33 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'agreement_verified', 'admin', 'Cleany', NULL, '{}', false, '31 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'deposit_confirmed', 'admin', 'Cleany', NULL, '{"amount": 750, "ref": "TX-2026-00015"}', false, '29 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'activated', 'admin', 'Cleany', NULL, '{}', false, '29 days'),
  ('5a1d0000-0000-4000-8000-000000000003', 'profile_published', 'admin', 'Cleany', NULL, '{}', false, '28 days'),
  ('5a1d0000-0000-4000-8000-000000000004', 'applied', 'company_user', 'Khalid Al Marri', NULL, '{}', false, '1 day'),
  ('5a1d0000-0000-4000-8000-000000000005', 'applied', 'company_user', 'Noura Al Sulaiti', NULL, '{}', false, '3 days'),
  ('5a1d0000-0000-4000-8000-000000000005', 'review_started', 'admin', 'Cleany', NULL, '{}', false, '2 days'),
  ('5a1d0000-0000-4000-8000-000000000005', 'info_requested', 'admin', 'Cleany',
   'Thank you for applying. Please upload your pest control licence from the Ministry of Municipality, and tell us which pesticides your team uses.',
   '{}', false, '20 hours')
) AS v (company_id, kind, actor_type, actor_name, message, data, internal, ago)
WHERE NOT EXISTS (SELECT 1 FROM company_events e WHERE e.company_id = v.company_id::uuid);

-- Their inboxes
INSERT INTO company_notices (company_id, kind, title_en, title_ar, body_en, body_ar, data, created_at)
SELECT v.company_id::uuid, v.kind, v.title_en, v.title_ar, v.body_en, v.body_ar, '{}'::jsonb, now() - v.ago::interval
FROM (VALUES
  ('5a1d0000-0000-4000-8000-000000000002', 'agreement_sent', 'Your agreement is ready to sign', 'اتفاقيتك جاهزة للتوقيع',
   'Read the Cleany Partnership Agreement, fill in your details and sign it online: Documents & agreement.',
   'اقرأ اتفاقية شراكة كليني، وأكمل بياناتك، ووقّعها إلكترونيًا من صفحة المستندات والاتفاقية.', '2 days'),
  ('5a1d0000-0000-4000-8000-000000000005', 'info_requested', 'We need a little more information', 'نحتاج إلى بعض المعلومات الإضافية',
   'Read the message from Cleany''s partnerships team and reply from Getting started.',
   'اقرأ رسالة فريق الشراكات في كليني وأرسل ردّك من صفحة البدء.', '20 hours')
) AS v (company_id, kind, title_en, title_ar, body_en, body_ar, ago)
WHERE NOT EXISTS (SELECT 1 FROM company_notices n WHERE n.company_id = v.company_id::uuid AND n.kind = v.kind);
