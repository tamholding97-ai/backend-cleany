-- Cleany Mart, step 5 (23 November 2026; docs/mart/README.md): who does what in a shop's company, and its drivers.
--
-- A company login's role: owner (everything) · manager (everything but the wallet's money and the logins) ·
-- branch_manager (the shop orders, stock and drivers of its branches) · products (products, categories, stock) ·
-- orders (the shop orders and their drivers; all branches or some) · accounts (the wallet and reports). `branch_ids`:
-- the branches it covers (a branch manager at least one; an orders login none: every branch).
--
-- A team member's Team app sign-in by invitation: the company shares a link or code (WhatsApp, SMS from its phone);
-- the member chooses their own password (7 days, once). The company can still set one itself.
--
-- A driver: in what (car, van, motorbike, bicycle), its plate and licence, the branches it delivers from (none: all),
-- and whether it's available now (the Team app's switch).

ALTER TABLE company_users DROP CONSTRAINT IF EXISTS company_users_role_check;
ALTER TABLE company_users
  ADD CONSTRAINT company_users_role_check CHECK (role IN ('owner', 'manager', 'branch_manager', 'products', 'orders', 'accounts')),
  ADD COLUMN branch_ids UUID[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT company_users_branches CHECK (role <> 'branch_manager' OR cardinality(branch_ids) > 0),
  ADD CONSTRAINT company_users_branch_roles CHECK (role IN ('branch_manager', 'orders') OR cardinality(branch_ids) = 0);

CREATE TABLE staff_invites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id    UUID NOT NULL REFERENCES company_staff(id) ON DELETE CASCADE,
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- sha256 of the code (the link carries the code itself)
  code_hash   TEXT NOT NULL UNIQUE,
  created_by  UUID REFERENCES company_users(id) ON DELETE SET NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  -- A newer invitation, the sign-in turned off, or the member removed
  cancelled_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_staff_invites_staff ON staff_invites (staff_id, created_at DESC);

ALTER TABLE company_staff
  ADD COLUMN is_driver BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN vehicle TEXT CHECK (vehicle IN ('car', 'van', 'motorbike', 'bicycle')),
  ADD COLUMN plate TEXT NOT NULL DEFAULT '' CHECK (char_length(plate) <= 20),
  ADD COLUMN licence_no TEXT NOT NULL DEFAULT '' CHECK (char_length(licence_no) <= 40),
  ADD COLUMN licence_expiry DATE,
  ADD COLUMN driver_branch_ids UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN available BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN available_at TIMESTAMPTZ;

-- The live service (step 4) tells a branch's logins too: its order changes carry the branch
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
