-- Cleany Mart, after delivery 8: the trade licence's number (the requirements' merchant details: "trade license number
-- and expiry"). Kept with the trade licence's file, like its date: the company gives it when it sends or renews the
-- licence (or adds it once to the one in force), and Cleany's team adds or corrects it. Optional. The CR certificate's
-- number is the company's CR number (companies.cr_number).
ALTER TABLE company_documents
  ADD COLUMN licence_no TEXT CHECK (char_length(licence_no) BETWEEN 1 AND 40),
  ADD CONSTRAINT company_documents_licence_no CHECK (kind = 'trade' OR licence_no IS NULL);
