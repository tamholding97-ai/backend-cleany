-- Cleany Mart, delivery 7 part 2 (23 November 2026; docs/mart/README.md "Documents that expire"). A company's CR
-- certificate and trade licence carry the last day they're valid. The company is reminded 30 and 7 days before and on
-- that day; from the next day the document shows "Expired" and Cleany's team decides what to do (nothing changes in the
-- app by itself). The company sends the renewed one from its dashboard with its new date (attachments purpose
-- 'renew_cr' / 'renew_trade'); the one in force (doc_cr / doc_trade) stays until Cleany's team approves it, and the
-- approved file becomes the document in force. The drivers' licences (company_staff.licence_expiry) are reminded the
-- same way, to the company; a driver whose licence has expired can't be given deliveries or return pickups.

-- A document's date and review, by its file. A document in force without a row has no date yet ("Date missing").
CREATE TABLE company_documents (
  attachment_id UUID PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
  company_id    UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('cr', 'trade')),
  -- The last day it's valid
  expires_on    DATE,
  -- approved: in force, or a renewal replaced it · pending: a renewal waiting for Cleany's team · rejected: a renewal
  -- the team turned down (review_note says why) · replaced: a renewal the company sent again before the review
  status        TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending', 'rejected', 'replaced')),
  review_note   TEXT NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A renewal always comes with its date
  CONSTRAINT company_documents_renewal_date CHECK (status = 'approved' OR expires_on IS NOT NULL)
);
CREATE INDEX idx_company_documents_company ON company_documents (company_id, kind, created_at DESC);
CREATE INDEX idx_company_documents_pending ON company_documents (created_at) WHERE status = 'pending';

-- The reminders sent, each stage once a date: a document's (its file) or a driver's licence (company_staff)
CREATE TABLE expiry_reminders (
  subject_type TEXT NOT NULL CHECK (subject_type IN ('document', 'licence')),
  subject_id   UUID NOT NULL,
  expires_on   DATE NOT NULL,
  stage        SMALLINT NOT NULL CHECK (stage IN (30, 7, 0)),
  sent_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_type, subject_id, expires_on, stage)
);

-- One renewal waiting per document
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar', 'cover_pending', 'logo_pending', 'photo_pending',
                                          'doc_cr', 'doc_profile', 'doc_trade', 'signature', 'proof', 'renew_cr', 'renew_trade');
