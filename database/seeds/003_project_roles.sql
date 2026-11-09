-- Cleany's roles besides Super Admin and Admin. Their starting permissions are in 004_cleany_permissions.sql
-- (only filled in the first time); after that they're changed on the dashboard's Permissions page.
INSERT INTO roles (key, name_en, name_ar, description_en, description_ar, sort_order) VALUES
  ('operations',   'Operations',   'العمليات', 'Bookings, schedules, Cleany''s team, support requests and shop orders.', 'الحجوزات والمواعيد وفريق كليني وطلبات الدعم وطلبات المتجر.', 30),
  ('sales',        'Sales',        'المبيعات', 'Bookings, customers, inquiries, visitors and reports.',                  'الحجوزات والعملاء والاستفسارات والزوار والتقارير.',          40),
  ('partnerships', 'Partnerships', 'الشراكات', 'Partner applications and companies; sees their wallets.',              'طلبات الشركاء والشركات، مع الاطلاع على محافظها.',            50),
  ('finance',      'Finance',      'المالية',  'Wallets, transfers, payouts, refunds and reports.',                    'المحافظ والتحويلات والدفعات والمبالغ المستردة والتقارير.',  60),
  ('editor',       'Editor',       'المحرر',   'Website and app content, help and legal pages.',                       'محتوى الموقع والتطبيق وصفحات المساعدة والشروط.',            70)
ON CONFLICT (key) DO UPDATE
  SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar,
      description_en = EXCLUDED.description_en, description_ar = EXCLUDED.description_ar,
      sort_order = EXCLUDED.sort_order;
