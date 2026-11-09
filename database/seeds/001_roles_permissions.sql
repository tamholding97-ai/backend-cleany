-- Roles and permissions. Safe to run repeatedly: names are refreshed, but a role's permission set is
-- only filled in the first time, so changes made on the dashboard's Permissions page are kept.
-- super_admin always gets everything (and the Super Admin section, which no permission opens).
-- A project adds its own permissions in a later seed or migration (same INSERT … ON CONFLICT shape).

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('users.view',            'users',         'View admins',                              'عرض المسؤولين',                          10),
  ('users.create',          'users',         'Invite admins',                            'دعوة المسؤولين',                         20),
  ('users.addDirect',       'users',         'Add admins and set their passwords',       'إضافة المسؤولين وتعيين كلمات مرورهم',     25),
  ('users.edit',            'users',         'Change admin roles',                       'تغيير أدوار المسؤولين',                   30),
  ('users.suspend',         'users',         'Suspend admins',                           'إيقاف المسؤولين',                         40),
  ('roles.view',            'roles',         'View roles',                               'عرض الأدوار',                             50),
  ('roles.manage',          'roles',         'Manage roles and permissions',             'إدارة الأدوار والصلاحيات',                60),
  ('settings.view',         'settings',      'View settings',                            'عرض الإعدادات',                           110),
  ('settings.manage',       'settings',      'Change settings',                          'تغيير الإعدادات',                         120),
  ('errorLogs.view',        'system',        'View error logs',                          'عرض سجل الأخطاء',                         130),
  ('auditLog.view',         'system',        'View the audit log',                       'عرض سجل التغييرات',                       135)
ON CONFLICT (key) DO UPDATE
  SET group_key = EXCLUDED.group_key, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, sort_order = EXCLUDED.sort_order;

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('members.view',          'members',       'View app users',                           'عرض مستخدمي التطبيق',                     70),
  ('members.manage',        'members',       'Edit, suspend and deactivate app users',   'تعديل مستخدمي التطبيق وإيقافهم',          80),
  ('notifications.send',    'notifications', 'Send notifications',                       'إرسال الإشعارات',                         90),
  ('notifications.settings','notifications', 'Manage notification types',                'إدارة أنواع الإشعارات',                   95),
  ('support.manage',        'content',       'Edit help, support and legal pages',       'تعديل صفحات المساعدة والدعم والشروط',     105)
ON CONFLICT (key) DO UPDATE
  SET group_key = EXCLUDED.group_key, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, sort_order = EXCLUDED.sort_order;

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('feedback.manage',       'feedback',      'Read feedback and mark it reviewed',       'قراءة الملاحظات ومراجعتها',               100)
ON CONFLICT (key) DO UPDATE
  SET group_key = EXCLUDED.group_key, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, sort_order = EXCLUDED.sort_order;

INSERT INTO roles (key, name_en, name_ar, description_en, description_ar, sort_order) VALUES
  ('super_admin', 'Super Admin', 'المسؤول العام', 'Full access to every module and setting.', 'صلاحية كاملة على جميع الوحدات والإعدادات.', 10),
  ('admin',       'Admin',       'مسؤول',         'Runs day-to-day operations.',             'يدير العمليات اليومية.',                   20)
ON CONFLICT (key) DO UPDATE
  SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar,
      description_en = EXCLUDED.description_en, description_ar = EXCLUDED.description_ar,
      sort_order = EXCLUDED.sort_order;

-- super_admin: always every permission
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN permissions p
WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;

-- Other roles: defaults, only for roles that have no permissions yet
WITH defaults (role_key, permission_key) AS (
  VALUES
    ('admin', 'users.view'), ('admin', 'users.create'), ('admin', 'users.edit'), ('admin', 'users.suspend'),
    ('admin', 'roles.view'), ('admin', 'settings.view'), ('admin', 'errorLogs.view'),
    ('admin', 'members.view'), ('admin', 'members.manage'), ('admin', 'notifications.send'), ('admin', 'support.manage'),
    ('admin', 'feedback.manage'),
    ('admin', 'auditLog.view')
)
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, d.permission_key
FROM defaults d
JOIN roles r ON r.key = d.role_key
WHERE NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
ON CONFLICT DO NOTHING;
