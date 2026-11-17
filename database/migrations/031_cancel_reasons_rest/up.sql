-- C150 (17 November 2026): 030 fixed the cancelled bookings that have an accepted request; any other cancelled booking
-- still holding the old code's words (CLN-40080) takes its latest request's reason, or 'other' when it has none.
UPDATE bookings b
   SET cancel_reason = COALESCE(
         (SELECT r.reason FROM cancellation_requests r WHERE r.booking_id = b.id ORDER BY (r.status = 'accepted') DESC, r.created_at DESC LIMIT 1),
         'other')
 WHERE b.status = 'cancelled'
   AND (b.cancel_reason IS NULL OR b.cancel_reason NOT IN ('plans', 'mistake', 'time', 'price', 'other'));

-- C135: a tester's booking with a typo in its instructions
UPDATE bookings SET instructions = replace(instructions, 'Ask tQA test booking', 'QA test booking')
 WHERE ref = 'CLN-40011' AND instructions LIKE '%Ask tQA test booking%';
