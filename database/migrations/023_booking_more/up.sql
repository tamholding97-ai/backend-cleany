-- The customer app's booking requests (14 November 2026; docs/mobile/REQUESTS.md 2.7–2.9): why a quotation (or an older
-- request's site visit) was declined, as one of the app's reasons (price, time, other_co, not_needed, other).

ALTER TABLE booking_quotes
  ADD COLUMN decline_reason_key TEXT CHECK (decline_reason_key IN ('price', 'time', 'other_co', 'not_needed', 'other'));
