ALTER TABLE app_updates DROP COLUMN IF EXISTS company_id, DROP COLUMN IF EXISTS button_ar, DROP COLUMN IF EXISTS button_en;
UPDATE app_updates SET link_kind = 'category' WHERE link_kind = 'book';
ALTER TABLE app_updates DROP CONSTRAINT IF EXISTS app_updates_link_kind_check;
ALTER TABLE app_updates ADD CONSTRAINT app_updates_link_kind_check CHECK (link_kind IN ('none', 'category', 'company', 'url'));
UPDATE notifications SET push_status = 'no_device' WHERE push_status = 'off';
UPDATE notifications SET email_status = 'skipped' WHERE email_status = 'off';
ALTER TABLE notifications DROP CONSTRAINT notifications_push_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_push_status_check
  CHECK (push_status IN ('pending', 'sent', 'partial', 'failed', 'no_device', 'not_configured'));
ALTER TABLE notifications DROP CONSTRAINT notifications_email_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_email_status_check
  CHECK (email_status IN ('sent', 'failed', 'no_email', 'not_configured', 'skipped'));
ALTER TABLE member_notification_settings DROP COLUMN IF EXISTS email, DROP COLUMN IF EXISTS push;
DELETE FROM notification_types WHERE key IN ('bookings', 'shop', 'support') AND NOT EXISTS (SELECT 1 FROM notification_broadcasts b WHERE b.type_key = notification_types.key);
ALTER TABLE notification_types DROP COLUMN IF EXISTS icon, DROP COLUMN IF EXISTS grp;
