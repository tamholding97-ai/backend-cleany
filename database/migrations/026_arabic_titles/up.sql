-- The Team app in Arabic (the mobile team's P26, 15 November 2026): a team member's job title and a company login's
-- name in Arabic too (empty: the English one is shown).
ALTER TABLE company_staff ADD COLUMN job_title_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(job_title_ar) <= 80);
ALTER TABLE company_users ADD COLUMN name_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 100);
