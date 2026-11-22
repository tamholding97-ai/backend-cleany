-- Cleany Mart, step 1 (22 November 2026; docs/mart/README.md): a shop's status, its branches, and its own categories
-- and subcategories within Cleany's list.

-- A shop's status, set by Cleany (Cleany Shop -> Shops): setup (being prepared: its company adds its products,
-- branches and categories; not in the app yet) · active (in the app, taking orders) · suspended (out of the app for
-- now: no new orders, the open ones go on) · closed (the same, for good). It shows in the app only while it's active
-- and its company is approved and active (Cleany's own shop: while it's active).
ALTER TABLE shop_stores
  ADD COLUMN status        TEXT NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'active', 'suspended', 'closed')),
  ADD COLUMN status_reason TEXT NOT NULL DEFAULT '' CHECK (char_length(status_reason) <= 500),
  ADD COLUMN status_at     TIMESTAMPTZ;
UPDATE shop_stores SET status = CASE WHEN is_active THEN 'active' ELSE 'suspended' END, status_at = now();
ALTER TABLE shop_stores DROP COLUMN is_active;

-- A shop's branches: where it delivers from. An order goes to the first branch (the main one, then in order) whose
-- delivery zones cover the address's area; a shop without branches delivers to every area, as before.
CREATE TABLE shop_branches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_key     TEXT NOT NULL REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  name_en       TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 80),
  name_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 80),
  -- Where it is: its area, the address in words and the map pin
  area_key      TEXT REFERENCES service_areas(key) ON UPDATE CASCADE ON DELETE SET NULL,
  address       TEXT NOT NULL DEFAULT '' CHECK (char_length(address) <= 300),
  lat           NUMERIC(9, 6) CHECK (lat BETWEEN -90 AND 90),
  lng           NUMERIC(9, 6) CHECK (lng BETWEEN -180 AND 180),
  phone         TEXT NOT NULL DEFAULT '' CHECK (char_length(phone) <= 20),
  -- The areas it delivers to (service_areas keys; empty: every area)
  zones         TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(zones) <= 200),
  -- Its hours each day, Qatar time (both null: all day)
  opens_at      TIME,
  closes_at     TIME,
  -- Minutes to get an order ready (for the arrival time)
  prep_minutes  INT NOT NULL DEFAULT 20 CHECK (prep_minutes BETWEEN 0 AND 1440),
  is_main       BOOLEAN NOT NULL DEFAULT false,
  sort_order    INT NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK ((opens_at IS NULL) = (closes_at IS NULL))
);
CREATE INDEX idx_shop_branches_store ON shop_branches (store_key, sort_order) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX shop_branches_one_main ON shop_branches (store_key) WHERE is_main AND deleted_at IS NULL;
CREATE TRIGGER shop_branches_set_updated_at BEFORE UPDATE ON shop_branches FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE shop_orders ADD COLUMN branch_id UUID REFERENCES shop_branches(id) ON DELETE SET NULL;
CREATE INDEX idx_shop_orders_branch ON shop_orders (branch_id, created_at DESC) WHERE branch_id IS NOT NULL;

-- A shop's categories: the ones of Cleany's list (shop_categories: only what Cleany allows) it chose, in its own order,
-- some hidden. The categories its products are in count too, after the chosen ones.
CREATE TABLE shop_store_categories (
  store_key     TEXT NOT NULL REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE CASCADE,
  category_key  TEXT NOT NULL REFERENCES shop_categories(key) ON UPDATE CASCADE ON DELETE CASCADE,
  sort_order    INT NOT NULL DEFAULT 0,
  is_hidden     BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (store_key, category_key)
);
INSERT INTO shop_store_categories (store_key, category_key, sort_order)
SELECT s.key, c.key, c.sort_order
  FROM shop_stores s JOIN shop_categories c
    ON s.key = 'cleany' OR EXISTS (SELECT 1 FROM shop_products p WHERE p.store_key = s.key AND p.category_key = c.key AND p.deleted_at IS NULL);

-- A shop's own subcategories under one of its categories ("Floor cleaners" -> "Marble", "Wood")
CREATE TABLE shop_subcategories (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_key     TEXT NOT NULL REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE CASCADE,
  category_key  TEXT NOT NULL REFERENCES shop_categories(key) ON UPDATE CASCADE ON DELETE CASCADE,
  name_en       TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 60),
  name_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 60),
  sort_order    INT NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX idx_shop_subcategories ON shop_subcategories (store_key, category_key, sort_order) WHERE deleted_at IS NULL;
CREATE TRIGGER shop_subcategories_set_updated_at BEFORE UPDATE ON shop_subcategories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE shop_products ADD COLUMN subcategory_id UUID REFERENCES shop_subcategories(id) ON DELETE SET NULL;
CREATE INDEX idx_shop_products_subcategory ON shop_products (subcategory_id) WHERE subcategory_id IS NOT NULL;
