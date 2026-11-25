-- Back to the team members' profile: no paid promotion (its wallet rows go too)
DELETE FROM wallet_tx WHERE refund_of IN (SELECT id FROM wallet_tx WHERE kind = 'promotion');
DROP TABLE IF EXISTS company_promotions;
DROP SEQUENCE IF EXISTS company_promotion_seq;
DELETE FROM wallet_tx WHERE kind = 'promotion';
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_wallet_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_wallet_check CHECK (
  (kind IN ('deposit', 'order_payment', 'payout') AND category_key IS NULL)
  OR (kind = 'order_fee' AND (category_key IS NOT NULL OR shop_order_id IS NOT NULL))
  OR kind IN ('move', 'refund', 'adjustment')
);
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_check1;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_check1 CHECK (kind NOT IN ('order_fee', 'payout') OR amount < 0);
ALTER TABLE wallet_tx DROP CONSTRAINT wallet_tx_kind_check;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_kind_check
  CHECK (kind IN ('deposit', 'move', 'order_fee', 'order_payment', 'payout', 'refund', 'adjustment'));
