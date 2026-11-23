-- Cleany Mart, delivery 7 part 4 (23 November 2026; docs/mart/README.md "The change log"). The audit log, until now
-- Cleany's team's changes in the dashboard, also keeps what a company's own logins change on its shop side (products,
-- prices, stock, categories, branches, the shop's profile and delivery settings, logins and roles, team members and
-- drivers) with each field before and after, and which company and shop an entry is about: the company's owner and
-- managers read their change log (Cleany's team's changes to the shop shown as "Cleany"), Cleany's team reads it on the
-- company's page and in System -> Audit log. Entries are never edited or deleted.

ALTER TABLE audit_log
  -- Who: Cleany's team (user_id), a company login, a team member (the Team app), or the system
  ADD COLUMN actor_type TEXT NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'company_user', 'staff', 'system')),
  ADD COLUMN company_user_id UUID REFERENCES company_users(id) ON DELETE SET NULL,
  ADD COLUMN staff_id UUID REFERENCES company_staff(id) ON DELETE SET NULL,
  -- Their name then (kept if the login or member is removed)
  ADD COLUMN actor_name TEXT CHECK (char_length(actor_name) <= 160),
  -- The company and the shop the entry is about (null: the platform)
  ADD COLUMN company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  ADD COLUMN store_key TEXT CHECK (char_length(store_key) <= 40);
CREATE INDEX idx_audit_log_company ON audit_log (company_id, at DESC) WHERE company_id IS NOT NULL;

-- The team's earlier entries about companies and shops: their company and shop (Cleany's own shop: Cleany's company)
UPDATE audit_log SET company_id = entity_id::uuid
 WHERE entity_type = 'company' AND entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND EXISTS (SELECT 1 FROM companies c WHERE c.id::text = entity_id);
UPDATE audit_log a SET store_key = x.store_key, company_id = x.company_id
  FROM (
    SELECT 'shop_store' AS type, s.key AS id, s.key AS store_key, s.company_id FROM shop_stores s
    UNION ALL SELECT 'shop_product', p.id::text, p.store_key, s.company_id FROM shop_products p JOIN shop_stores s ON s.key = p.store_key
    UNION ALL SELECT 'shop_category', c.id::text, c.store_key, s.company_id FROM shop_categories c JOIN shop_stores s ON s.key = c.store_key
    UNION ALL SELECT 'shop_subcategory', c.id::text, c.store_key, s.company_id FROM shop_subcategories c JOIN shop_stores s ON s.key = c.store_key
    UNION ALL SELECT 'shop_branch', b.id::text, b.store_key, s.company_id FROM shop_branches b JOIN shop_stores s ON s.key = b.store_key
  ) x
 WHERE a.entity_type = x.type AND a.entity_id = x.id;
-- Cleany's own shop (no company of its own) and its delivery settings: Cleany's company
UPDATE audit_log SET store_key = 'cleany' WHERE action = 'shop_settings.update' AND entity_type = 'settings' AND store_key IS NULL;
UPDATE audit_log SET company_id = (SELECT id FROM companies WHERE kind = 'cleany' AND deleted_at IS NULL LIMIT 1)
 WHERE store_key IS NOT NULL AND company_id IS NULL;
