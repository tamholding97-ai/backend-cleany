-- Bookings, stage 3: rescheduling and the 24-hour reminder.
--  - reminded_at: the customer's reminder the day before went (the booking-reminders job, once)
--  - rescheduled_count: how many times the customer moved it (the timeline has each one)
ALTER TABLE bookings ADD COLUMN reminded_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN rescheduled_count INTEGER NOT NULL DEFAULT 0;
