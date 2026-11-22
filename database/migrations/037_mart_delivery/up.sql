-- Cleany Mart, step 3 (22 November 2026; docs/mart/README.md): the shops near the customer. A branch delivers within
-- its radius (km around its map pin; none: no limit) and to its delivery areas (none: every area); the app lists the
-- shops that deliver to the customer nearest first, with the arrival time and the fee by distance (the fee covers
-- `fee_base_km`, each km more adds `fee_per_km`: the shop's settings). Cleany marks the big brands for the Mart page's
-- row. A shop can deliver now ("arriving in 20–40 min", its setting `deliver_now`): such an order has no window and
-- keeps the arrival time it was given, with its distance.

ALTER TABLE shop_branches
  ADD COLUMN radius_km NUMERIC(5, 1) CHECK (radius_km > 0 AND radius_km <= 100),
  ADD CONSTRAINT shop_branches_radius_pin CHECK (radius_km IS NULL OR lat IS NOT NULL);

ALTER TABLE shop_stores ADD COLUMN big_brand BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE shop_orders
  ADD COLUMN distance_km NUMERIC(6, 2) CHECK (distance_km >= 0),
  -- Minutes from when it was placed (a range), as the app showed it
  ADD COLUMN eta_min INT CHECK (eta_min >= 0),
  ADD COLUMN eta_max INT,
  ADD CONSTRAINT shop_orders_eta_range CHECK (eta_max >= eta_min);
ALTER TABLE shop_orders DROP CONSTRAINT shop_orders_delivery_type_check, DROP CONSTRAINT shop_orders_check;
ALTER TABLE shop_orders
  ADD CONSTRAINT shop_orders_delivery_type_check CHECK (delivery_type IN ('now', 'window', 'standard', 'visit')),
  ADD CONSTRAINT shop_orders_window_check CHECK (delivery_type IN ('now', 'visit') OR delivery_slot IS NOT NULL);
