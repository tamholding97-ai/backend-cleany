DROP TABLE company_events;
DROP TABLE company_agreements;

-- Files from companies: the pending pictures and the private files go; the rest stay
UPDATE attachments SET status = 'removed', removed_at = now()
 WHERE status = 'active' AND purpose IN ('cover_pending', 'logo_pending', 'photo_pending', 'signature', 'doc_cr', 'doc_profile', 'doc_license', 'doc_other');
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose) WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar');
ALTER TABLE attachments DROP COLUMN company_user_id;

DROP INDEX idx_companies_profile_review;
ALTER TABLE companies DROP COLUMN profile_reviewed_at, DROP COLUMN profile_reviewed_by, DROP COLUMN profile_sent_at,
  DROP COLUMN profile_note, DROP COLUMN profile_changes;
ALTER TABLE companies DROP COLUMN suspended_by, DROP COLUMN consent_at, DROP COLUMN submitted_at, DROP COLUMN applied_at,
  DROP COLUMN services_other, DROP COLUMN employees, DROP COLUMN contact_title;
