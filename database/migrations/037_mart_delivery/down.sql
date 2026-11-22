-- Orders delivered now go back to a window: the morning one of their day
UPDATE shop_orders SET delivery_type = 'window', delivery_slot = 'w10' WHERE delivery_type = 'now';
ALTER TABLE shop_orders DROP CONSTRAINT shop_orders_window_check, DROP CONSTRAINT shop_orders_delivery_type_check;
ALTER TABLE shop_orders
  ADD CONSTRAINT shop_orders_delivery_type_check CHECK (delivery_type IN ('window', 'standard', 'visit')),
  ADD CONSTRAINT shop_orders_check CHECK (delivery_type = 'visit' OR delivery_slot IS NOT NULL);
ALTER TABLE shop_orders DROP COLUMN eta_max, DROP COLUMN eta_min, DROP COLUMN distance_km;
ALTER TABLE shop_stores DROP COLUMN big_brand;
ALTER TABLE shop_branches DROP CONSTRAINT shop_branches_radius_pin, DROP COLUMN radius_km;
