-- Starting content, only where none exists yet (safe to run repeatedly). The project generator
-- replaces the names and emails below with the ones from project.yaml.

INSERT INTO settings (id, organization_name, support_email, default_locale, session_timeout_minutes)
VALUES (1, 'Cleany', 'support@cleany.qa', 'en', 480)
ON CONFLICT (id) DO NOTHING;

INSERT INTO support_contact (id, email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar)
VALUES (1, 'support@cleany.qa', 'We''re here to help', 'نحن هنا للمساعدة',
        'Questions about your account or the app? Write to us and we''ll get back to you by email.',
        'أسئلة عن حسابك أو التطبيق؟ راسلنا وسنرد عليك بالبريد الإلكتروني.',
        ARRAY['Write from the email on your account.', 'Tell us what happened and when.', 'Attach a screenshot if something looks wrong.'],
        ARRAY['راسلنا من البريد المسجل في حسابك.', 'أخبرنا بما حدث ومتى.', 'أرفق لقطة شاشة إن بدا شيء غير صحيح.'])
ON CONFLICT (id) DO NOTHING;

-- The kinds of notifications (members choose which ones they get in the app)
-- (with the app's group and icon: on a new database the seeds run after migration 020, which set them on existing rows)
INSERT INTO notification_types (key, name_en, name_ar, description_en, description_ar, member_can_turn_off, default_on, sort_order, grp, icon) VALUES
  ('account',       'Account',       'الحساب',     'Sign-in, security and changes to your account.', 'تسجيل الدخول والأمان والتغييرات على حسابك.', false, true, 10, 'account', 'shield'),
  ('announcements', 'Announcements', 'الإعلانات',  'News and updates from the team.',                 'الأخبار والتحديثات من الفريق.',              true,  true, 20, 'offers',  'megaphone')
ON CONFLICT (key) DO NOTHING;

-- Version 1 of the Terms and the Privacy policy: placeholder text to replace from the dashboard
-- (Content -> Legal pages) before the app goes live
INSERT INTO legal_documents (kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance)
VALUES
  ('terms', 1, 'Terms of use', 'شروط الاستخدام',
   'Replace this text with your terms of use before the app goes live.', 'استبدل هذا النص بشروط الاستخدام قبل إطلاق التطبيق.', true),
  ('privacy', 1, 'Privacy policy', 'سياسة الخصوصية',
   'Replace this text with your privacy policy before the app goes live.', 'استبدل هذا النص بسياسة الخصوصية قبل إطلاق التطبيق.', true)
ON CONFLICT (kind, version) DO NOTHING;
