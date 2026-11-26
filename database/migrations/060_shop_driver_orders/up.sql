-- 26 November 2026: orders Cleany's team sent out from the main dashboard with a driver from Delivery & drivers who is
-- one of Cleany's team members (shop_drivers.staff_id, migration 059) reach that member in the Team app. From now on
-- the dashboard does it when it sends one out; this gives the ones on their way now (no team member yet) to theirs.
UPDATE shop_orders o
   SET staff_id = d.staff_id, assigned_at = COALESCE(o.assigned_at, o.out_at, now()), picked_up_at = COALESCE(o.picked_up_at, o.out_at, now())
  FROM shop_drivers d
 WHERE o.driver_id = d.id AND d.staff_id IS NOT NULL AND o.staff_id IS NULL AND o.status = 'out_for_delivery';
