DROP INDEX IF EXISTS idx_audit_log_company;
ALTER TABLE audit_log
  DROP COLUMN IF EXISTS store_key,
  DROP COLUMN IF EXISTS company_id,
  DROP COLUMN IF EXISTS actor_name,
  DROP COLUMN IF EXISTS staff_id,
  DROP COLUMN IF EXISTS company_user_id,
  DROP COLUMN IF EXISTS actor_type;
