-- Back to delivery 8, part 1: the shops' card money leaves the wallets (their balances worked out again)
CREATE TEMP TABLE card_companies ON COMMIT DROP AS
  SELECT DISTINCT company_id FROM wallet_tx WHERE kind = 'order_payment' AND shop_order_id IS NOT NULL;
DELETE FROM wallet_tx r USING wallet_tx p WHERE r.refund_of = p.id AND p.kind = 'order_payment' AND p.shop_order_id IS NOT NULL;
DELETE FROM wallet_tx WHERE kind = 'order_payment' AND shop_order_id IS NOT NULL;
UPDATE company_wallets w
   SET balance = COALESCE((SELECT sum(t.amount) FROM wallet_tx t
                            WHERE t.company_id = w.company_id AND t.category_key IS NOT DISTINCT FROM w.category_key
                              AND t.status IN ('successful', 'refunded')), 0),
       updated_at = now()
 WHERE w.company_id IN (SELECT company_id FROM card_companies);
UPDATE companies c
   SET wallet_balance = COALESCE((SELECT sum(t.amount) FROM wallet_tx t WHERE t.company_id = c.id AND t.status IN ('successful', 'refunded')), 0)
 WHERE c.id IN (SELECT company_id FROM card_companies);

DROP INDEX IF EXISTS wallet_tx_one_return_row;
CREATE UNIQUE INDEX wallet_tx_one_return_fee ON wallet_tx (shop_return_id) WHERE shop_return_id IS NOT NULL AND status = 'successful';
DROP INDEX IF EXISTS idx_wallet_tx_card_sales;
DROP INDEX IF EXISTS wallet_tx_one_card_sale;
ALTER TABLE wallet_tx DROP COLUMN payable_at;
