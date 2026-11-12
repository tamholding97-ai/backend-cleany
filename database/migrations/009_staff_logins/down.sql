DELETE FROM booking_events WHERE actor_type = 'staff';
ALTER TABLE booking_events DROP CONSTRAINT booking_events_actor_type_check;
ALTER TABLE booking_events ADD CONSTRAINT booking_events_actor_type_check CHECK (actor_type IN ('customer', 'company_user', 'admin', 'system'));
UPDATE booking_payments SET recorded_by_type = 'company_user' WHERE recorded_by_type = 'staff';
ALTER TABLE booking_payments DROP CONSTRAINT booking_payments_recorded_by_type_check;
ALTER TABLE booking_payments ADD CONSTRAINT booking_payments_recorded_by_type_check CHECK (recorded_by_type IN ('customer', 'company_user', 'admin', 'system'));
DROP TABLE staff_sessions;
ALTER TABLE company_staff
  DROP COLUMN login_id, DROP COLUMN login_enabled, DROP COLUMN password_hash, DROP COLUMN failed_logins,
  DROP COLUMN locked_until, DROP COLUMN last_login_at, DROP COLUMN last_active_at, DROP COLUMN lang;
DROP SEQUENCE staff_login_seq;
