-- Back to step 5: every company offers services again; one trade licence per company stops being enforced; the
-- permission to add shops with a new company goes (from every role).

DELETE FROM permissions WHERE key = 'shop.add';

DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar', 'cover_pending', 'logo_pending', 'photo_pending',
                                          'doc_cr', 'doc_profile', 'signature', 'proof');

ALTER TABLE companies DROP COLUMN IF EXISTS offers_services;
