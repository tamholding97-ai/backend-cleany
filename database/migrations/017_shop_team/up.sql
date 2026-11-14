-- The apps' requests, step 3, part 1 (14 November 2026; BUILD-PLAN.md "Decisions: the apps' requests"): Cleany Shop's
-- orders are run in the Team app by Cleany's own company. A new order waits to be accepted ('placed'); the company
-- accepts it (or rejects it) and gives the delivery to one of its team members (its drivers are Cleany team members,
-- signing in to the Team app with an employee ID). Orders already in the shop stay as they are ('confirmed').

ALTER TABLE shop_orders DROP CONSTRAINT IF EXISTS shop_orders_status_check;
ALTER TABLE shop_orders ADD CONSTRAINT shop_orders_status_check
  CHECK (status IN ('placed', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled'));
ALTER TABLE shop_orders ALTER COLUMN status SET DEFAULT 'placed';

ALTER TABLE shop_orders
  ADD COLUMN accepted_at TIMESTAMPTZ,
  -- The delivery's team member (Cleany's company); driver_id stays for the dashboard's own drivers
  ADD COLUMN staff_id    UUID REFERENCES company_staff(id) ON DELETE SET NULL;
CREATE INDEX idx_shop_orders_staff ON shop_orders (staff_id) WHERE staff_id IS NOT NULL;

ALTER TABLE shop_orders DROP CONSTRAINT IF EXISTS shop_orders_cancelled_by_check;
ALTER TABLE shop_orders ADD CONSTRAINT shop_orders_cancelled_by_check CHECK (cancelled_by IN ('customer', 'admin', 'company', 'system'));

ALTER TABLE shop_order_events DROP CONSTRAINT IF EXISTS shop_order_events_actor_type_check;
ALTER TABLE shop_order_events ADD CONSTRAINT shop_order_events_actor_type_check
  CHECK (actor_type IN ('customer', 'admin', 'company_user', 'staff', 'system'));
