DROP INDEX IF EXISTS idx_attachments_booking;
ALTER TABLE bookings DROP COLUMN IF EXISTS terms_version;
ALTER TABLE customer_addresses DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS floor, DROP COLUMN IF EXISTS property_type;
DELETE FROM member_otps WHERE purpose = 'confirm_email';
ALTER TABLE member_otps DROP CONSTRAINT IF EXISTS member_otps_purpose_check;
ALTER TABLE member_otps ADD CONSTRAINT member_otps_purpose_check
  CHECK (purpose IN ('register', 'login', 'reset_password', 'change_phone', 'change_email'));
