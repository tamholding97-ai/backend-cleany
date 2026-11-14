-- The customer app's notifications and Offers & news (14 November 2026; docs/mobile/REQUESTS.md 2.4): each notification
-- type's group and icon for the app's settings, Cleany's own types (bookings, shop orders, support: always on), the
-- member's switch per channel (push, email; null: on; a notification such a switch kept from them: 'off'), and on
-- Offers & news a "Book now" link, the button's words and the company an offer is from.

ALTER TABLE notification_types
  ADD COLUMN grp   TEXT NOT NULL DEFAULT 'bookings' CHECK (grp IN ('bookings', 'offers', 'support', 'shop', 'account')),
  ADD COLUMN icon  TEXT NOT NULL DEFAULT 'bell' CHECK (char_length(icon) BETWEEN 1 AND 40);
UPDATE notification_types SET grp = 'account', icon = 'shield' WHERE key = 'account';
UPDATE notification_types SET grp = 'offers', icon = 'megaphone' WHERE key = 'announcements';
INSERT INTO notification_types (key, name_en, name_ar, description_en, description_ar, is_active, member_can_turn_off, default_on, sort_order, grp, icon) VALUES
  ('bookings', 'Bookings', 'الحجوزات', 'Your bookings: confirmed, the team on its way, done, quotations.', 'حجوزاتك: التأكيد، الفريق في الطريق، الإنجاز، عروض الأسعار.', true, false, true, 1, 'bookings', 'calendar'),
  ('shop', 'Cleany Shop orders', 'طلبات متجر كليني', 'Your shop orders: accepted, on the way, delivered.', 'طلبات المتجر: القبول، في الطريق، التوصيل.', true, false, true, 2, 'shop', 'bag'),
  ('support', 'Support', 'الدعم', 'Replies to your support requests.', 'الردود على طلبات الدعم.', true, false, true, 3, 'support', 'chat')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE member_notification_settings
  ADD COLUMN push   BOOLEAN,
  ADD COLUMN email  BOOLEAN;

-- A push or email copy the member turned off for the notification's type (it's in the bell only)
ALTER TABLE notifications DROP CONSTRAINT notifications_push_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_push_status_check
  CHECK (push_status IN ('pending', 'sent', 'partial', 'failed', 'no_device', 'not_configured', 'off'));
ALTER TABLE notifications DROP CONSTRAINT notifications_email_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_email_status_check
  CHECK (email_status IN ('sent', 'failed', 'no_email', 'not_configured', 'skipped', 'off'));

ALTER TABLE app_updates DROP CONSTRAINT IF EXISTS app_updates_link_kind_check;
ALTER TABLE app_updates ADD CONSTRAINT app_updates_link_kind_check CHECK (link_kind IN ('none', 'category', 'company', 'url', 'book'));
ALTER TABLE app_updates
  ADD COLUMN button_en   TEXT NOT NULL DEFAULT '' CHECK (char_length(button_en) <= 30),
  ADD COLUMN button_ar   TEXT NOT NULL DEFAULT '' CHECK (char_length(button_ar) <= 30),
  -- An offer from one company (its "Book now" books with it)
  ADD COLUMN company_id  UUID REFERENCES companies(id) ON DELETE SET NULL;
