-- The logins up.sql stopped stay removed (the earlier sign-up made them; their companies apply on the website)
DELETE FROM company_signups WHERE password_hash IS NULL;
ALTER TABLE company_signups ALTER COLUMN password_hash SET NOT NULL;
ALTER TABLE companies DROP COLUMN apply_reminded_at;
ALTER TABLE companies DROP COLUMN contact_qid;
