-- Cleany Shop in the sample data (npm run db:seed:demo; never in production): 18 placeholder products in the six
-- categories (names from the app's mock-ups; prices, sizes, stock and texts are made up), and two drivers.
-- Disinfectant Spray has only 3 left and the Scented Candle is out of stock. Runs again without adding twice.

INSERT INTO shop_products (category_key, name_en, name_ar, size_en, size_ar, price, stock, desc_en, desc_ar, how_en, how_ar, search_words, best_seller, sort_order)
SELECT v.* FROM (VALUES
  ('cleaning_solutions', 'All-Purpose Cleaner', 'منظف متعدد الاستخدامات', '750 ml', '750 مل', 16.00, 60, 'Cuts through everyday dirt on counters, tables and tiles.', 'يزيل الأوساخ اليومية عن الأسطح والطاولات والبلاط.', 'Spray, wait a moment, wipe with a damp cloth.', 'رشّ وانتظر قليلًا ثم امسح بقطعة قماش مبللة.', 'spray multi surface منظف', true, 1),
  ('cleaning_solutions', 'Disinfectant Spray', 'بخاخ معقم', '500 ml', '500 مل', 22.00, 3, 'Kills 99.9% of germs on hard surfaces.', 'يقضي على 99.9% من الجراثيم على الأسطح الصلبة.', 'Spray 20 cm away, leave 5 minutes, wipe.', 'رشّ من مسافة 20 سم واتركه 5 دقائق ثم امسح.', 'germs معقم', false, 2),
  ('cleaning_solutions', 'Glass Cleaner', 'منظف الزجاج', '750 ml', '750 مل', 14.00, 40, 'Streak-free shine on windows and mirrors.', 'لمعان بلا خطوط على النوافذ والمرايا.', 'Spray and wipe with a microfibre cloth.', 'رشّ وامسح بقطعة مايكروفايبر.', 'window mirror منظف الزجاج', false, 3),
  ('laundry_care', 'Laundry Detergent', 'منظف الغسيل', '3 L', '3 لتر', 45.00, 30, 'Deep clean for whites and colours.', 'تنظيف عميق للملابس البيضاء والملونة.', 'One cap per load; two for heavy dirt.', 'غطاء واحد لكل غسلة؛ غطاءان للأوساخ الكثيفة.', 'detergent washing منظف', true, 1),
  ('laundry_care', 'Fabric Softener', 'منعم الأقمشة', '2 L', '2 لتر', 28.00, 25, 'Soft, fresh-smelling clothes.', 'ملابس ناعمة بعطر منعش.', 'Add to the softener drawer.', 'أضفه إلى درج المنعّم.', 'softener منعم', false, 2),
  ('laundry_care', 'Stain Remover', 'مزيل البقع', '500 ml', '500 مل', 24.00, 20, 'Lifts coffee, food and oil stains.', 'يزيل بقع القهوة والطعام والزيت.', 'Apply to the stain, wait 10 minutes, wash.', 'ضعه على البقعة وانتظر 10 دقائق ثم اغسل.', 'stain بقع', false, 3),
  ('kitchen_care', 'All-Purpose Degreaser', 'مزيل الدهون', '750 ml', '750 مل', 18.00, 50, 'For hobs, hoods and greasy pans.', 'للمواقد وشفاطات المطبخ والأواني الدهنية.', 'Spray, leave 2 minutes, wipe off.', 'رشّ واتركه دقيقتين ثم امسح.', 'grease degreaser دهون', true, 1),
  ('kitchen_care', 'Dishwashing Liquid', 'سائل غسيل الأطباق', '1 L', '1 لتر', 12.00, 80, 'Gentle on hands, tough on grease.', 'لطيف على اليدين وقوي على الدهون.', 'A few drops on a wet sponge.', 'بضع قطرات على إسفنجة مبللة.', 'dishes صحون', false, 2),
  ('kitchen_care', 'Oven Cleaner', 'منظف الفرن', '500 ml', '500 مل', 26.00, 15, 'Removes baked-on grease.', 'يزيل الدهون المحترقة.', 'Spray on a cold oven, leave 20 minutes, wipe.', 'رشّ على فرن بارد واتركه 20 دقيقة ثم امسح.', 'oven فرن', false, 3),
  ('cleaning_tools', 'Microfiber Cloths ×5', 'مناديل مايكروفايبر ×5', '5 pieces', '5 قطع', 25.00, 70, 'Lint-free cloths for every surface.', 'مناديل لا تترك وبرًا لكل الأسطح.', 'Wash at 60 °C, no softener.', 'تُغسل على 60 درجة دون منعّم.', 'cloth مناديل', true, 1),
  ('cleaning_tools', 'Spin Mop Set', 'طقم ممسحة دوارة', '1 set', 'طقم واحد', 85.00, 12, 'Mop and bucket with a spin dryer.', 'ممسحة ودلو مع مجفف دوار.', 'Spin to wring, mop in figure eights.', 'أدِرها للعصر وامسح بحركة دائرية.', 'mop ممسحة', false, 2),
  ('cleaning_tools', 'Scrub Brush', 'فرشاة تنظيف', '1 piece', 'قطعة واحدة', 15.00, 35, 'Firm bristles for grout and corners.', 'شعيرات قوية للفواصل والزوايا.', 'Use with any cleaner; rinse after.', 'استخدمها مع أي منظف واشطفها بعدها.', 'brush فرشاة', false, 3),
  ('home_fragrance', 'Reed Diffuser', 'معطر بالأعواد', '200 ml', '200 مل', 65.00, 18, 'A soft scent for weeks.', 'عطر هادئ لأسابيع.', 'Turn the reeds once a week.', 'اقلب الأعواد مرة أسبوعيًا.', 'diffuser معطر', true, 1),
  ('home_fragrance', 'Oud Room Spray', 'بخاخ عود للغرف', '250 ml', '250 مل', 55.00, 22, 'Rich oud for majlis and living rooms.', 'عود فاخر للمجالس وغرف المعيشة.', 'Spray in the air, away from fabric.', 'رشّ في الهواء بعيدًا عن الأقمشة.', 'oud عود معطر', false, 2),
  ('home_fragrance', 'Scented Candle', 'شمعة معطرة', '220 g', '220 غ', 48.00, 0, 'Burns for about 40 hours.', 'تشتعل نحو 40 ساعة.', 'Trim the wick before lighting.', 'قصّ الفتيل قبل الإشعال.', 'candle شمعة', false, 3),
  ('bathroom_care', 'Bathroom Cleaner', 'منظف الحمام', '750 ml', '750 مل', 17.00, 45, 'For tiles, sinks and tubs.', 'للبلاط والمغاسل وأحواض الاستحمام.', 'Spray, leave 2 minutes, rinse.', 'رشّ واتركه دقيقتين ثم اشطف.', 'bathroom حمام', false, 1),
  ('bathroom_care', 'Limescale Remover', 'مزيل الترسبات الكلسية', '500 ml', '500 مل', 21.00, 28, 'Clears limescale on taps and glass.', 'يزيل الترسبات عن الحنفيات والزجاج.', 'Apply, leave 5 minutes, rinse well.', 'ضعه واتركه 5 دقائق ثم اشطف جيدًا.', 'limescale ترسبات', false, 2),
  ('bathroom_care', 'Toilet Gel', 'جل المرحاض', '750 ml', '750 مل', 13.00, 55, 'Thick gel that clings under the rim.', 'جل كثيف يلتصق تحت الحافة.', 'Squeeze under the rim, brush after 10 minutes.', 'اعصره تحت الحافة ونظّف بالفرشاة بعد 10 دقائق.', 'toilet مرحاض', false, 3)
) AS v(category_key, name_en, name_ar, size_en, size_ar, price, stock, desc_en, desc_ar, how_en, how_ar, search_words, best_seller, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM shop_products p WHERE p.name_en = v.name_en AND p.deleted_at IS NULL);

INSERT INTO shop_drivers (name, phone, van_plate)
SELECT v.* FROM (VALUES ('Rashid', '+974 5550 1201', '123456'), ('Imran', '+974 5550 1202', '234567')) AS v(name, phone, van_plate)
WHERE NOT EXISTS (SELECT 1 FROM shop_drivers d WHERE d.name = v.name AND d.deleted_at IS NULL);
