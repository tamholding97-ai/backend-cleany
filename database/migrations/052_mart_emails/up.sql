-- Cleany Mart, after delivery 8: the shop notices a company's logins also get by email (the Dashboard API's job
-- "shop-emails"; which kinds and to whom: @cleany/rules/shop-emails): new orders, cancellations, orders running late,
-- complaints, new returns and low stock, to the logins whose role covers them, each in its own language.
-- email_status: null until the job has looked at it; then sent · none (nobody to email) · failed (no email went) ·
-- skipped (another kind, over 6 hours old, or from before this migration).
ALTER TABLE company_notices ADD COLUMN email_status TEXT CHECK (email_status IN ('sent', 'none', 'failed', 'skipped'));
UPDATE company_notices SET email_status = 'skipped';
CREATE INDEX idx_company_notices_email ON company_notices (created_at) WHERE email_status IS NULL;

-- The kinds a login turned off (Email notices, GET|PATCH /me/emails); none: every kind its role gets
ALTER TABLE company_users ADD COLUMN email_off TEXT[] NOT NULL DEFAULT '{}';
