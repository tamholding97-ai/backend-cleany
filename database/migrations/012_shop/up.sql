-- Cleany Shop (the app spec v1.8, "Cleany Shop API"): the products in six categories, their stock (every change in
-- shop_stock_moves), the drivers, the carts (a customer's, or a guest's by device until sign-in) and the orders with
-- their items (name and price at the time) and history. The delivery money and windows are platform_settings 'shop';
-- the Shop on/off and the Home banner are in 'app_home'.

CREATE TABLE shop_categories (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name_en     TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 60),
  name_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 60),
  desc_en     TEXT NOT NULL DEFAULT '' CHECK (char_length(desc_en) <= 300),
  desc_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(desc_ar) <= 300),
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER shop_categories_set_updated_at BEFORE UPDATE ON shop_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO shop_categories (key, name_en, name_ar, desc_en, desc_ar, sort_order) VALUES
  ('cleaning_solutions', 'Cleaning Solutions', 'محاليل التنظيف', 'Sprays and liquids for every surface.', 'بخاخات وسوائل لكل الأسطح.', 1),
  ('laundry_care',       'Laundry Care',       'العناية بالغسيل', 'Detergents and softeners for fresh clothes.', 'منظفات ومنعّمات لملابس منعشة.', 2),
  ('kitchen_care',       'Kitchen Care',       'العناية بالمطبخ', 'Degreasers and dish care.', 'مزيلات الدهون والعناية بالأطباق.', 3),
  ('cleaning_tools',     'Cleaning Tools',     'أدوات التنظيف', 'Cloths, mops and brushes.', 'مناديل وممسحات وفرش.', 4),
  ('home_fragrance',     'Home Fragrance',     'معطرات المنزل', 'Diffusers, candles and oud.', 'معطرات وشموع وعود.', 5),
  ('bathroom_care',      'Bathroom Care',      'العناية بالحمام', 'Tiles, glass and limescale.', 'البلاط والزجاج والترسبات الكلسية.', 6);

CREATE TABLE shop_products (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_key  TEXT NOT NULL REFERENCES shop_categories(key) ON UPDATE CASCADE,
  name_en       TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 100),
  name_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 100),
  size_en       TEXT NOT NULL DEFAULT '' CHECK (char_length(size_en) <= 40),
  size_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(size_ar) <= 40),
  price         NUMERIC(10, 2) NOT NULL CHECK (price > 0),
  stock         INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  -- "Only N left" from this many down (and the dashboard's low-stock list)
  low_stock     INT NOT NULL DEFAULT 5 CHECK (low_stock >= 0),
  desc_en       TEXT NOT NULL DEFAULT '' CHECK (char_length(desc_en) <= 2000),
  desc_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(desc_ar) <= 2000),
  how_en        TEXT NOT NULL DEFAULT '' CHECK (char_length(how_en) <= 2000),
  how_ar        TEXT NOT NULL DEFAULT '' CHECK (char_length(how_ar) <= 2000),
  -- Extra words Search finds it by (both languages)
  search_words  TEXT NOT NULL DEFAULT '' CHECK (char_length(search_words) <= 300),
  best_seller   BOOLEAN NOT NULL DEFAULT false,
  sort_order    INT NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX idx_shop_products_category ON shop_products (category_key, sort_order) WHERE deleted_at IS NULL;
CREATE TRIGGER shop_products_set_updated_at BEFORE UPDATE ON shop_products FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shop_drivers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  phone       TEXT NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 20),
  van_plate   TEXT NOT NULL DEFAULT '' CHECK (char_length(van_plate) <= 20),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);
CREATE TRIGGER shop_drivers_set_updated_at BEFORE UPDATE ON shop_drivers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A customer's cart, or a guest's (by the app's device id) until they sign in: then it joins the customer's
CREATE TABLE shop_carts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  device_id   TEXT UNIQUE CHECK (char_length(device_id) <= 200),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((member_id IS NULL) <> (device_id IS NULL))
);
CREATE TABLE shop_cart_lines (
  cart_id     UUID NOT NULL REFERENCES shop_carts(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
  qty         INT NOT NULL CHECK (qty BETWEEN 1 AND 99),
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cart_id, product_id)
);

