-- Cleany Shop's drivers list (Cleany Shop -> Delivery & drivers) linked to Cleany's team (26 November 2026): each driver
-- there can be one of Cleany's team members, the one who signs in to the Team app (an employee ID like E1005) and
-- delivers. Null: not linked yet (a name and phone only, as before).
ALTER TABLE shop_drivers ADD COLUMN staff_id UUID REFERENCES company_staff(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX shop_drivers_staff_unique ON shop_drivers (staff_id) WHERE staff_id IS NOT NULL AND deleted_at IS NULL;
