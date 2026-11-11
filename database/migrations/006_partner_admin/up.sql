-- Partners, from Cleany's side (BUILD-PLAN.md: Partners):
--  - Changing a company's contact email: Cleany's team asks, the new address confirms it with an emailed link
--    (3 days), and only then does it become the contact email (and the owner's login email, when it was the same).
--    One change waits at a time; asking again replaces it.
--  - Cleany adds companies itself (Partners -> Companies -> Add company): an invitation to apply, or a company
--    added directly as approved. companies.source = 'dashboard' says so; the timeline has the rest.
--  - The signed agreement's PDF is kept with the private files (attachments: owner company_agreement, purpose
--    agreement_pdf): no change to the tables.

CREATE TABLE company_email_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  old_email     TEXT NOT NULL DEFAULT '' CHECK (char_length(old_email) <= 200),
  new_email     TEXT NOT NULL CHECK (char_length(new_email) BETWEEN 3 AND 200),
  reason        TEXT CHECK (char_length(reason) <= 500),
  -- sha256 of the emailed link's token
  token_hash    TEXT NOT NULL UNIQUE,
  expires_at    TIMESTAMPTZ NOT NULL,
  requested_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at  TIMESTAMPTZ,
  cancelled_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One change waiting per company
CREATE UNIQUE INDEX company_email_changes_open ON company_email_changes (company_id) WHERE confirmed_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX idx_company_email_changes_company ON company_email_changes (company_id, created_at DESC);
