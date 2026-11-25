-- A team member's profile (25 November 2026): since when they live in Qatar (the year) and their last job before (empty:
-- none given). Their photo is an attachment (company_staff, photo), as a driver's already was; a new member needs one.
ALTER TABLE company_staff
  ADD COLUMN qatar_since SMALLINT CHECK (qatar_since BETWEEN 1950 AND 2100),
  ADD COLUMN last_job TEXT NOT NULL DEFAULT '' CHECK (char_length(last_job) <= 120);
