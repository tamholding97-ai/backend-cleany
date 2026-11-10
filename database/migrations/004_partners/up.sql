-- Partners (decisions of 10 Nov 2026, section 2):
--  - A company signs up (email, password, the emailed code), then applies from its dashboard: company, contact
--    person, the catalogue's categories it works in, operations (areas, team size, days and hours, emergency
--    call-outs), documents (the CR certificate is required; kept private) and a final review with consent.
--  - Cleany's team reviews it (start the review, ask for more information, approve or decline), sends the Cleany
--    Partnership Agreement with that company's terms, and verifies it once the company has signed it online (or
--    asks for corrections). The verified terms become the company's order fee and payout days.
--  - The company completes its public profile (English and Arabic, logo, cover, areas, hours) and sends it for
--    review; the team publishes it. Changes to a published profile wait for "Publish changes", like a service's
--    text; partners' service photos wait the same way.
--  - Activation: documents approved, the agreement verified, the activation amount in the wallet (bank transfers
--    the team confirms), then a person at Cleany presses Activate. Suspend (with a reason) and reinstate.
--  - Every step goes in the company's timeline (company_events): the company sees it, except the team's notes.

-- ---------------------------------------------------------------- the application

-- The contact person's position, the team's size (the partner kit's employees), what else it offers
ALTER TABLE companies ADD COLUMN contact_title TEXT NOT NULL DEFAULT '' CHECK (char_length(contact_title) <= 80);
ALTER TABLE companies ADD COLUMN employees TEXT CHECK (employees IN ('1_10', '11_50', '51_200', '201_500', '500_plus'));
ALTER TABLE companies ADD COLUMN services_other TEXT NOT NULL DEFAULT '' CHECK (char_length(services_other) <= 300);
-- First sent, last sent (again after "Apply again"), and when the company agreed to the terms of the program
ALTER TABLE companies ADD COLUMN applied_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN submitted_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN consent_at TIMESTAMPTZ;
-- Who suspended the account (activated_by says who activated it)
ALTER TABLE companies ADD COLUMN suspended_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- the profile, reviewed by Cleany

-- Until a profile is published the company edits it as it is (nobody sees it yet). Once published, the
-- company's changes wait in profile_changes ({nameEn, aboutAr, areas…}, and new pictures as logo_pending /
-- cover_pending attachments) while customers keep seeing the published profile; "Publish changes" applies them.
-- profile_note: the team's message when it sends a profile or its changes back.
ALTER TABLE companies ADD COLUMN profile_changes JSONB;
ALTER TABLE companies ADD COLUMN profile_note TEXT CHECK (char_length(profile_note) <= 1000);
ALTER TABLE companies ADD COLUMN profile_sent_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN profile_reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE companies ADD COLUMN profile_reviewed_at TIMESTAMPTZ;
CREATE INDEX idx_companies_profile_review ON companies (profile_sent_at) WHERE profile_status IN ('in_review', 'changes_in_review') AND deleted_at IS NULL;

-- ---------------------------------------------------------------- files from companies

