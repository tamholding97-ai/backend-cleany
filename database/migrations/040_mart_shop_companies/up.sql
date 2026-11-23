-- Cleany Mart, step 6 (23 November 2026; docs/mart/README.md): shops that Cleany's super admin adds with their
-- company, and the Cleany Mart annex.
--
-- A company that only runs a shop (`offers_services` false) offers no cleaning services: its agreement leaves the
-- services' clauses out, it builds no services profile, and its onboarding is done once its agreement is verified
-- (Cleany then activates it, as every company: documents, agreement and the activation amount in its wallet).
--
-- The agreement of a company that runs a shop carries the Cleany Mart annex (in the document it signs). A company
-- already past its onboarding can be sent an updated agreement: it keeps working under the one in force until the new
-- one is verified (its status doesn't move). A shop can be made active once its company's agreement in force has the
-- annex.
--
-- The trade licence (the municipality's) joins the documents a company can give, optional like the others.

ALTER TABLE companies ADD COLUMN offers_services BOOLEAN NOT NULL DEFAULT true;

DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar', 'cover_pending', 'logo_pending', 'photo_pending',
                                          'doc_cr', 'doc_profile', 'doc_trade', 'signature', 'proof');

-- The permission "Add shops with a new company" (Cleany Shop -> Shops -> Add shop): the super admin's (on a new
-- database the roles come with the seed, which gives the super admin every permission; seeds/004 keeps its names).
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('shop.add', 'shop', 'Add shops with a new company', 'إضافة متاجر مع شركة جديدة', 480)
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'shop.add' FROM roles r WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;
