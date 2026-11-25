-- Back to the Partner terms: no year in Qatar or last job on team members
ALTER TABLE company_staff DROP COLUMN IF EXISTS qatar_since, DROP COLUMN IF EXISTS last_job;
