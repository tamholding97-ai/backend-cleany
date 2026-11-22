-- Cleany Mart, step 2 (docs/mart/README.md): a product's details (brand, unit, SKU, barcode, warnings, its safety
-- data sheet, a limit per order), its sizes and packs, Cleany's review, and the stock of each branch.

ALTER TABLE shop_products
  -- Sizes and packs of one product (1 L, 5 L…) are products of one group: each its own price, SKU and stock
  ADD COLUMN group_id       UUID,
  ADD COLUMN sku            TEXT NOT NULL DEFAULT '' CHECK (char_length(sku) <= 60),
  ADD COLUMN barcode        TEXT NOT NULL DEFAULT '' CHECK (char_length(barcode) <= 40),
  ADD COLUMN brand_en       TEXT NOT NULL DEFAULT '' CHECK (char_length(brand_en) <= 60),
  ADD COLUMN brand_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(brand_ar) <= 60),
  -- How it's sold
  ADD COLUMN unit           TEXT NOT NULL DEFAULT 'piece'
                            CHECK (unit IN ('piece', 'bottle', 'can', 'bag', 'box', 'carton', 'pack', 'set', 'roll', 'litre', 'kg', 'metre')),
  -- Safety warnings shown with the product, and a link to its safety data sheet (chemicals)
  ADD COLUMN warning_en     TEXT NOT NULL DEFAULT '' CHECK (char_length(warning_en) <= 1000),
  ADD COLUMN warning_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(warning_ar) <= 1000),
  ADD COLUMN sds_url        TEXT NOT NULL DEFAULT '' CHECK (char_length(sds_url) <= 500),
  -- At most this many in one order (null: the shop's own limit)
  ADD COLUMN max_per_order  INT CHECK (max_per_order BETWEEN 1 AND 999),
  -- Cleany's review: a shop that "reviews new products" has them pending until Cleany approves; Cleany can hide any product
  ADD COLUMN review_status  TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN review_note    TEXT NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  ADD COLUMN cleany_hidden  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN hidden_note    TEXT NOT NULL DEFAULT '' CHECK (char_length(hidden_note) <= 500);
CREATE INDEX idx_shop_products_group ON shop_products (group_id) WHERE group_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX shop_products_one_sku ON shop_products (store_key, lower(sku)) WHERE sku <> '' AND deleted_at IS NULL;
CREATE INDEX idx_shop_products_pending ON shop_products (store_key) WHERE review_status = 'pending' AND deleted_at IS NULL;

-- A shop whose new products wait for Cleany's review before they show
ALTER TABLE shop_stores ADD COLUMN review_products BOOLEAN NOT NULL DEFAULT false;

-- The stock of each branch (a shop with branches): the product's stock is their total
CREATE TABLE shop_branch_stock (
  product_id  UUID NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
  branch_id   UUID NOT NULL REFERENCES shop_branches(id) ON DELETE CASCADE,
  stock       INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, branch_id)
);
CREATE INDEX idx_shop_branch_stock_branch ON shop_branch_stock (branch_id);
CREATE TRIGGER shop_branch_stock_set_updated_at BEFORE UPDATE ON shop_branch_stock FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A shop that has branches already: its products' stock is its main branch's
INSERT INTO shop_branch_stock (product_id, branch_id, stock)
SELECT p.id, b.id, p.stock
  FROM shop_products p JOIN shop_branches b ON b.store_key = p.store_key AND b.is_main AND b.deleted_at IS NULL
 WHERE p.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- Which branch a stock change was in; `transfer`: moved from a removed branch to the main one
ALTER TABLE shop_stock_moves ADD COLUMN branch_id UUID REFERENCES shop_branches(id) ON DELETE SET NULL;
ALTER TABLE shop_stock_moves DROP CONSTRAINT IF EXISTS shop_stock_moves_reason_check;
ALTER TABLE shop_stock_moves ADD CONSTRAINT shop_stock_moves_reason_check
  CHECK (reason IN ('order', 'cancel', 'count', 'received', 'damaged', 'transfer', 'import'));
