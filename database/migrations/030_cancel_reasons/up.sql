-- C150 (16 November 2026): bookings cancelled on the customer's request before 16 November kept the company's words in
-- cancel_reason; since then it's the customer's reason (plans · mistake · time · price · other), the company's words
-- staying on the request (decision_note). This puts the customer's reason back on those older bookings.
UPDATE bookings b
   SET cancel_reason = r.reason
  FROM (SELECT DISTINCT ON (booking_id) booking_id, reason FROM cancellation_requests WHERE status = 'accepted' ORDER BY booking_id, decided_at DESC) r
 WHERE r.booking_id = b.id
   AND b.status = 'cancelled'
   AND b.cancel_reason IS DISTINCT FROM r.reason
   AND (b.cancel_reason IS NULL OR b.cancel_reason NOT IN ('plans', 'mistake', 'time', 'price', 'other'));
