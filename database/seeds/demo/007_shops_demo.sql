-- Several shops in the sample data (C170; npm run db:seed:demo; never in production): a second shop, "Sidra Mart",
-- run by the sample partner Sidra (it accepts and delivers its orders in the Team app; Cleany's order fee is 10% of the
-- products, from Sidra's wallet), with a minimum order of QAR 30, 35–50 minutes, open 07:00–23:00 and five made-up
-- products (one on offer). Cleany Mart (step 1): it's active, sells cleaning supplies only, and delivers from its
-- main branch in Al Sadd to every area; (step 2) the products' stock is that branch's. Runs again without adding twice.

INSERT INTO shop_stores (key, company_id, name_en, name_ar, tagline_en, tagline_ar, promo_en, promo_ar, tags_en, tags_ar, eta_min, eta_max, min_order, commission_pct, opens_at, closes_at, sort_order, settings, status, status_at)
SELECT 'sidra-mart', c.id, 'Sidra Mart', 'سدرة مارت', 'Cleaning supplies, delivered fast', 'مستلزمات التنظيف بتوصيل سريع', 'Up to 20% off', 'خصم حتى 20%',
       ARRAY['Cleaning', 'Tools', 'Offers'], ARRAY['تنظيف', 'أدوات', 'عروض'], 35, 50, 30, 10, '07:00', '23:00', 10,
       '{"fee": 12, "free_over": 100, "free_all": false, "standard_days": 1, "max_per_product": 10, "capacity": 0, "closed_days": []}'::jsonb, 'active', now()
  FROM companies c WHERE c.id = '5a1d0000-0000-4000-8000-000000000001'
ON CONFLICT (key) DO NOTHING;

-- Cleaning only (Cleany Mart): the first version of this sample shop was tagged "Groceries"
UPDATE shop_stores SET tagline_en = 'Cleaning supplies, delivered fast', tagline_ar = 'مستلزمات التنظيف بتوصيل سريع',
       tags_en = ARRAY['Cleaning', 'Tools', 'Offers'], tags_ar = ARRAY['تنظيف', 'أدوات', 'عروض']
 WHERE key = 'sidra-mart' AND 'Groceries' = ANY(tags_en);

-- Its main branch, in Al Sadd, delivering to every area
INSERT INTO shop_branches (store_key, name_en, name_ar, area_key, address, lat, lng, phone, opens_at, closes_at, prep_minutes, is_main)
SELECT 'sidra-mart', 'Al Sadd', 'السد', a.key, 'Sample address, Al Sadd Street', 25.2849, 51.4925, '+97444001234', '07:00', '23:00', 20, true
  FROM service_areas a
 WHERE a.key = 'al_sadd' AND EXISTS (SELECT 1 FROM shop_stores s WHERE s.key = 'sidra-mart')
   AND NOT EXISTS (SELECT 1 FROM shop_branches b WHERE b.store_key = 'sidra-mart' AND b.deleted_at IS NULL);

INSERT INTO shop_products (store_key, category_key, name_en, name_ar, size_en, size_ar, price, was_price, stock, desc_en, desc_ar, search_words, best_seller, sort_order)
SELECT 'sidra-mart', v.* FROM (VALUES
  ('kitchen_care', 'Dishwashing Liquid, Lemon', 'سائل غسيل الأطباق، ليمون', '1.5 L', '1.5 لتر', 11.00, NULL::numeric, 90, 'Lemon dish soap for everyday washing.', 'صابون أطباق بالليمون للغسيل اليومي.', 'dish soap lemon صحون', true, 1),
  ('cleaning_solutions', 'Floor Cleaner, Pine', 'منظف الأرضيات، صنوبر', '2 L', '2 لتر', 16.00, 20.00, 40, 'Fresh pine floor cleaner.', 'منظف أرضيات بعطر الصنوبر.', 'floor pine أرضيات', false, 2),
  ('laundry_care', 'Laundry Powder', 'مسحوق الغسيل', '3 kg', '3 كغ', 32.00, 40.00, 25, 'Powder for front and top loaders.', 'مسحوق للغسالات الأمامية والعلوية.', 'washing powder غسيل', true, 3),
  ('cleaning_tools', 'Kitchen Sponges ×6', 'إسفنج المطبخ ×6', '6 pieces', '6 قطع', 9.00, NULL, 60, 'Two-sided sponges.', 'إسفنج بوجهين.', 'sponge إسفنج', false, 4),
  ('bathroom_care', 'Toilet Rolls ×10', 'مناديل الحمام ×10', '10 rolls', '10 لفات', 19.00, NULL, 50, 'Soft three-ply rolls.', 'لفات ناعمة بثلاث طبقات.', 'tissue toilet مناديل', false, 5)
) AS v(category_key, name_en, name_ar, size_en, size_ar, price, was_price, stock, desc_en, desc_ar, search_words, best_seller, sort_order)
WHERE EXISTS (SELECT 1 FROM shop_stores s WHERE s.key = 'sidra-mart')
  AND NOT EXISTS (SELECT 1 FROM shop_products p WHERE p.name_en = v.name_en AND p.store_key = 'sidra-mart' AND p.deleted_at IS NULL);

-- Cleany Mart (step 2): a shop with branches keeps each branch's stock (the product's stock is their total)
INSERT INTO shop_branch_stock (product_id, branch_id, stock)
SELECT p.id, b.id, p.stock
  FROM shop_products p JOIN shop_branches b ON b.store_key = p.store_key AND b.is_main AND b.deleted_at IS NULL
 WHERE p.store_key = 'sidra-mart' AND p.deleted_at IS NULL
ON CONFLICT (product_id, branch_id) DO NOTHING;
