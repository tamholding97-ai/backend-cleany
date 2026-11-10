-- Services & pricing (decisions of 10 Nov 2026):
--  - One catalogue, kept by Cleany's team: categories and their services ("types") with how long a job takes,
--    and no prices. Each company, Cleany included (company no. 1), offers catalogue services at its own prices.
--  - A partner's price and on/off changes go live at once; a new service, or a new name or description on a
--    live one, waits for Cleany's approval.
--  - Each company has a main wallet and a wallet per category it works in. Money arrives in the main wallet and
--    is moved to a category; a category's services show in the app only while its wallet holds money, and the
--    orders in it take their fee from it. Cleany needs no wallet.
--  - Closed days (public holidays) for the whole platform.

-- ---------------------------------------------------------------- the catalogue

-- No price list in the catalogue: prices are the companies' own (Cleany's are company_services of company no. 1)
ALTER TABLE service_types DROP COLUMN rate;
-- (dropping it also dropped the check that an estimated type has a rate and minimum hours)
ALTER TABLE service_types ADD CONSTRAINT service_types_estimate_check CHECK (pricing = 'quote' OR min_hours IS NOT NULL);
-- The app's icon for each service (its own icon set: broom, snowflake…)
ALTER TABLE service_types ADD COLUMN icon TEXT NOT NULL DEFAULT '' CHECK (char_length(icon) <= 40);

-- The app's tile colour and the point of the photo to keep in view when it is cropped. The photo itself is an
-- attachment (owner service_category, purpose photo).
ALTER TABLE service_categories ADD COLUMN tint TEXT NOT NULL DEFAULT '#80612f' CHECK (tint ~ '^#[0-9a-f]{6}$');
ALTER TABLE service_categories ADD COLUMN photo_position TEXT NOT NULL DEFAULT '50% 50%' CHECK (photo_position ~ '^[0-9]{1,3}% [0-9]{1,3}%$');

-- Days the whole platform is closed (National Day, Eid…): no bookings for any company on them
CREATE TABLE service_closed_days (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  day         DATE NOT NULL UNIQUE,
  name_en     TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 100),
  name_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 100),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER service_closed_days_set_updated_at BEFORE UPDATE ON service_closed_days FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- each company's services and prices

-- What the company charges for cleaning materials, per worker-hour (when it brings them)
ALTER TABLE companies ADD COLUMN materials_per_hour NUMERIC(8,2) NOT NULL DEFAULT 10 CHECK (materials_per_hour >= 0);

-- Cleany's approval: a new service is pending until approved; a live service's new name or description waits in
-- pending_changes ({nameEn, nameAr, descriptionEn, descriptionAr}) while the approved one stays live.
ALTER TABLE company_services ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE company_services ADD COLUMN pending_changes JSONB;
ALTER TABLE company_services ADD COLUMN review_note TEXT CHECK (char_length(review_note) <= 500);
ALTER TABLE company_services ADD COLUMN submitted_at TIMESTAMPTZ;
ALTER TABLE company_services ADD COLUMN reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE company_services ADD COLUMN reviewed_at TIMESTAMPTZ;
-- Who changed it last: a company login or someone at Cleany
ALTER TABLE company_services ADD COLUMN updated_by_type TEXT CHECK (updated_by_type IN ('company_user', 'admin'));
ALTER TABLE company_services ADD COLUMN updated_by UUID;
-- Each catalogue service once per company (a service of its own, under Other services, has no type)
CREATE UNIQUE INDEX company_services_one_per_type ON company_services (company_id, type_key) WHERE type_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX company_services_reviews ON company_services (submitted_at) WHERE deleted_at IS NULL AND (review_status = 'pending' OR pending_changes IS NOT NULL);
-- Services already there (none in production yet) count as approved
UPDATE company_services SET review_status = 'approved', reviewed_at = now();

-- ---------------------------------------------------------------- a wallet per category

-- null = the company's main wallet
ALTER TABLE wallet_tx ADD COLUMN category_key TEXT REFERENCES service_categories(key) ON UPDATE CASCADE ON DELETE RESTRICT;
-- The two rows of one move between the main wallet and a category share it
ALTER TABLE wallet_tx ADD COLUMN move_id UUID;
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_kind_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_kind_check
  CHECK (kind IN ('deposit', 'move', 'order_fee', 'order_payment', 'payout', 'refund', 'adjustment'));
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_sign_check
  CHECK ((kind IN ('deposit', 'order_payment')) = (amount > 0) OR kind IN ('move', 'refund', 'adjustment'));
