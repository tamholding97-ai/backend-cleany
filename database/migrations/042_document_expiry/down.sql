-- Back to delivery 7 part 1: the documents' dates and reviews go. A renewal waiting for Cleany's team is marked removed
-- (the document in force stays); the approved ones are already the documents in force.

UPDATE attachments SET status = 'removed', removed_at = now() WHERE purpose IN ('renew_cr', 'renew_trade') AND status = 'active';
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar', 'cover_pending', 'logo_pending', 'photo_pending',
                                          'doc_cr', 'doc_profile', 'doc_trade', 'signature', 'proof');

DROP TABLE IF EXISTS expiry_reminders;
DROP TABLE IF EXISTS company_documents;
