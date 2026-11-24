-- Cleany Mart, delivery 8, part 2, step 2b: payouts. Cleany's team pays a company's card money by bank transfer and
-- records it (Partners -> Wallets -> Payouts): a payout row in its main wallet (kind payout, method bank_transfer, the
-- bank's reference) with the day the transfer was made.
ALTER TABLE wallet_tx ADD COLUMN paid_on DATE;
ALTER TABLE wallet_tx ADD CONSTRAINT wallet_tx_paid_on_check CHECK (paid_on IS NULL OR kind = 'payout');
CREATE INDEX idx_wallet_tx_payouts ON wallet_tx (created_at DESC) WHERE kind = 'payout';
