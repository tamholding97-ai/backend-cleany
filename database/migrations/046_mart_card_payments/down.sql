-- Back to delivery 7: no card payments (orders still waiting for one are cancelled; their payments and refunds go).

UPDATE shop_orders SET status = 'cancelled', payment_status = 'void', cancelled_at = COALESCE(cancelled_at, now()), cancelled_by = 'system'
 WHERE payment_status = 'pending';
DROP TABLE IF EXISTS shop_refunds;
DROP TABLE IF EXISTS shop_payments;
DROP INDEX IF EXISTS idx_shop_orders_unpaid;
ALTER TABLE shop_orders DROP COLUMN IF EXISTS paid_at, DROP COLUMN IF EXISTS pay_by;
ALTER TABLE shop_orders DROP CONSTRAINT shop_orders_payment_status_check;
ALTER TABLE shop_orders ADD CONSTRAINT shop_orders_payment_status_check CHECK (payment_status IN ('paid', 'refunded', 'due', 'collected', 'void'));

-- The live service as delivery 5 left it
CREATE OR REPLACE FUNCTION shop_orders_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.staff_id IS NOT DISTINCT FROM OLD.staff_id
     AND NEW.packed_at IS NOT DISTINCT FROM OLD.packed_at AND NEW.picked_up_at IS NOT DISTINCT FROM OLD.picked_up_at
     AND NEW.arrived_at IS NOT DISTINCT FROM OLD.arrived_at AND NEW.failed_at IS NOT DISTINCT FROM OLD.failed_at
     AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status AND NEW.delivery_day IS NOT DISTINCT FROM OLD.delivery_day
     AND NEW.delivery_slot IS NOT DISTINCT FROM OLD.delivery_slot AND NEW.delivery_type IS NOT DISTINCT FROM OLD.delivery_type THEN
    RETURN NULL;
  END IF;
  PERFORM pg_notify('cleany_live', json_build_object(
    't', 'order',
    'id', NEW.id,
    'ref', NEW.ref,
    'status', NEW.status,
    'member', NEW.member_id,
    'company', (SELECT COALESCE(s.company_id, (SELECT c.id FROM companies c WHERE c.kind = 'cleany' AND c.deleted_at IS NULL LIMIT 1))
                  FROM shop_stores s WHERE s.key = NEW.store_key),
    'branch', NEW.branch_id,
    'staff', NEW.staff_id,
    'was', CASE WHEN TG_OP = 'UPDATE' AND OLD.staff_id IS DISTINCT FROM NEW.staff_id THEN OLD.staff_id END,
    'at', now())::text);
  RETURN NULL;
END $$;
