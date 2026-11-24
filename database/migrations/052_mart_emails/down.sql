-- Back to complaints about a shop order: no shop notices by email (the logins' choices go)
ALTER TABLE company_users DROP COLUMN IF EXISTS email_off;
DROP INDEX IF EXISTS idx_company_notices_email;
ALTER TABLE company_notices DROP COLUMN IF EXISTS email_status;
