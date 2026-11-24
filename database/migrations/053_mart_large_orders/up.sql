-- Cleany Mart, after delivery 8: extra preparation time for large orders (the requirements: each merchant sets its
-- baseline preparation time "and extra preparation time for large orders; branches may differ"). A branch's large
-- orders: from so many items in the basket (its units), so many more minutes to get it ready; both null: none. A
-- delivered-now order's arrival time adds them (the order keeps that time); the shops list's times don't.
ALTER TABLE shop_branches
  ADD COLUMN large_from_items INT CHECK (large_from_items BETWEEN 2 AND 1000),
  ADD COLUMN large_extra_minutes INT CHECK (large_extra_minutes BETWEEN 5 AND 240),
  ADD CONSTRAINT shop_branches_large_order CHECK ((large_from_items IS NULL) = (large_extra_minutes IS NULL));
