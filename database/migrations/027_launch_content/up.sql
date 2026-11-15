-- Launch content (15 November 2026, C27 and C117): the Terms of use and the Privacy policy (docs/legal/*.txt), and
-- Help & Support's phone, WhatsApp, address, hours and the FAQs (docs/legal/faqs.json). Each part is written only
-- where Cleany's team hasn't put its own yet: a legal page only while its latest version is still the placeholder
-- (it becomes the next version, which the app asks customers to accept), the contact fields only when empty, the
-- FAQs only when there are none. Edit them afterwards in the dashboard (Content -> Legal pages, Support).

INSERT INTO legal_documents (kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance, changes_en, changes_ar)
SELECT 'terms', d.version + 1, $c$Terms of use$c$, $c$شروط الاستخدام$c$,
       $c$These Terms of use apply to the Cleany app, the website cleany.qa and the services booked through them. They are an agreement between you and Cleany Facility Services W.L.L., a company registered in the State of Qatar, with its address at Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar ("Cleany", "we", "us"). By creating an account, booking a service or placing an order you accept these Terms. If you don't accept them, please don't use Cleany.

1. What Cleany is

Cleany is a platform for booking home and business services in Qatar, such as cleaning, deep cleaning, air-conditioning service and maintenance, and for buying cleaning products from Cleany Shop. Services are carried out either by Cleany's own team or by independent partner companies that Cleany has reviewed and approved ("partner companies"). Each booking shows which company will do the work.

When a partner company carries out a service, it does so in its own name and is responsible for the work, its team and its own licences. Cleany arranges the booking, passes on your request and payment details, and handles the customer support for the booking. Partner companies have their own agreement with Cleany; these Terms don't make them Cleany's employees or agents.

2. Your account

You need to be at least 18 years old to create an account. You sign up with a Qatar mobile number and may add an email address; we send codes to confirm them. Keep your password and codes to yourself: you are responsible for what is done with your account. You can see the devices signed in to your account, sign any of them out, and delete your account from the app at any time. Deleting your account ends your access; we keep the records we must keep by law (see the Privacy policy).

You can also book on the website without an account. You then receive a private link to follow your booking: anyone with that link can see the booking, so don't share it.

Please give true and complete information, in particular your name, mobile number and the address of the visit.

3. Booking a service

Some services have a price straight away (an estimate based on your answers, such as the number of rooms, the hours and the team size). Others are priced by quotation: the company may first visit to inspect, then sends a final quotation that you accept or decline in the app. A quotation is valid for the period shown on it.

A booking is a request until the company accepts it. When it accepts, it confirms the arrival time within the time of day you chose. If no company can take the request, or the company declines it, you are told and nothing is charged.

The price you see includes the services, any materials and any discount that applies, and the total you will pay. Value added tax is shown if it applies. If the work needed turns out to be different from what you described (for example a larger home, or a different fault), the company may tell you a new price before carrying on; you can accept it or stop the visit.

Please make sure someone aged 18 or over is present, that the team can reach the address at the agreed time, and that water and electricity are available. Keep valuables, cash and medicines out of the way. The team may refuse work that is unsafe or unlawful.

4. Moving and cancelling a booking

You can move or cancel a booking in the app. The cancellation and rescheduling policy for your booking, including until when a change is free and the fee for a late cancellation, is shown in the app before you confirm the booking and again before you cancel. Once the company has accepted a booking, a cancellation may be sent to the company as a request. A late cancellation, or a visit where the team cannot get in or cannot work because of the customer, may be charged as the policy says.

If the company cannot carry out a visit it accepted, it tells you why, and you are not charged for that visit.

5. Payment

You pay the amount shown in the app, by the methods the app offers for your booking: today cash or card to the team at the visit, and when available a payment link or online payment. You receive a receipt in the app for each payment. Refunds are made to the method you paid with, or as agreed with you for cash payments.

6. Reviews

After a visit you can rate it and leave a comment. Reviews must be your own honest experience and must not contain offensive language, personal details of others or advertising. Cleany may hold back or remove a review that breaks these rules. A company may reply to your review.

7. Cleany Shop

Products are sold by Cleany. Prices, delivery fees and delivery times are shown before you place the order. You can cancel an order until it is packed. Orders are paid as shown at checkout. If a product arrives damaged or is not what you ordered, contact us through Help & Support within 7 days of delivery.

8. Photos and messages you send

You may add photos to a booking or a support request. Send only photos you have the right to share, and avoid photographing people. You allow Cleany and the company doing the job to use them to understand, price and carry out the work and to handle your request.

9. Acceptable use

Don't misuse Cleany: no false bookings, no attempts to get around payments or to book a partner company's team directly to avoid Cleany, no harassment of team members, and no attempts to break into, copy or overload the app, the website or their systems. We may suspend or close an account that does.

10. Liability

Cleany and the companies take reasonable care in carrying out the services. If something is damaged or goes wrong during a visit, tell us through Help & Support within 48 hours of the visit, with photos where you can, and we will look into it with the company concerned.

To the extent the law allows, Cleany is not liable for indirect losses, or for losses caused by information you gave that was wrong, by events outside reasonable control, or by a partner company beyond Cleany's own part in arranging the booking. Nothing in these Terms limits any right you have under the laws of Qatar, including Law No. 8 of 2008 on Consumer Protection, that cannot be limited.

11. Changes to the service and to these Terms

We may change the app, the website and these Terms. When we change the Terms we publish the new version with a short note of what changed; the app asks you to accept a new version before you continue. The version you accepted applies to bookings made before the change.

12. Law and disputes

These Terms are governed by the laws of the State of Qatar. Please contact us first so we can try to settle any complaint. If we can't, the courts of Qatar have jurisdiction.

13. Contact

Help & Support in the app, the contact page on cleany.qa, info@cleany.qa or +974 3133 3973 (also on WhatsApp). Cleany Facility Services W.L.L., Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar.$c$,
       $c$تسري شروط الاستخدام هذه على تطبيق كليني وموقع cleany.qa والخدمات التي تُحجز من خلالهما. وهي اتفاق بينك وبين كليني لخدمات المرافق ذ.م.م، شركة مسجلة في دولة قطر، وعنوانها برج مارينا توينز A، الطابق 23، المكتب 234، لوسيل، قطر ("كليني" أو "نحن"). بإنشائك حسابًا أو حجزك خدمة أو تقديمك طلبًا فإنك توافق على هذه الشروط. إن لم توافق عليها فيُرجى عدم استخدام كليني.

1. ما هي كليني

كليني منصة لحجز خدمات المنازل والشركات في قطر، مثل التنظيف والتنظيف العميق وصيانة المكيفات وأعمال الصيانة، ولشراء منتجات التنظيف من متجر كليني. يقوم بالخدمات إما فريق كليني نفسه أو شركات شريكة مستقلة راجعتها كليني ووافقت عليها ("الشركات الشريكة"). ويظهر في كل حجز اسم الشركة التي ستنفذ العمل.

عندما تنفذ شركة شريكة خدمة ما فإنها تنفذها باسمها وتكون مسؤولة عن العمل وعن فريقها وعن تراخيصها. وتتولى كليني ترتيب الحجز ونقل طلبك وبيانات الدفع، ودعم العملاء الخاص بالحجز. وللشركات الشريكة اتفاقها الخاص مع كليني، ولا تجعلها هذه الشروط موظفين لدى كليني أو وكلاء عنها.

2. حسابك

يجب أن يكون عمرك 18 عامًا على الأقل لإنشاء حساب. تسجّل برقم جوال قطري ويمكنك إضافة بريد إلكتروني، ونرسل إليك رموزًا لتأكيدهما. احتفظ بكلمة المرور والرموز لنفسك، فأنت مسؤول عمّا يتم بحسابك. يمكنك أن ترى الأجهزة المسجّل دخولها إلى حسابك، وأن تُخرج أيًّا منها، وأن تحذف حسابك من التطبيق في أي وقت. ينهي حذف الحساب وصولك إليه، ونحتفظ بالسجلات التي يُلزمنا القانون بالاحتفاظ بها (انظر سياسة الخصوصية).

يمكنك أيضًا الحجز من الموقع دون حساب، ويصلك عندئذ رابط خاص لمتابعة حجزك. يستطيع كل من لديه هذا الرابط رؤية الحجز، فلا تشاركه مع أحد.

يُرجى تقديم معلومات صحيحة وكاملة، ولا سيما اسمك ورقم جوالك وعنوان الزيارة.

3. حجز خدمة

لبعض الخدمات سعر فوري (تقدير مبني على إجاباتك، مثل عدد الغرف والساعات وعدد أفراد الفريق). وتُسعَّر خدمات أخرى بعرض سعر: قد تزورك الشركة أولًا للمعاينة، ثم ترسل عرض سعر نهائيًا تقبله أو ترفضه في التطبيق. ويكون عرض السعر صالحًا للمدة المبيّنة فيه.

الحجز طلبٌ إلى أن تقبله الشركة. وعند قبوله تؤكد الشركة وقت الوصول ضمن الفترة التي اخترتها من اليوم. وإن لم تستطع أي شركة تلبية الطلب، أو رفضته الشركة، نبلغك بذلك ولا يُحتسب عليك أي مبلغ.

يشمل السعر المعروض الخدمات وأي مواد وأي خصم ينطبق، والمبلغ الإجمالي الذي ستدفعه، وتظهر ضريبة القيمة المضافة إن وُجدت. وإن تبيّن أن العمل المطلوب يختلف عمّا وصفته (كأن يكون المنزل أكبر أو العطل مختلفًا)، فللشركة أن تبلغك بسعر جديد قبل المتابعة، ولك أن تقبله أو توقف الزيارة.

يُرجى التأكد من وجود شخص لا يقل عمره عن 18 عامًا، ومن أن الفريق يستطيع الوصول إلى العنوان في الوقت المتفق عليه، ومن توفر الماء والكهرباء. أبعِد الأشياء الثمينة والنقود والأدوية. وللفريق أن يرفض أي عمل غير آمن أو مخالف للقانون.

4. تغيير موعد الحجز وإلغاؤه

يمكنك تغيير موعد الحجز أو إلغاؤه من التطبيق. وتظهر سياسة الإلغاء وتغيير الموعد الخاصة بحجزك، بما فيها المدة التي يكون فيها التغيير مجانيًا ورسوم الإلغاء المتأخر، في التطبيق قبل تأكيد الحجز ومرة أخرى قبل الإلغاء. وبعد أن تقبل الشركة الحجز قد يُرسل الإلغاء إليها على شكل طلب. وقد يُحتسب الإلغاء المتأخر، أو الزيارة التي لا يتمكن فيها الفريق من الدخول أو العمل بسبب العميل، وفق ما تنص عليه السياسة.

وإن لم تتمكن الشركة من تنفيذ زيارة قبلتها فإنها تبلغك بالسبب، ولا يُحتسب عليك أي مبلغ عن تلك الزيارة.

5. الدفع

تدفع المبلغ المبيّن في التطبيق بالطرق التي يتيحها التطبيق لحجزك: حاليًا نقدًا أو بالبطاقة للفريق عند الزيارة، وعند توفرهما برابط دفع أو بالدفع الإلكتروني. ويصلك إيصال في التطبيق عن كل دفعة. وتُردّ المبالغ إلى طريقة الدفع التي استخدمتها، أو بالطريقة المتفق عليها معك للمدفوعات النقدية.

6. التقييمات

يمكنك بعد الزيارة تقييمها وكتابة تعليق. يجب أن يعبّر التقييم عن تجربتك الصادقة، وألا يتضمن ألفاظًا مسيئة أو بيانات شخصية لغيرك أو إعلانات. ولكليني أن تحجب أو تحذف أي تقييم يخالف هذه القواعد، وللشركة أن ترد على تقييمك.

7. متجر كليني

تبيع كليني المنتجات بنفسها. وتظهر الأسعار ورسوم التوصيل ومواعيده قبل تقديم الطلب. يمكنك إلغاء الطلب إلى أن يتم تجهيزه، ويُدفع الطلب كما هو مبيّن عند إتمام الشراء. وإن وصل منتج تالفًا أو مختلفًا عمّا طلبت فتواصل معنا عبر المساعدة والدعم خلال 7 أيام من التسليم.

8. الصور والرسائل التي ترسلها

يمكنك إضافة صور إلى الحجز أو إلى طلب الدعم. أرسل فقط الصور التي يحق لك مشاركتها، وتجنّب تصوير الأشخاص. وتأذن لكليني وللشركة المنفذة باستخدامها لفهم العمل وتسعيره وتنفيذه ومعالجة طلبك.

9. الاستخدام المقبول

لا تُسئ استخدام كليني: لا حجوزات وهمية، ولا محاولات للتهرب من الدفع أو لحجز فريق شركة شريكة مباشرة لتجاوز كليني، ولا إساءة إلى أفراد الفرق، ولا محاولات لاختراق التطبيق أو الموقع أو أنظمتهما أو نسخها أو إثقالها. ولنا أن نوقف أو نغلق أي حساب يفعل ذلك.

10. المسؤولية

تبذل كليني والشركات عناية معقولة في تنفيذ الخدمات. وإن تضرر شيء أو حدث خطأ أثناء الزيارة فأبلغنا عبر المساعدة والدعم خلال 48 ساعة من الزيارة، مع صور إن أمكن، وسنتابع الأمر مع الشركة المعنية.

وفي الحدود التي يسمح بها القانون، لا تتحمل كليني المسؤولية عن الخسائر غير المباشرة، ولا عن الخسائر الناتجة عن معلومات غير صحيحة قدّمتها، أو عن ظروف خارجة عن السيطرة المعقولة، أو عن شركة شريكة فيما يتجاوز دور كليني في ترتيب الحجز. ولا يحدّ أي مما ورد في هذه الشروط من أي حق لك بموجب قوانين دولة قطر لا يجوز الحد منه، بما فيها القانون رقم 8 لسنة 2008 بشأن حماية المستهلك.

11. التغييرات على الخدمة وعلى هذه الشروط

قد نغيّر التطبيق والموقع وهذه الشروط. وعند تغيير الشروط ننشر النسخة الجديدة مع ملاحظة قصيرة بما تغيّر، ويطلب منك التطبيق الموافقة على النسخة الجديدة قبل المتابعة. وتسري النسخة التي وافقت عليها على الحجوزات التي تمت قبل التغيير.

12. القانون والنزاعات

تخضع هذه الشروط لقوانين دولة قطر. يُرجى التواصل معنا أولًا لنحاول حل أي شكوى، وإن تعذّر ذلك تختص محاكم دولة قطر بالنظر فيها.

13. التواصل

المساعدة والدعم في التطبيق، أو صفحة التواصل على cleany.qa، أو info@cleany.qa، أو ‎+974 3133 3973 (وعلى واتساب أيضًا). كليني لخدمات المرافق ذ.م.م، برج مارينا توينز A، الطابق 23، المكتب 234، لوسيل، قطر.$c$,
       true, $c$First full version.$c$, $c$النسخة الكاملة الأولى.$c$
  FROM (SELECT version, body_en FROM legal_documents WHERE kind = 'terms' ORDER BY version DESC LIMIT 1) d
 WHERE d.body_en LIKE 'Replace this text%';

INSERT INTO legal_documents (kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance, changes_en, changes_ar)
SELECT 'privacy', d.version + 1, $c$Privacy policy$c$, $c$سياسة الخصوصية$c$,
       $c$This Privacy policy explains what personal data Cleany Facility Services W.L.L. ("Cleany", "we", "us") collects through the Cleany app, the Team app and the website cleany.qa, why, who sees it, how long we keep it and the choices you have. We handle personal data in line with the laws of the State of Qatar, including Law No. 13 of 2016 on the Protection of Personal Data Privacy.

1. What we collect

Your account: your name, Qatar mobile number, email address (if you add one), password (stored only in a scrambled form we can't read), language, profile photo (if you add one) and the versions of these Terms and this policy you accepted.

Your bookings and orders: the services you choose and your answers about them (such as rooms, hours, materials, the property type and floor), the address and its map pin, the day and time, notes for the team, the photos you add, the quotations, the visit's progress, payments and receipts, cancellations and their reasons, your ratings and reviews, and Cleany Shop orders and their delivery.

Help & Support: your requests, messages and photos, and your feedback.

Your devices: the device's platform and model, an app-generated device ID, the app version and the device name you see under signed-in devices, the sign-in times, and a push notification token if you allow notifications. Our servers also record technical logs (such as the IP address and the time of a request) to keep the service secure and working.

On the website: what you send in the booking form, the contact form or to download the company profile (your name, email or mobile, company and message), the page you sent it from, and the campaign that brought you if the link had one (for example utm_source).

Visits to the website are counted without cookies: for each page view we keep the page, the language, the type of device (phone, tablet or computer), the site you came from and the campaign. To count unique visitors we keep a code made from that day, your connection and your browser, which changes every day and can't be turned back into your IP address. We don't count search engine robots. These records are deleted after about 13 months.

2. Cookies and the TikTok Pixel

The website uses only what it needs to work (for example remembering your language and your cookie choice in your browser). With your permission, it also loads the TikTok Pixel, which tells TikTok when someone who came from a TikTok advert sends a booking, a partner application, a message or downloads the company profile, so we can measure our adverts. It loads only after you choose Accept in the cookie banner, and you can change your choice at any time with Cookie settings at the bottom of every page. TikTok handles that data under its own privacy policy.

3. Why we use it

To create and secure your account and confirm your number and email; to price, book, carry out, and follow your bookings and orders; to take payments and issue receipts; to send you the notices about your bookings and account (by notification, SMS or email) and, if you agree, offers and news; to answer your requests and complaints; to publish reviews; to prevent fraud and misuse; to improve the service through statistics; and to keep the records the law requires.

We send offers only if you allow them in the app's notification settings; you can turn them off there at any time. Messages about your bookings and your account's security are always sent.

4. Who sees it

The company that carries out your booking (Cleany's own team or a partner company) sees what it needs to do the job: your name, mobile number, the address and pin, your answers, notes and photos, and the payment due. The team members assigned to your visit see the same. Partner companies must use it only for your booking.

You see the name and job title of the team members coming to you; we don't give out their personal numbers.

Our service providers process data for us under contract: hosting and email (Hostinger), push notifications (Google Firebase) and, with your permission, TikTok for advert measurement. When we add SMS delivery, online card payments and maps, the providers will be named here. Some of them may process data outside Qatar, with the safeguards the law requires.

We may also share data when the law requires it, to protect people's safety, or if Cleany's business is transferred, in which case this policy continues to apply. We don't sell personal data.

5. How long we keep it

Your account data for as long as you have the account. When you delete your account we remove or anonymise your profile, addresses, photos and devices, and keep the bookings, payments and receipts for as long as the laws of Qatar require for accounting and tax records. Website messages and leads are kept for 24 months after they are closed; visit counts for about 13 months; server logs for 90 days.

6. Your choices and rights

In the app you can see and change your profile, addresses and notification settings, see your signed-in devices and sign them out, and delete your account. You can also ask us for a copy of your personal data, to correct it, to delete it, or to object to its use, by writing to info@cleany.qa or through Help & Support. We will answer within 30 days. If you are not satisfied with our answer you may complain to the competent authority in Qatar.

7. Security

Data is sent over encrypted connections, passwords are stored scrambled, photos and documents are private to the people who need them, and access by our team is limited by role and recorded. No system is entirely safe, so please keep your password and codes to yourself and tell us at once if you think your account was used by someone else.

8. Children

Cleany is not meant for anyone under 18, and we don't knowingly collect their data.

9. Changes

When we change this policy we publish the new version with a short note of what changed; the app asks you to accept an important change before you continue.

10. Contact

Cleany Facility Services W.L.L., Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar. Email: info@cleany.qa. Phone and WhatsApp: +974 3133 3973.$c$,
       $c$توضح سياسة الخصوصية هذه البيانات الشخصية التي يجمعها كليني لخدمات المرافق ذ.م.م ("كليني" أو "نحن") من خلال تطبيق كليني وتطبيق الفريق وموقع cleany.qa، وسبب جمعها، ومن يطّلع عليها، ومدة الاحتفاظ بها، والخيارات المتاحة لك. ونتعامل مع البيانات الشخصية وفق قوانين دولة قطر، ومنها القانون رقم 13 لسنة 2016 بشأن حماية خصوصية البيانات الشخصية.

1. ما نجمعه

حسابك: اسمك، ورقم جوالك القطري، وبريدك الإلكتروني (إن أضفته)، وكلمة المرور (تُحفظ بصيغة مشفّرة لا يمكننا قراءتها)، ولغتك، وصورتك الشخصية (إن أضفتها)، ونسخ الشروط وهذه السياسة التي وافقت عليها.

حجوزاتك وطلباتك: الخدمات التي تختارها وإجاباتك عنها (مثل الغرف والساعات والمواد ونوع العقار والطابق)، والعنوان وموقعه على الخريطة، واليوم والوقت، وملاحظاتك للفريق، والصور التي تضيفها، وعروض الأسعار، وسير الزيارة، والمدفوعات والإيصالات، والإلغاءات وأسبابها، وتقييماتك ومراجعاتك، وطلبات متجر كليني وتوصيلها.

المساعدة والدعم: طلباتك ورسائلك وصورك، وملاحظاتك.

أجهزتك: نظام الجهاز وطرازه، ومعرّف للجهاز ينشئه التطبيق، وإصدار التطبيق، واسم الجهاز الذي تراه ضمن الأجهزة المسجّل دخولها، وأوقات تسجيل الدخول، ورمز الإشعارات إن سمحت بها. وتسجّل خوادمنا أيضًا سجلات تقنية (مثل عنوان IP ووقت الطلب) للحفاظ على أمان الخدمة وعملها.

على الموقع: ما ترسله في نموذج الحجز أو نموذج التواصل أو لتنزيل ملف تعريف الشركة (اسمك، وبريدك أو جوالك، وشركتك، ورسالتك)، والصفحة التي أرسلته منها، والحملة التي أوصلتك إن كان الرابط يتضمنها (مثل utm_source).

تُحتسب زيارات الموقع دون ملفات تعريف الارتباط: نحتفظ لكل صفحة تُعرض بالصفحة واللغة ونوع الجهاز (هاتف أو جهاز لوحي أو حاسوب) والموقع الذي أتيت منه والحملة. ولحساب الزوار المختلفين نحتفظ برمز مكوّن من ذلك اليوم واتصالك ومتصفحك، يتغيّر كل يوم ولا يمكن تحويله إلى عنوان IP الخاص بك. ولا نحتسب برامج محركات البحث. وتُحذف هذه السجلات بعد نحو 13 شهرًا.

2. ملفات تعريف الارتباط وبكسل تيك توك

لا يستخدم الموقع إلا ما يحتاجه ليعمل (مثل تذكّر لغتك واختيارك بشأن ملفات تعريف الارتباط في متصفحك). وبإذنك يحمّل أيضًا بكسل تيك توك، الذي يُعلم تيك توك عندما يرسل شخص جاء من إعلان على تيك توك حجزًا أو طلب شراكة أو رسالة أو ينزّل ملف تعريف الشركة، لنقيس أداء إعلاناتنا. ولا يُحمَّل إلا بعد أن تختار "موافق" في شريط ملفات تعريف الارتباط، ويمكنك تغيير اختيارك في أي وقت من "إعدادات ملفات تعريف الارتباط" أسفل كل صفحة. وتتعامل تيك توك مع تلك البيانات وفق سياسة الخصوصية الخاصة بها.

3. لماذا نستخدمها

لإنشاء حسابك وحمايته وتأكيد رقمك وبريدك؛ ولتسعير حجوزاتك وطلباتك وحجزها وتنفيذها ومتابعتها؛ ولتحصيل المدفوعات وإصدار الإيصالات؛ ولإرسال الإشعارات الخاصة بحجوزاتك وحسابك (بالإشعارات أو الرسائل النصية أو البريد) وكذلك العروض والأخبار إن وافقت؛ وللرد على طلباتك وشكاواك؛ ولنشر التقييمات؛ ولمنع الاحتيال وسوء الاستخدام؛ ولتحسين الخدمة من خلال الإحصاءات؛ وللاحتفاظ بالسجلات التي يتطلبها القانون.

لا نرسل العروض إلا إذا سمحت بها في إعدادات الإشعارات في التطبيق، ويمكنك إيقافها من هناك في أي وقت. أما الرسائل الخاصة بحجوزاتك وأمان حسابك فتُرسل دائمًا.

4. من يطّلع عليها

تطّلع الشركة المنفذة لحجزك (فريق كليني أو شركة شريكة) على ما تحتاجه لأداء العمل: اسمك، ورقم جوالك، والعنوان وموقعه، وإجاباتك وملاحظاتك وصورك، والمبلغ المستحق. ويطّلع على ذلك أيضًا أفراد الفريق المكلّفون بزيارتك. وعلى الشركات الشريكة ألا تستخدمها إلا لحجزك.

وترى أنت اسم أفراد الفريق القادمين إليك ومسمّاهم الوظيفي، ولا نعطي أرقامهم الشخصية.

ويعالج مزودو الخدمات لدينا البيانات نيابة عنا بموجب عقود: الاستضافة والبريد (Hostinger)، والإشعارات (Google Firebase)، وتيك توك لقياس الإعلانات بإذنك. وعند إضافة الرسائل النصية والدفع الإلكتروني بالبطاقات والخرائط سنذكر مزوديها هنا. وقد يعالج بعضهم البيانات خارج قطر مع الضمانات التي يتطلبها القانون.

وقد نشارك البيانات أيضًا عندما يُلزمنا القانون بذلك، أو لحماية سلامة الأشخاص، أو في حال نقل نشاط كليني إلى جهة أخرى، وتظل هذه السياسة سارية في تلك الحالة. ولا نبيع البيانات الشخصية.

5. مدة الاحتفاظ بها

نحتفظ ببيانات حسابك ما دام الحساب قائمًا. وعند حذف حسابك نحذف ملفك الشخصي وعناوينك وصورك وأجهزتك أو نجعلها مجهولة الهوية، ونحتفظ بالحجوزات والمدفوعات والإيصالات للمدة التي تتطلبها قوانين دولة قطر للسجلات المحاسبية والضريبية. ونحتفظ برسائل الموقع والعملاء المحتملين لمدة 24 شهرًا بعد إغلاقها، وبإحصاءات الزيارات نحو 13 شهرًا، وبسجلات الخوادم 90 يومًا.

6. خياراتك وحقوقك

يمكنك في التطبيق أن ترى ملفك الشخصي وعناوينك وإعدادات الإشعارات وتغيّرها، وأن ترى الأجهزة المسجّل دخولها وتُخرجها، وأن تحذف حسابك. ويمكنك أيضًا أن تطلب منا نسخة من بياناتك الشخصية، أو تصحيحها، أو حذفها، أو الاعتراض على استخدامها، بالكتابة إلى info@cleany.qa أو عبر المساعدة والدعم، وسنرد خلال 30 يومًا. وإن لم تكن راضيًا عن ردّنا فلك أن تتقدم بشكوى إلى الجهة المختصة في دولة قطر.

7. الأمان

تُرسل البيانات عبر اتصالات مشفّرة، وتُحفظ كلمات المرور مشفّرة، وتكون الصور والمستندات خاصة بمن يحتاجون إليها فقط، ويقتصر وصول فريقنا وفق الصلاحيات ويُسجَّل. ولا يوجد نظام آمن تمامًا، لذا يُرجى الاحتفاظ بكلمة المرور والرموز لنفسك، وإبلاغنا فورًا إن ظننت أن شخصًا آخر استخدم حسابك.

8. الأطفال

كليني غير مخصصة لمن هم دون 18 عامًا، ولا نجمع بياناتهم عن علم.

9. التغييرات

عند تغيير هذه السياسة ننشر النسخة الجديدة مع ملاحظة قصيرة بما تغيّر، ويطلب منك التطبيق الموافقة على أي تغيير مهم قبل المتابعة.

10. التواصل

كليني لخدمات المرافق ذ.م.م، برج مارينا توينز A، الطابق 23، المكتب 234، لوسيل، قطر. البريد الإلكتروني: info@cleany.qa. الهاتف وواتساب: ‎+974 3133 3973.$c$,
       true, $c$First full version.$c$, $c$النسخة الكاملة الأولى.$c$
  FROM (SELECT version, body_en FROM legal_documents WHERE kind = 'privacy' ORDER BY version DESC LIMIT 1) d
 WHERE d.body_en LIKE 'Replace this text%';

UPDATE support_contact
   SET phone      = CASE WHEN phone = '' THEN '+974 3133 3973' ELSE phone END,
       whatsapp   = CASE WHEN whatsapp = '' THEN '+974 3133 3973' ELSE whatsapp END,
       address_en = CASE WHEN address_en = '' THEN 'Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar' ELSE address_en END,
       address_ar = CASE WHEN address_ar = '' THEN 'برج مارينا توينز A، الطابق 23، المكتب 234، لوسيل، قطر' ELSE address_ar END,
       hours_en   = CASE WHEN hours_en = '' THEN 'Saturday to Thursday 8 am – 8 pm, Friday 1 pm – 8 pm' ELSE hours_en END,
       hours_ar   = CASE WHEN hours_ar = '' THEN 'من السبت إلى الخميس 8 صباحًا – 8 مساءً، والجمعة 1 ظهرًا – 8 مساءً' ELSE hours_ar END
 WHERE id = 1;

INSERT INTO help_articles (id, question_en, question_ar, answer_en, answer_ar, category, sort_order)
SELECT v.id::uuid, v.qe, v.qa, v.ae, v.aa, v.cat, v.ord
  FROM (VALUES
    ('5a1d0000-0000-4000-8300-000000000001', $c$How do I book a service?$c$, $c$كيف أحجز خدمة؟$c$,
     $c$Choose a service in the app or on cleany.qa/book, answer a few questions about the place, pick the day and the time of day, and send the request. Cleaning services show a price straight away; repairs and some special cleaning are priced by a quotation. You can book on the website without an account: you get a private link to follow the booking.$c$,
     $c$اختر خدمة من التطبيق أو من cleany.qa/book، وأجب عن بضعة أسئلة عن المكان، واختر اليوم والفترة، ثم أرسل الطلب. تظهر أسعار خدمات التنظيف فورًا، أما أعمال الصيانة وبعض خدمات التنظيف الخاصة فتُسعَّر بعرض سعر. ويمكنك الحجز من الموقع دون حساب، ويصلك رابط خاص لمتابعة الحجز.$c$, 'bookings', 10),
    ('5a1d0000-0000-4000-8300-000000000002', $c$When is my booking confirmed?$c$, $c$متى يتأكد حجزي؟$c$,
     $c$Your booking is a request until the company accepts it. When it does, you are told the exact arrival time within the time of day you chose, and later the names of the team coming to you. If no company can take it, you are told and nothing is charged.$c$,
     $c$يبقى حجزك طلبًا إلى أن تقبله الشركة. وعند قبوله نبلغك بوقت الوصول المحدد ضمن الفترة التي اخترتها، ثم بأسماء الفريق القادم إليك. وإن لم تستطع أي شركة تلبيته نبلغك بذلك ولا يُحتسب عليك أي مبلغ.$c$, 'bookings', 20),
    ('5a1d0000-0000-4000-8300-000000000003', $c$How does a quotation work?$c$, $c$كيف يعمل عرض السعر؟$c$,
     $c$For repairs and some special services, the company may first book a short site visit to look at the job. It then sends you a final quotation with the work, the materials and the price. You accept or decline it in the app; the work is booked only once you accept.$c$,
     $c$في أعمال الصيانة وبعض الخدمات الخاصة قد تحجز الشركة أولًا زيارة قصيرة لمعاينة العمل، ثم ترسل إليك عرض سعر نهائيًا يبيّن العمل والمواد والسعر. تقبله أو ترفضه من التطبيق، ولا يُحجز العمل إلا بعد قبولك.$c$, 'bookings', 30),
    ('5a1d0000-0000-4000-8300-000000000004', $c$Can I change the time or cancel?$c$, $c$هل يمكنني تغيير الموعد أو الإلغاء؟$c$,
     $c$Yes, from the booking in the app. The booking shows until when a change or a cancellation is free and the fee for a late cancellation. Once the company has accepted the booking, a cancellation is sent to it as a request and you are told its answer.$c$,
     $c$نعم، من صفحة الحجز في التطبيق. ويبيّن الحجز المدة التي يكون فيها التغيير أو الإلغاء مجانيًا ورسوم الإلغاء المتأخر. وبعد أن تقبل الشركة الحجز يُرسل الإلغاء إليها على شكل طلب ونبلغك بردّها.$c$, 'bookings', 40),
    ('5a1d0000-0000-4000-8300-000000000005', $c$Do I need to be at home during the visit?$c$, $c$هل يجب أن أكون في المنزل أثناء الزيارة؟$c$,
     $c$Someone aged 18 or over should be there to let the team in and show them what to do. Please make sure water and electricity are available, and put valuables away.$c$,
     $c$يجب أن يكون هناك شخص لا يقل عمره عن 18 عامًا ليُدخل الفريق ويوضح لهم المطلوب. ويُرجى التأكد من توفر الماء والكهرباء، وإبعاد الأشياء الثمينة.$c$, 'bookings', 50),
    ('5a1d0000-0000-4000-8300-000000000006', $c$Does the team bring cleaning materials?$c$, $c$هل يحضر الفريق مواد التنظيف؟$c$,
     $c$You choose when you book: the team brings the materials (their cost is shown in the price), or uses yours.$c$,
     $c$تختار ذلك عند الحجز: إما أن يحضر الفريق المواد (وتظهر تكلفتها في السعر)، أو يستخدم موادك.$c$, 'bookings', 60),
    ('5a1d0000-0000-4000-8300-000000000007', $c$How do I pay?$c$, $c$كيف أدفع؟$c$,
     $c$Today you pay the team at the visit, in cash or by card. Online payment will be added soon. Each payment has a receipt in the app.$c$,
     $c$تدفع حاليًا للفريق عند الزيارة نقدًا أو بالبطاقة، وسيُضاف الدفع الإلكتروني قريبًا. ولكل دفعة إيصال في التطبيق.$c$, 'payments', 70),
    ('5a1d0000-0000-4000-8300-000000000008', $c$Is the price final?$c$, $c$هل السعر نهائي؟$c$,
     $c$The price shown is based on your answers. If the place or the job turns out to be different, the company tells you a new price before carrying on, and you can accept it or stop the visit.$c$,
     $c$السعر المعروض مبني على إجاباتك. وإن تبيّن أن المكان أو العمل مختلف تبلغك الشركة بسعر جديد قبل المتابعة، ولك أن تقبله أو توقف الزيارة.$c$, 'payments', 80),
    ('5a1d0000-0000-4000-8300-000000000009', $c$I forgot my password$c$, $c$نسيت كلمة المرور$c$,
     $c$On the sign-in screen choose Forgot password, enter your mobile number or email, and type the code we send you. You can also sign in with a code instead of your password.$c$,
     $c$اختر "نسيت كلمة المرور" في شاشة تسجيل الدخول، وأدخل رقم جوالك أو بريدك، ثم اكتب الرمز الذي نرسله إليك. ويمكنك أيضًا تسجيل الدخول برمز بدل كلمة المرور.$c$, 'account', 90),
    ('5a1d0000-0000-4000-8300-000000000010', $c$How do I delete my account?$c$, $c$كيف أحذف حسابي؟$c$,
     $c$In the app, open your profile and choose Delete account. Your profile, addresses and photos are removed; bookings and receipts are kept as the law requires.$c$,
     $c$افتح ملفك الشخصي في التطبيق واختر "حذف الحساب". نحذف ملفك وعناوينك وصورك، ونحتفظ بالحجوزات والإيصالات كما يتطلب القانون.$c$, 'account', 100),
    ('5a1d0000-0000-4000-8300-000000000011', $c$How does Cleany Shop delivery work?$c$, $c$كيف يعمل التوصيل في متجر كليني؟$c$,
     $c$Add products to your cart, choose a delivery time, and pay on delivery. The delivery fee is shown before you order, and you can follow the order in the app. You can also have it brought with your next cleaning visit.$c$,
     $c$أضف المنتجات إلى السلة واختر وقت التوصيل وادفع عند الاستلام. وتظهر رسوم التوصيل قبل الطلب، ويمكنك متابعة الطلب من التطبيق. ويمكنك أيضًا أن تطلب إحضاره مع زيارة التنظيف القادمة.$c$, 'shop', 110),
    ('5a1d0000-0000-4000-8300-000000000012', $c$Can I cancel a shop order?$c$, $c$هل يمكنني إلغاء طلب من المتجر؟$c$,
     $c$Yes, until it is packed. If a product arrives damaged or is not what you ordered, send us a request from Help & Support within 7 days.$c$,
     $c$نعم، إلى أن يتم تجهيزه. وإن وصل منتج تالفًا أو مختلفًا عمّا طلبت فأرسل إلينا طلبًا من المساعدة والدعم خلال 7 أيام.$c$, 'shop', 120),
    ('5a1d0000-0000-4000-8300-000000000013', $c$How can my company join Cleany?$c$, $c$كيف تنضم شركتي إلى كليني؟$c$,
     $c$Apply on cleany.qa/partner with your company's details and documents. Cleany's team reviews the application, then sends the agreement to sign online; once it is signed and your profile is ready, customers can book you.$c$,
     $c$قدّم طلبك على cleany.qa/partner مع بيانات شركتك ومستنداتها. يراجع فريق كليني الطلب ثم يرسل الاتفاقية للتوقيع إلكترونيًا، وبعد توقيعها واكتمال ملف الشركة يمكن للعملاء حجز خدماتك.$c$, 'partners', 130),
    ('5a1d0000-0000-4000-8300-000000000014', $c$Something went wrong during my visit$c$, $c$حدثت مشكلة أثناء الزيارة$c$,
     $c$Send us a request from Help & Support, choose the booking and add photos if you can. For damage, please tell us within 48 hours of the visit. We look into it with the company and answer in the app.$c$,
     $c$أرسل إلينا طلبًا من المساعدة والدعم، واختر الحجز وأضف صورًا إن أمكن. وفي حالة الأضرار يُرجى إبلاغنا خلال 48 ساعة من الزيارة. نتابع الأمر مع الشركة ونرد عليك في التطبيق.$c$, 'general', 140),
    ('5a1d0000-0000-4000-8300-000000000015', $c$Which areas do you cover?$c$, $c$ما المناطق التي تغطونها؟$c$,
     $c$Most of Doha and its surroundings, including Lusail, The Pearl, West Bay, Al Sadd, Al Waab, Al Rayyan, Al Wakrah and Al Khor. When you book, the app shows the companies that work in your area.$c$,
     $c$معظم الدوحة وما حولها، ومنها لوسيل واللؤلؤة والخليج الغربي والسد والوعب والريان والوكرة والخور. وعند الحجز يعرض التطبيق الشركات التي تعمل في منطقتك.$c$, 'general', 150)
  ) AS v(id, qe, qa, ae, aa, cat, ord)
 WHERE NOT EXISTS (SELECT 1 FROM help_articles WHERE deleted_at IS NULL);