CREATE SEQUENCE shop_order_seq START 141;
CREATE TABLE shop_orders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref             TEXT NOT NULL UNIQUE DEFAULT ('CS-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('shop_order_seq')::text, 4, '0')),
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  status          TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled')),
  -- window: a day and time chosen (the fee unless free) · standard: free in 2-3 days (the window the server picks)
  -- · visit: with the customer's next visit by Cleany's own team (its day follows the visit)
  delivery_type   TEXT NOT NULL CHECK (delivery_type IN ('window', 'standard', 'visit')),
  delivery_day    DATE NOT NULL,
  delivery_slot   TEXT CHECK (delivery_slot IN ('w10', 'w14', 'w18')),
  booking_id      UUID REFERENCES bookings(id) ON DELETE SET NULL,
  address         JSONB NOT NULL,
  area_key        TEXT,
  contact_phone   TEXT,
  notes           TEXT CHECK (char_length(notes) <= 500),
  subtotal        NUMERIC(10, 2) NOT NULL,
  fee             NUMERIC(10, 2) NOT NULL DEFAULT 0,
  total           NUMERIC(10, 2) NOT NULL,
  pay_method      TEXT NOT NULL CHECK (pay_method IN ('online', 'card_on_delivery', 'cash')),
  payment_status  TEXT NOT NULL CHECK (payment_status IN ('paid', 'refunded', 'due', 'collected', 'void')),
  driver_id       UUID REFERENCES shop_drivers(id) ON DELETE SET NULL,
  idempotency_key TEXT CHECK (char_length(idempotency_key) <= 100),
  cancel_reason   TEXT CHECK (char_length(cancel_reason) <= 500),
  cancelled_by    TEXT CHECK (cancelled_by IN ('customer', 'admin', 'system')),
  packed_at       TIMESTAMPTZ,
  out_at          TIMESTAMPTZ,
  delivered_at    TIMESTAMPTZ,
  cancelled_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, idempotency_key),
  CHECK (delivery_type = 'visit' OR delivery_slot IS NOT NULL)
);
CREATE INDEX idx_shop_orders_member ON shop_orders (member_id, created_at DESC);
CREATE INDEX idx_shop_orders_day ON shop_orders (delivery_day, delivery_slot) WHERE status <> 'cancelled';
CREATE INDEX idx_shop_orders_booking ON shop_orders (booking_id) WHERE booking_id IS NOT NULL;
CREATE TRIGGER shop_orders_set_updated_at BEFORE UPDATE ON shop_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shop_order_items (
  order_id    UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES shop_products(id) ON DELETE RESTRICT,
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL DEFAULT '',
  size_en     TEXT NOT NULL DEFAULT '',
  size_ar     TEXT NOT NULL DEFAULT '',
  price       NUMERIC(10, 2) NOT NULL,
  qty         INT NOT NULL CHECK (qty >= 1),
  total       NUMERIC(10, 2) NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE shop_order_events (
  id          BIGSERIAL PRIMARY KEY,
  order_id    UUID NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('status', 'moved', 'driver', 'payment', 'note')),
  status      TEXT,
  note        TEXT,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('customer', 'admin', 'system')),
  actor_id    UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_shop_order_events ON shop_order_events (order_id, created_at);

-- Every change of a product's stock: an order (minus), a cancelled order (back), or the team's count / delivery / damage
CREATE TABLE shop_stock_moves (
  id          BIGSERIAL PRIMARY KEY,
  product_id  UUID NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
  change      INT NOT NULL,
  stock_after INT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('order', 'cancel', 'count', 'received', 'damaged')),
  order_id    UUID REFERENCES shop_orders(id) ON DELETE SET NULL,
  note        TEXT CHECK (char_length(note) <= 300),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_shop_stock_moves ON shop_stock_moves (product_id, created_at DESC);

-- The delivery settings gain the windows' capacity (0: no limit) and the days without delivery; the Shop and Home
-- banner switches live in 'app_home' (Customer app -> Home & pop-up)
UPDATE platform_settings SET value = (value - 'enabled' - 'home_banner') || '{"capacity":0,"closed_days":[]}'::jsonb WHERE key = 'shop';
