-- Back to step 4: the new roles become managers (the shop roles) or owners stay; drivers and invitations go.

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
    't', 'order', 'id', NEW.id, 'ref', NEW.ref, 'status', NEW.status, 'member', NEW.member_id,
    'company', (SELECT COALESCE(s.company_id, (SELECT c.id FROM companies c WHERE c.kind = 'cleany' AND c.deleted_at IS NULL LIMIT 1))
                  FROM shop_stores s WHERE s.key = NEW.store_key),
    'staff', NEW.staff_id,
    'was', CASE WHEN TG_OP = 'UPDATE' AND OLD.staff_id IS DISTINCT FROM NEW.staff_id THEN OLD.staff_id END,
    'at', now())::text);
  RETURN NULL;
END $$;

ALTER TABLE company_staff
  DROP COLUMN IF EXISTS is_driver,
  DROP COLUMN IF EXISTS vehicle,
  DROP COLUMN IF EXISTS plate,
  DROP COLUMN IF EXISTS licence_no,
  DROP COLUMN IF EXISTS licence_expiry,
  DROP COLUMN IF EXISTS driver_branch_ids,
  DROP COLUMN IF EXISTS available,
  DROP COLUMN IF EXISTS available_at;

DROP TABLE IF EXISTS staff_invites;

ALTER TABLE company_users DROP CONSTRAINT IF EXISTS company_users_branches, DROP CONSTRAINT IF EXISTS company_users_branch_roles;
UPDATE company_users SET role = 'manager' WHERE role NOT IN ('owner', 'manager');
ALTER TABLE company_users DROP COLUMN IF EXISTS branch_ids;
ALTER TABLE company_users DROP CONSTRAINT IF EXISTS company_users_role_check;
ALTER TABLE company_users ADD CONSTRAINT company_users_role_check CHECK (role IN ('owner', 'manager'));
