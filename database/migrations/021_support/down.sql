ALTER TABLE legal_documents DROP COLUMN IF EXISTS changes_ar, DROP COLUMN IF EXISTS changes_en;
ALTER TABLE support_request_events DROP COLUMN IF EXISTS photos;
ALTER TABLE support_requests DROP COLUMN IF EXISTS resolution;
UPDATE support_requests SET type = CASE type WHEN 'late' THEN 'team' ELSE 'other' END WHERE type IN ('late', 'quality');
ALTER TABLE support_requests DROP CONSTRAINT support_requests_type_check;
ALTER TABLE support_requests ADD CONSTRAINT support_requests_type_check CHECK (type IN ('booking', 'team', 'damage', 'payment', 'app', 'account', 'other'));
ALTER TABLE help_articles DROP COLUMN IF EXISTS category;
ALTER TABLE support_contact
  DROP COLUMN IF EXISTS hours_ar, DROP COLUMN IF EXISTS hours_en, DROP COLUMN IF EXISTS address_ar, DROP COLUMN IF EXISTS address_en,
  DROP COLUMN IF EXISTS whatsapp, DROP COLUMN IF EXISTS phone;
