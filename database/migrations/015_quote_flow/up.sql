-- The apps' requests, step 2, part 1 (14 November 2026; BUILD-PLAN.md "Decisions: the apps' requests"): a request
-- priced by quotation goes straight to the site visit (no initial quotation, no approval of the visit), and the
-- technician who did the visit sends the final quotation from the Team app. Their photos of the inspection are kept
-- with the booking (attachments, purpose 'inspection_photo'): no change needed there.

ALTER TABLE booking_quotes DROP CONSTRAINT IF EXISTS booking_quotes_sent_by_type_check;
ALTER TABLE booking_quotes ADD CONSTRAINT booking_quotes_sent_by_type_check
  CHECK (sent_by_type IN ('company_user', 'staff', 'admin', 'system'));
