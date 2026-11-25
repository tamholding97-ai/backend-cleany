-- Paid promotion (25 November 2026): a company buys Featured or Premium for a week or a month in its dashboard, paid from
-- its main wallet, and shows above the others in the app (its company and its services) until it ends, by itself. Cleany's
-- team sets the prices (platform_settings 'promotions') and can give one for free. The listing Cleany's team sets by hand
-- (companies.listing) stays; the app shows the higher of the two.

CREATE SEQUENCE company_promotion_seq;

CREATE TABLE company_promotions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref              TEXT NOT NULL UNIQUE DEFAULT ('PR-' || to_char(now() AT TIME ZONE 'Asia/Qatar', 'YYYY') || '-' || lpad(nextval('company_promotion_seq')::text, 4, '0')),
  company_id       UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  level            TEXT NOT NULL CHECK (level IN ('featured', 'premium')),
  -- week · month (bought) · days (given by Cleany's team)
  period           TEXT NOT NULL CHECK (period IN ('week', 'month', 'days')),
  days             INT NOT NULL CHECK (days BETWEEN 1 AND 366),
  starts_at        TIMESTAMPTZ NOT NULL,
  ends_at          TIMESTAMPTZ NOT NULL,
  price            NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  -- purchase: the company bought it (its wallet paid) · cleany: given by Cleany's team, free
  source           TEXT NOT NULL CHECK (source IN ('purchase', 'cleany')),
  wallet_tx_id     UUID REFERENCES wallet_tx(id),
  note             TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_by_type  TEXT NOT NULL CHECK (created_by_type IN ('company_user', 'admin')),
  created_by       UUID,
  cancelled_at     TIMESTAMPTZ,
  cancelled_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason    TEXT CHECK (char_length(cancel_reason) <= 500),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK ((source = 'purchase') = (wallet_tx_id IS NOT NULL))
);
CREATE INDEX idx_company_promotions_company ON company_promotions (company_id, ends_at DESC);
-- The app's lists: the promotions running now
CREATE INDEX idx_company_promotions_running ON company_promotions (company_id, level) WHERE cancelled_at IS NULL;

-- Its payment: a wallet row of its own kind, from the main wallet
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_kind_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_kind_check
  CHECK (kind IN ('deposit', 'move', 'order_fee', 'order_payment', 'payout', 'refund', 'adjustment', 'promotion'));
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_check1;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_check1 CHECK (kind NOT IN ('order_fee', 'payout', 'promotion') OR amount < 0);
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_wallet_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_wallet_check CHECK (
  (kind IN ('deposit', 'order_payment', 'payout', 'promotion') AND category_key IS NULL)
  OR (kind = 'order_fee' AND (category_key IS NOT NULL OR shop_order_id IS NOT NULL))
  OR kind IN ('move', 'refund', 'adjustment')
);
