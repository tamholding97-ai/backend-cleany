-- Back to drivers with a name and phone only
DROP INDEX IF EXISTS shop_drivers_staff_unique;
ALTER TABLE shop_drivers DROP COLUMN IF EXISTS staff_id;
