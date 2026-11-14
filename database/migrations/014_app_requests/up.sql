-- The mobile team's requests, step 1 (14 November 2026; BUILD-PLAN.md "Decisions: the apps' requests"):
--  - sign-up with a mobile number and an email: the mobile number is confirmed by the code at sign-up, the email
--    afterwards by a link or a code in one email (member_otps.purpose 'confirm_email', valid a day);
--  - saved addresses keep the property type, the floor and home / work / other;
--  - a booking keeps the version of the Terms the customer accepted, and its photos and videos (the `attachments`
--    table, owner_type 'booking': kept private, shown to the customer, the company, its team and Cleany's team).

ALTER TABLE member_otps DROP CONSTRAINT IF EXISTS member_otps_purpose_check;
ALTER TABLE member_otps ADD CONSTRAINT member_otps_purpose_check
  CHECK (purpose IN ('register', 'login', 'reset_password', 'change_phone', 'change_email', 'confirm_email'));

ALTER TABLE customer_addresses
  ADD COLUMN property_type TEXT CHECK (property_type IN ('apartment', 'villa', 'office', 'commercial', 'other')),
  ADD COLUMN floor         TEXT NOT NULL DEFAULT '' CHECK (char_length(floor) <= 10),
  ADD COLUMN kind          TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('home', 'work', 'other'));

ALTER TABLE bookings ADD COLUMN terms_version INTEGER CHECK (terms_version > 0);

CREATE INDEX idx_attachments_booking ON attachments (owner_id, sort_order) WHERE owner_type = 'booking' AND status = 'active';
