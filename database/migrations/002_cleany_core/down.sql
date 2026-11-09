-- Only for development: removes everything 002_cleany_core created
ALTER TABLE api_error_logs DROP COLUMN IF EXISTS company_user_id;
DELETE FROM api_error_logs WHERE source IN ('partner_api', 'team_app');
ALTER TABLE api_error_logs DROP CONSTRAINT IF EXISTS api_error_logs_source_check;
ALTER TABLE api_error_logs ADD CONSTRAINT api_error_logs_source_check CHECK (source IN ('mobile_api', 'dashboard_api', 'mobile_app'));

DROP TABLE IF EXISTS wallet_tx, reviews, cancellation_requests, booking_payments, booking_assignments, booking_site_visits,
  booking_quotes, booking_events, booking_lines, bookings, customer_addresses, company_services, company_staff,
  company_notices, company_user_devices, company_user_tokens, company_user_sessions, company_signups, company_users,
  companies, service_areas, service_types, service_categories, platform_settings CASCADE;
DROP SEQUENCE IF EXISTS wallet_tx_ref_seq, booking_ref_seq, company_ref_seq;
DROP FUNCTION IF EXISTS wallet_refresh_balance();
