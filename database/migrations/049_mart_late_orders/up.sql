-- Cleany Mart, after delivery 8: delay alerts. An order 10 minutes past the latest time its customer was given (the end
-- of "arriving in 20-40 mins", or of its delivery window) and not delivered or cancelled yet is running late: the job
-- shop-late-orders tells the customer and the shop once (late_at: when). An order coming with a visit follows the
-- visit. The orders already late now are marked as told, so nobody gets an old alert when this goes live.
ALTER TABLE shop_orders ADD COLUMN late_at TIMESTAMPTZ;

UPDATE shop_orders o SET late_at = now()
 WHERE o.status IN ('placed', 'confirmed', 'packed', 'out_for_delivery') AND o.delivery_type <> 'visit'
   AND (CASE WHEN o.delivery_type = 'now' THEN o.created_at + make_interval(mins => COALESCE(o.eta_max, 60))
             ELSE (o.delivery_day + (CASE o.delivery_slot WHEN 'w14' THEN time '18:00' WHEN 'w18' THEN time '21:00' ELSE time '14:00' END)) AT TIME ZONE 'Asia/Qatar'
        END) + interval '10 minutes' <= now();

-- The job's search: the orders not delivered yet whose customer and shop haven't been told
CREATE INDEX idx_shop_orders_not_late ON shop_orders (created_at)
  WHERE late_at IS NULL AND status IN ('placed', 'confirmed', 'packed', 'out_for_delivery');
