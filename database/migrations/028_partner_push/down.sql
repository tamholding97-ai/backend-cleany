DROP INDEX IF EXISTS idx_staff_notices_push;
DROP INDEX IF EXISTS idx_company_notices_push;
ALTER TABLE staff_notices DROP COLUMN IF EXISTS push_attempts, DROP COLUMN IF EXISTS push_status;
ALTER TABLE company_notices DROP COLUMN IF EXISTS push_attempts, DROP COLUMN IF EXISTS push_status;