-- Who at the company uploaded a file (created_by is for Cleany's team). A company's files:
--   company: doc_cr · doc_profile · doc_license · doc_other (the application's documents, private) and
--            logo · cover (the profile; logo_pending · cover_pending while a published profile's change waits)
--   company_service: photo (photo_pending while it waits for Cleany)
--   company_agreement: signature (private) · wallet_tx: proof (a bank transfer's slip, private)
-- Private files (storage private_local) are kept outside the public media folder and only read through the APIs.
ALTER TABLE attachments ADD COLUMN company_user_id UUID REFERENCES company_users(id) ON DELETE SET NULL;
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar', 'cover_pending', 'logo_pending', 'photo_pending',
                                          'doc_cr', 'doc_profile', 'signature', 'proof');

-- ---------------------------------------------------------------- the agreement

-- The Cleany Partnership Agreement (the partner kit's contract), one per sending. sent: waiting for the company
-- to sign · signed: waiting for Cleany to verify · corrections: the team asked for corrections (the company signs
-- again) · verified: in force · void: replaced by a newer one before it was verified.
-- What the company signed is kept as it was (document: the text in both languages with its values filled in,
-- document_hash: its SHA-256 with the details and the signature), with who signed, when and from where.
CREATE TABLE company_agreements (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  -- the partner kit's contract version
  version            INTEGER NOT NULL,
  status             TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'signed', 'corrections', 'verified', 'void')),
  -- the terms, set by Cleany's team for this company
  commission_pct     NUMERIC(5,2) NOT NULL CHECK (commission_pct BETWEEN 0 AND 100),
  settlement_days    INTEGER NOT NULL CHECK (settlement_days BETWEEN 0 AND 365),
  notice_days        INTEGER NOT NULL CHECK (notice_days BETWEEN 0 AND 365),
  term_months        INTEGER NOT NULL CHECK (term_months BETWEEN 1 AND 120),
  start_date         DATE NOT NULL,
  -- a message to the company with the agreement (optional)
  message            TEXT CHECK (char_length(message) <= 1000),
  sent_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  sent_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- filled in by the company when it signs
  signatory_name     TEXT CHECK (char_length(signatory_name) <= 100),
  signatory_title    TEXT CHECK (char_length(signatory_title) <= 80),
  legal_name         TEXT CHECK (char_length(legal_name) <= 160),
  cr_number          TEXT CHECK (char_length(cr_number) <= 40),
  address            TEXT CHECK (char_length(address) <= 300),
  bank_name          TEXT CHECK (char_length(bank_name) <= 100),
  account_name       TEXT CHECK (char_length(account_name) <= 160),
  iban               TEXT CHECK (iban ~ '^QA[0-9]{2}[A-Z]{4}[A-Z0-9]{21}$'),
  swift              TEXT CHECK (swift ~ '^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$'),
  document           JSONB,
  document_hash      TEXT,
  signed_by          UUID REFERENCES company_users(id) ON DELETE SET NULL,
  signed_at          TIMESTAMPTZ,
  signed_ip          TEXT,
  signed_user_agent  TEXT,
  -- Cleany's checks
  review_started_at  TIMESTAMPTZ,
  corrections_note   TEXT CHECK (char_length(corrections_note) <= 1000),
  corrections_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  corrections_at     TIMESTAMPTZ,
  verified_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status IN ('sent', 'void') OR signed_at IS NOT NULL)
);
-- One agreement in progress per company
CREATE UNIQUE INDEX company_agreements_open ON company_agreements (company_id) WHERE status IN ('sent', 'signed', 'corrections');
CREATE INDEX idx_company_agreements_company ON company_agreements (company_id, created_at DESC);
CREATE TRIGGER company_agreements_set_updated_at BEFORE UPDATE ON company_agreements FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- the timeline

-- Everything that happens to a company, newest first: applied, information asked and given, approved, the
-- agreement sent, signed and verified, the profile sent and published, activated, suspended, transfers… with
-- who did it (actor_name is kept even if the login is removed later) and the message the company or the team
-- wrote. internal: the team's own notes, never shown to the company.
CREATE TABLE company_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  kind        TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('company_user', 'admin', 'system')),
  actor_id    UUID,
  actor_name  TEXT NOT NULL DEFAULT '' CHECK (char_length(actor_name) <= 120),
  message     TEXT CHECK (char_length(message) <= 2000),
  data        JSONB NOT NULL DEFAULT '{}',
  internal    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_events_company ON company_events (company_id, created_at DESC);

-- ---------------------------------------------------------------- what is already there

-- Companies already past their application (the demo's) count as applied when they were created
UPDATE companies SET applied_at = created_at, submitted_at = created_at, consent_at = created_at
 WHERE kind = 'partner' AND partner_status <> 'draft' AND applied_at IS NULL;
