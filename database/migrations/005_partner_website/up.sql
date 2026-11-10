-- Partners apply on the website (cleany.qa/partner) or in the Team app without a login: the applicant's email is
-- confirmed with a code, and the company's first login comes with Cleany's approval, as an emailed link to set
-- the password (BUILD-PLAN.md: Partners).

-- The contact person's residence permit (QID) number: optional, 11 digits when given
ALTER TABLE companies ADD COLUMN contact_qid TEXT CHECK (char_length(contact_qid) <= 20);
-- When an application left unfinished was reminded by email (the Dashboard API's apply-reminders job, once)
ALTER TABLE companies ADD COLUMN apply_reminded_at TIMESTAMPTZ;

-- company_signups now holds the codes that confirm an applicant's email (company_signups.password_hash: none)
ALTER TABLE company_signups ALTER COLUMN password_hash DROP NOT NULL;
-- Sign-ups of the earlier flow that never got their code stop here
UPDATE company_signups SET superseded_at = now() WHERE verified_at IS NULL AND superseded_at IS NULL;

-- Logins made by that sign-up for companies Cleany hasn't approved yet stop: the company continues on the
-- website with its email, and gets its owner's login when approved
UPDATE company_user_sessions s
   SET revoked_at = now(), revoked_reason = 'account_blocked'
  FROM company_users u
  JOIN companies c ON c.id = u.company_id
 WHERE s.company_user_id = u.id AND s.revoked_at IS NULL
   AND c.partner_status IN ('draft', 'submitted', 'under_review', 'info_required');
UPDATE company_users u
   SET status = 'removed'
  FROM companies c
 WHERE c.id = u.company_id AND u.status <> 'removed'
   AND c.partner_status IN ('draft', 'submitted', 'under_review', 'info_required');
