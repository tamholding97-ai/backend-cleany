-- Back to one wallet per company and one price list in the catalogue (the prices come back empty)
INSERT INTO platform_settings (key, value)
SELECT 'app.home', jsonb_build_object('categories', jsonb_agg(jsonb_build_object('k', key, 'visible', is_active) ORDER BY sort_order))
FROM service_categories
ON CONFLICT (key) DO NOTHING;
UPDATE platform_settings SET value = value - 'round_to' WHERE key = 'booking';
UPDATE platform_settings
   SET value = jsonb_build_object('first_booking_pct', value->'first_booking'->'pct', 'morning_pct', value->'morning'->'pct',
                                  'morning_days', value->'morning'->'days')
 WHERE key = 'discounts' AND value ? 'first_booking';

CREATE OR REPLACE FUNCTION wallet_refresh_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE companies c
     SET wallet_balance = COALESCE((SELECT SUM(t.amount) FROM wallet_tx t
                                     WHERE t.company_id = c.id AND t.status IN ('successful', 'refunded')), 0)
   WHERE c.id = NEW.company_id;
  RETURN NULL;
END;
$$;
DROP TABLE company_wallets;
DELETE FROM wallet_tx WHERE kind = 'move';
DROP INDEX wallet_tx_move;
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_move_check;
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_wallet_check;
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_sign_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_check
  CHECK ((kind IN ('deposit', 'order_payment')) = (amount > 0) OR kind IN ('refund', 'adjustment'));
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_kind_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_kind_check
  CHECK (kind IN ('deposit', 'order_fee', 'order_payment', 'payout', 'refund', 'adjustment'));
ALTER TABLE wallet_tx DROP COLUMN move_id;
ALTER TABLE wallet_tx DROP COLUMN category_key;

DROP INDEX company_services_reviews;
DROP INDEX company_services_one_per_type;
ALTER TABLE company_services DROP COLUMN updated_by, DROP COLUMN updated_by_type, DROP COLUMN reviewed_at, DROP COLUMN reviewed_by,
  DROP COLUMN submitted_at, DROP COLUMN review_note, DROP COLUMN pending_changes, DROP COLUMN review_status;
ALTER TABLE companies DROP COLUMN materials_per_hour;

DROP TABLE service_closed_days;
ALTER TABLE service_categories DROP COLUMN photo_position, DROP COLUMN tint;
-- (IF EXISTS: databases that ran an early copy of 003 never had it)
ALTER TABLE service_types DROP CONSTRAINT IF EXISTS service_types_estimate_check;
ALTER TABLE service_types DROP COLUMN icon;
ALTER TABLE service_types ADD COLUMN rate NUMERIC(10,2);
