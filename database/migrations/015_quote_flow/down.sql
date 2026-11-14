UPDATE booking_quotes SET sent_by_type = 'company_user' WHERE sent_by_type = 'staff';
ALTER TABLE booking_quotes DROP CONSTRAINT IF EXISTS booking_quotes_sent_by_type_check;
ALTER TABLE booking_quotes ADD CONSTRAINT booking_quotes_sent_by_type_check
  CHECK (sent_by_type IN ('company_user', 'admin', 'system'));
