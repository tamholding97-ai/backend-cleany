-- Back to the trade licence's number: no Partner terms
ALTER TABLE companies DROP COLUMN IF EXISTS partner_terms_version;
DELETE FROM legal_documents WHERE kind = 'partner_terms';
ALTER TABLE legal_documents DROP CONSTRAINT IF EXISTS legal_documents_kind_check;
ALTER TABLE legal_documents ADD CONSTRAINT legal_documents_kind_check CHECK (kind IN ('terms', 'privacy'));
