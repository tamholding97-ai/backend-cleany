-- Back to step 2a: payouts recorded stay in the wallets (a payout row was allowed before), without their day
DROP INDEX IF EXISTS idx_wallet_tx_payouts;
ALTER TABLE wallet_tx DROP CONSTRAINT IF EXISTS wallet_tx_paid_on_check;
ALTER TABLE wallet_tx DROP COLUMN IF EXISTS paid_on;
