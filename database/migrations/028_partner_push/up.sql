-- Push for the Team app (16 November 2026, B1): the company's notices go to its logins' installs
-- (company_user_devices), an employee's to theirs (staff_devices), from the Dashboard API's job "partner-push".
-- push_status: null until the job has sent it; then sent · partial · failed · no_device · not_configured · skipped
-- (the wallet's notices, which the Team app doesn't show; and every notice from before this migration).
ALTER TABLE company_notices
  ADD COLUMN push_status   TEXT CHECK (push_status IN ('sent', 'partial', 'failed', 'no_device', 'not_configured', 'skipped')),
  ADD COLUMN push_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE staff_notices
  ADD COLUMN push_status   TEXT CHECK (push_status IN ('sent', 'partial', 'failed', 'no_device', 'not_configured', 'skipped')),
  ADD COLUMN push_attempts INT NOT NULL DEFAULT 0;

UPDATE company_notices SET push_status = 'skipped';
UPDATE staff_notices SET push_status = 'skipped';

CREATE INDEX idx_company_notices_push ON company_notices (created_at) WHERE push_status IS NULL OR push_status = 'failed';
CREATE INDEX idx_staff_notices_push ON staff_notices (created_at) WHERE push_status IS NULL OR push_status = 'failed';
