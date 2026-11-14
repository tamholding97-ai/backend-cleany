-- The customer app's Help & Support (14 November 2026; docs/mobile/REQUESTS.md 2.5): the phone, WhatsApp, address and
-- opening hours on Contact Support and each question's category; support requests about a late arrival or the
-- cleaning's quality, the team's resolution and photos on a reply; and what changed in a legal page's version.

ALTER TABLE support_contact
  ADD COLUMN phone       TEXT NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  ADD COLUMN whatsapp    TEXT NOT NULL DEFAULT '' CHECK (char_length(whatsapp) <= 30),
  ADD COLUMN address_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(address_en) <= 200),
  ADD COLUMN address_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(address_ar) <= 200),
  ADD COLUMN hours_en    TEXT NOT NULL DEFAULT '' CHECK (char_length(hours_en) <= 200),
  ADD COLUMN hours_ar    TEXT NOT NULL DEFAULT '' CHECK (char_length(hours_ar) <= 200);

ALTER TABLE help_articles
  ADD COLUMN category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('bookings', 'payments', 'account', 'shop', 'partners', 'general'));

ALTER TABLE support_requests DROP CONSTRAINT support_requests_type_check;
ALTER TABLE support_requests ADD CONSTRAINT support_requests_type_check
  CHECK (type IN ('booking', 'team', 'late', 'quality', 'damage', 'payment', 'app', 'account', 'other'));
-- What the team did about it (set in the dashboard, usually when resolving)
ALTER TABLE support_requests
  ADD COLUMN resolution TEXT CHECK (resolution IN ('reclean', 'refund', 'partial_refund', 'credit', 'explained', 'no_action', 'other'));
-- A reply's photos (attachments of the request, purpose reply_photo)
ALTER TABLE support_request_events ADD COLUMN photos UUID[] NOT NULL DEFAULT '{}';

ALTER TABLE legal_documents
  ADD COLUMN changes_en TEXT NOT NULL DEFAULT '' CHECK (char_length(changes_en) <= 1000),
  ADD COLUMN changes_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(changes_ar) <= 1000);
