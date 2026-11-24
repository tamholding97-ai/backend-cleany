-- Cleany Mart, delivery 8, part 2: the shops' card money. Once a partner shop's card order is delivered, its total goes
-- into the company's main wallet (an order payment) with the time it can be paid out (the company's payout days after
-- delivery); a return refunded to the card comes back out of it (a refund of that payment). Payouts: step 2b.

-- When an order payment can be paid out (null: as soon as it's in, e.g. rows from before)
ALTER TABLE wallet_tx ADD COLUMN payable_at TIMESTAMPTZ;

-- One order payment per shop order
CREATE UNIQUE INDEX wallet_tx_one_card_sale ON wallet_tx (shop_order_id)
  WHERE kind = 'order_payment' AND shop_order_id IS NOT NULL AND status = 'successful';
CREATE INDEX idx_wallet_tx_card_sales ON wallet_tx (company_id, payable_at)
  WHERE kind = 'order_payment' AND shop_order_id IS NOT NULL;

-- A return's rows, each once: Cleany's fee back (a refund of the order fee) and, paid by card, its money out of the
-- wallet (a refund of the order payment)
DROP INDEX wallet_tx_one_return_fee;
CREATE UNIQUE INDEX wallet_tx_one_return_row ON wallet_tx (shop_return_id, refund_of)
  WHERE shop_return_id IS NOT NULL AND status = 'successful';