-- Order fees taken before there were category wallets come from the order's category (or the company's first
-- one), and a refund sits in the same wallet as the row it refunds
UPDATE wallet_tx t
   SET category_key = COALESCE((SELECT b.category_key FROM bookings b WHERE b.id = t.booking_id),
                               (SELECT c.categories[1] FROM companies c WHERE c.id = t.company_id))
 WHERE t.kind = 'order_fee' AND t.category_key IS NULL;
UPDATE wallet_tx r SET category_key = o.category_key
  FROM wallet_tx o
 WHERE r.refund_of = o.id AND r.kind = 'refund' AND r.category_key IS DISTINCT FROM o.category_key;
-- Money comes in and goes out through the main wallet; an order's fee comes from its category's wallet
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_wallet_check CHECK (
  (kind IN ('deposit', 'order_payment', 'payout') AND category_key IS NULL)
  OR (kind = 'order_fee' AND category_key IS NOT NULL)
  OR kind IN ('move', 'refund', 'adjustment'));
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_move_check CHECK ((kind = 'move') = (move_id IS NOT NULL));
CREATE INDEX wallet_tx_move ON wallet_tx (move_id) WHERE move_id IS NOT NULL;

-- Each wallet's balance (the rows that count: successful or refunded), kept by the trigger below
CREATE TABLE company_wallets (
  company_id    UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  -- null = the main wallet
  category_key  TEXT REFERENCES service_categories(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  balance       NUMERIC(12,2) NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT company_wallets_one UNIQUE NULLS NOT DISTINCT (company_id, category_key)
);

-- companies.wallet_balance stays the company's total (main + every category)
CREATE OR REPLACE FUNCTION wallet_refresh_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO company_wallets (company_id, category_key, balance, updated_at)
  VALUES (NEW.company_id, NEW.category_key,
          COALESCE((SELECT SUM(t.amount) FROM wallet_tx t
                     WHERE t.company_id = NEW.company_id AND t.category_key IS NOT DISTINCT FROM NEW.category_key
                       AND t.status IN ('successful', 'refunded')), 0),
          now())
  ON CONFLICT ON CONSTRAINT company_wallets_one DO UPDATE SET balance = EXCLUDED.balance, updated_at = now();
  UPDATE companies c
     SET wallet_balance = COALESCE((SELECT SUM(t.amount) FROM wallet_tx t
                                     WHERE t.company_id = c.id AND t.status IN ('successful', 'refunded')), 0)
   WHERE c.id = NEW.company_id;
  RETURN NULL;
END;
$$;

-- The wallets of rows already there (all in the main wallet)
INSERT INTO company_wallets (company_id, category_key, balance)
SELECT company_id, category_key, SUM(amount) FILTER (WHERE status IN ('successful', 'refunded'))
FROM wallet_tx GROUP BY company_id, category_key
ON CONFLICT ON CONSTRAINT company_wallets_one DO NOTHING;
UPDATE company_wallets SET balance = 0 WHERE balance IS NULL;

-- ---------------------------------------------------------------- settings

-- The discounts get an on/off each, and the morning one names its time of day
UPDATE platform_settings
   SET value = jsonb_build_object(
         'first_booking', jsonb_build_object('enabled', true, 'pct', COALESCE((value->>'first_booking_pct')::numeric, 15)),
         'morning', jsonb_build_object('enabled', true, 'pct', COALESCE((value->>'morning_pct')::numeric, 10),
                                       'days', COALESCE(value->'morning_days', '["sun", "mon", "tue", "wed"]'::jsonb), 'window', 'morning')),
       updated_at = now()
 WHERE key = 'discounts' AND value ? 'first_booking_pct';
-- Hours are rounded up to half hours
UPDATE platform_settings SET value = value || '{"round_to": 0.5}'::jsonb, updated_at = now()
 WHERE key = 'booking' AND NOT value ? 'round_to';
-- Which categories the app's Home shows, and in what order, is now the catalogue's own on/off and order
DELETE FROM platform_settings WHERE key = 'app.home';
