-- Cleany's own company dashboard (/company): a login for its operations team and two team members.
-- ops@cleany.qa, password cleany123 (the same sample password as the partners').
INSERT INTO company_users (id, company_id, email, name, phone, role, status, password_hash, email_verified_at, lang, created_at)
SELECT '5a1d0000-0000-4000-8101-000000000001', id, 'ops@cleany.qa', 'Noura Al Sulaiti', '+974 5500 0101', 'owner', 'active',
       '$2b$12$yxld5D.8kzYEUy9XvfG94eQ8jEhuaixNhBJTQ7tIzsJnvot20QBby', now(), 'en', now()
  FROM companies WHERE kind = 'cleany'
ON CONFLICT (id) DO NOTHING;

INSERT INTO company_staff (id, company_id, name, name_ar, phone, job_title, skills, shift)
SELECT v.id::uuid, c.id, v.name, v.name_ar, v.phone, v.title, v.skills, v.shift::jsonb
  FROM companies c,
       (VALUES
         ('5a1d0000-0000-4000-8102-000000000001', 'Ana Reyes', 'آنا رييس', '+974 5500 0201', 'Team leader',
          ARRAY['res_regular', 'res_move', 'deep_home', 'deep_kitchen', 'deep_bath'], '{"days": ["sat", "sun", "mon", "tue", "wed", "thu"], "from": "08:00", "to": "17:00"}'),
         ('5a1d0000-0000-4000-8102-000000000002', 'Rahul Nair', 'راهول ناير', '+974 5500 0202', 'Technician',
          ARRAY['ac_service', 'ac_repair', 'pl_leak', 'pl_block'], '{"days": ["sun", "mon", "tue", "wed", "thu", "fri"], "from": "12:00", "to": "20:00"}')
       ) AS v(id, name, name_ar, phone, title, skills, shift)
 WHERE c.kind = 'cleany'
ON CONFLICT (id) DO NOTHING;
