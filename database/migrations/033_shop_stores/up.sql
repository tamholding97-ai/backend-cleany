-- Cleany Shop becomes several shops (C170, 22 November 2026): Cleany's own shop and partner shops such as Lulu. Each
-- shop belongs to a company (null: Cleany's own company), which accepts its orders and delivers them with its own
-- team in the Team app; a partner's shop pays Cleany an order fee from the company's wallet when it accepts an order.
-- A basket holds one shop's products at a time.

CREATE TABLE shop_stores (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The id the app sees ("cleany", "lulu")
  key             TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  -- null: Cleany's own company
  company_id      UUID REFERENCES companies(id) ON DELETE RESTRICT,
  name_en         TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 80),
  name_ar         TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 80),
  tagline_en      TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_en) <= 120),
  tagline_ar      TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_ar) <= 120),
  -- The ribbon on the shop ("Up to 25% off")
  promo_en        TEXT NOT NULL DEFAULT '' CHECK (char_length(promo_en) <= 40),
  promo_ar        TEXT NOT NULL DEFAULT '' CHECK (char_length(promo_ar) <= 40),
  tags_en         TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags_en) <= 8),
  tags_ar         TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags_ar) <= 8),
  -- "35–50 min" (both null: not shown; Cleany's shop delivers in day windows)
  eta_min         INT CHECK (eta_min BETWEEN 0 AND 1440),
  eta_max         INT CHECK (eta_max BETWEEN 0 AND 1440),
  -- The basket's products must reach this to order (0: no minimum)
  min_order       NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (min_order >= 0),
  -- Cleany's order fee, a share of the products (a partner's shop)
  commission_pct  NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100),
  -- Ordering hours each day, Qatar time (both null: all day)
  opens_at        TIME,
  closes_at       TIME,
  -- Delivery settings as platform_settings 'shop' (Cleany's shop keeps using that row)
  settings        JSONB NOT NULL DEFAULT '{}',
  sort_order      INT NOT NULL DEFAULT 0,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,
  CHECK (eta_min IS NULL OR eta_max IS NULL OR eta_max >= eta_min),
  CHECK ((opens_at IS NULL) = (closes_at IS NULL)),
  CHECK (key <> 'cleany' OR company_id IS NULL)
);
CREATE INDEX idx_shop_stores_company ON shop_stores (company_id) WHERE deleted_at IS NULL;
CREATE TRIGGER shop_stores_set_updated_at BEFORE UPDATE ON shop_stores FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO shop_stores (key, name_en, name_ar, tagline_en, tagline_ar, sort_order)
VALUES ('cleany', 'Cleany Shop', 'متجر كليني', 'Cleaning products our teams use', 'منتجات التنظيف التي تستخدمها فرقنا', 0);

-- Products and orders belong to a shop (all of today's are Cleany's)
ALTER TABLE shop_products
  ADD COLUMN store_key TEXT NOT NULL DEFAULT 'cleany' REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  -- The price before a discount (struck through, "−20%"); null: not on offer
  ADD COLUMN was_price NUMERIC(10, 2) CHECK (was_price IS NULL OR was_price > 0);
CREATE INDEX idx_shop_products_store ON shop_products (store_key, category_key, sort_order) WHERE deleted_at IS NULL;

ALTER TABLE shop_orders ADD COLUMN store_key TEXT NOT NULL DEFAULT 'cleany' REFERENCES shop_stores(key) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE INDEX idx_shop_orders_store ON shop_orders (store_key, created_at DESC);

-- A partner shop's order fee comes from the company's main wallet (a booking's from its category's)
ALTER TABLE wallet_tx ADD COLUMN shop_order_id UUID REFERENCES shop_orders(id) ON DELETE RESTRICT;
CREATE INDEX idx_wallet_tx_shop_order ON wallet_tx (shop_order_id) WHERE shop_order_id IS NOT NULL;
CREATE UNIQUE INDEX wallet_tx_one_shop_fee ON wallet_tx (shop_order_id) WHERE kind = 'order_fee' AND status = 'successful';
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_wallet_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_wallet_check CHECK (
  (kind IN ('deposit', 'order_payment', 'payout') AND category_key IS NULL)
  OR (kind = 'order_fee' AND (category_key IS NOT NULL OR shop_order_id IS NOT NULL))
  OR kind IN ('move', 'refund', 'adjustment'));
ALTER TABLE shop_orders
  ADD COLUMN fee_pct    NUMERIC(5, 2),
  ADD COLUMN fee_amount NUMERIC(10, 2);

-- A partner shop's company keeps its own products and stock (its company dashboard → Shop): who changed the stock
ALTER TABLE shop_stock_moves ADD COLUMN company_user_id UUID REFERENCES company_users(id) ON DELETE SET NULL;
