-- Back to extra preparation time for large orders: no trade licence numbers
ALTER TABLE company_documents
  DROP CONSTRAINT IF EXISTS company_documents_licence_no,
  DROP COLUMN IF EXISTS licence_no;
