-- Cleany's permissions: one or two per page of the main dashboard (BUILD-PLAN.md lists which page needs
-- which). Safe to run again: names are refreshed; a NEW permission is given to Super Admin and Admin the
-- first time it appears; Cleany's own roles get their starting set only while they have none, so changes
-- made on the Permissions page are kept.

CREATE TEMP TABLE cleany_permissions (key TEXT, group_key TEXT, name_en TEXT, name_ar TEXT, sort_order INTEGER) ON COMMIT DROP;
INSERT INTO cleany_permissions VALUES
  -- Operations
  ('bookings.view',          'bookings',  'View bookings',                                             'عرض الحجوزات',                                              200),
  ('bookings.manage',        'bookings',  'Handle bookings: confirm, quote, assign and run them',      'إدارة الحجوزات: التأكيد وعروض الأسعار والتعيين والتنفيذ',     210),
  ('bookings.refund',        'bookings',  'Cancel and refund bookings',                                'إلغاء الحجوزات واسترداد المبالغ',                            220),
  ('schedule.view',          'bookings',  'View schedules',                                            'عرض جداول المواعيد',                                         230),
  ('team.view',              'team',      'View Cleany''s team',                                       'عرض فريق كليني',                                             240),
  ('team.manage',            'team',      'Manage Cleany''s team: members, skills and shifts',         'إدارة فريق كليني: الأعضاء والمهارات والورديات',               250),
  ('supportRequests.manage', 'support',   'Handle customers'' support requests',                       'متابعة طلبات الدعم من العملاء',                              260),
  -- Customers
  ('reviews.manage',         'members',   'Moderate reviews',                                          'مراجعة التقييمات',                                           270),
  -- Partners
  ('applications.view',      'partners',  'View partner applications',                                 'عرض طلبات الشركاء',                                          300),
  ('applications.manage',    'partners',  'Review applications and agreements',                        'مراجعة طلبات الشركاء والاتفاقيات',                           310),
  ('companies.view',         'partners',  'View companies',                                            'عرض الشركات',                                                320),
  ('companies.manage',       'partners',  'Publish, activate and suspend companies',                   'نشر الشركات وتفعيلها وإيقافها',                               330),
  -- Adding a company skips Cleany's review of an application: Super Admin and Admin only (given to no other role)
  ('companies.add',          'partners',  'Add companies: invite them, or add them approved',          'إضافة الشركات: دعوتها أو إضافتها معتمدة',                      335),
  ('wallets.view',           'wallets',   'View companies'' wallets',                                  'عرض محافظ الشركات',                                          340),
  ('wallets.manage',         'wallets',   'Confirm transfers, pay out, adjust and refund',             'تأكيد التحويلات والدفع للشركات والتعديل والاسترداد',          350),
  -- Services & pricing
  ('catalogue.view',         'catalogue', 'View services, rates and areas',                            'عرض الخدمات والأسعار والمناطق',                              400),
  ('catalogue.manage',       'catalogue', 'Change services, the booking form, rates, areas and hours', 'تعديل الخدمات ونموذج الحجز والأسعار والمناطق والساعات',       410),
  ('offers.manage',          'catalogue', 'Manage offers and discounts',                               'إدارة العروض والخصومات',                                     420),
  -- Cleany Shop
  ('shop.view',              'shop',      'View the shop',                                             'عرض المتجر',                                                 450),
  ('shop.manage',            'shop',      'Manage products, stock and delivery',                       'إدارة المنتجات والمخزون والتوصيل',                           460),
  ('shopOrders.manage',      'shop',      'Handle shop orders',                                        'متابعة طلبات المتجر',                                        470),
  -- Cleany Mart step 6: adding a shop with a new company (it skips the application): the Super Admin only at first
  ('shop.add',               'shop',      'Add shops with a new company',                              'إضافة متاجر مع شركة جديدة',                                  480),
  -- Customer app
  ('appContent.manage',      'content',   'Edit the app''s Home, pop-up, offers and news',             'تعديل الرئيسية في التطبيق والنافذة المنبثقة والعروض والأخبار', 500),
  -- Website
  ('website.manage',         'website',   'Edit and publish the website',                              'تعديل الموقع ونشره',                                         520),
  ('inquiries.manage',       'website',   'Handle inquiries and leads',                                'متابعة الاستفسارات والعملاء المحتملين',                      530),
  ('visitors.view',          'website',   'View website visitors',                                     'عرض زوار الموقع',                                            540),
  -- Reports
  ('reports.view',           'reports',   'View reports',                                              'عرض التقارير',                                               560);

-- New permissions: Super Admin and Admin get them the first time
WITH added AS (
  INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
  SELECT key, group_key, name_en, name_ar, sort_order FROM cleany_permissions
  ON CONFLICT (key) DO NOTHING
  RETURNING key
)
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, a.key FROM added a JOIN roles r ON r.key IN ('super_admin', 'admin')
 WHERE NOT (a.key = 'shop.add' AND r.key = 'admin')
ON CONFLICT DO NOTHING;

-- Existing ones: names and order refreshed
UPDATE permissions p
   SET group_key = c.group_key, name_en = c.name_en, name_ar = c.name_ar, sort_order = c.sort_order
  FROM cleany_permissions c
 WHERE p.key = c.key;

-- Super Admin: always every permission
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN permissions p
WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;

-- Cleany's roles: their starting set, only while they have no permissions
WITH defaults (role_key, permission_key) AS (
  VALUES
    ('operations', 'bookings.view'), ('operations', 'bookings.manage'), ('operations', 'schedule.view'),
    ('operations', 'team.view'), ('operations', 'team.manage'), ('operations', 'supportRequests.manage'),
    ('operations', 'members.view'), ('operations', 'reviews.manage'), ('operations', 'feedback.manage'),
    ('operations', 'companies.view'), ('operations', 'catalogue.view'), ('operations', 'shop.view'),
    ('operations', 'shopOrders.manage'),

    ('sales', 'bookings.view'), ('sales', 'bookings.manage'), ('sales', 'schedule.view'),
    ('sales', 'members.view'), ('sales', 'members.manage'), ('sales', 'supportRequests.manage'),
    ('sales', 'inquiries.manage'), ('sales', 'visitors.view'), ('sales', 'reports.view'),
    ('sales', 'catalogue.view'),

    ('partnerships', 'applications.view'), ('partnerships', 'applications.manage'),
    ('partnerships', 'companies.view'), ('partnerships', 'companies.manage'),
    ('partnerships', 'wallets.view'), ('partnerships', 'bookings.view'), ('partnerships', 'catalogue.view'),

    ('finance', 'wallets.view'), ('finance', 'wallets.manage'), ('finance', 'bookings.view'),
    ('finance', 'bookings.refund'), ('finance', 'members.view'), ('finance', 'companies.view'),
    ('finance', 'reports.view'), ('finance', 'shop.view'),

    ('editor', 'website.manage'), ('editor', 'appContent.manage'), ('editor', 'support.manage'),
    ('editor', 'notifications.send'), ('editor', 'offers.manage'), ('editor', 'catalogue.view'),
    ('editor', 'visitors.view'), ('editor', 'shop.view')
)
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, d.permission_key
FROM defaults d
JOIN roles r ON r.key = d.role_key
JOIN permissions p ON p.key = d.permission_key
WHERE NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
ON CONFLICT DO NOTHING;
