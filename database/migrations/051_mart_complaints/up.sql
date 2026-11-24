-- Cleany Mart, after delivery 8: complaints about a shop order. A customer's support request (the app's Help &
-- Support) can be about one of their shop orders (type shop_order): Cleany's team answers it as any request, and the
-- company that runs the order's shop is told and reads it on the order (the customer's words and photos, and the
-- conversation without the team's internal notes).
ALTER TABLE support_requests ADD COLUMN shop_order_id UUID REFERENCES shop_orders(id) ON DELETE SET NULL;
CREATE INDEX idx_support_requests_shop_order ON support_requests (shop_order_id, created_at) WHERE shop_order_id IS NOT NULL;

ALTER TABLE support_requests DROP CONSTRAINT support_requests_type_check;
ALTER TABLE support_requests ADD CONSTRAINT support_requests_type_check
  CHECK (type IN ('booking', 'team', 'late', 'quality', 'damage', 'payment', 'shop_order', 'app', 'account', 'other'));
