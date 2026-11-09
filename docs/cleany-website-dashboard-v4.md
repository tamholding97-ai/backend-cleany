# Cleany website + dashboard

This folder is the whole cleany.qa website plus its dashboard, in two versions:

- **English dashboard:** https://cleany.qa/admin/
- **Arabic dashboard:** https://cleany.qa/admin/ar/

Both use the same accounts and data. Each one has a link to the other version.
The site runs on Hostinger as it is: PHP and a built-in database file. You don't have to create a database.

## Put it online (Hostinger)

1. In hPanel, open **Files → File Manager** for cleany.qa and go into `public_html`.
2. Upload `cleany-website-dashboard-v4.zip` and choose **Extract**.
   `index.html`, `admin`, `api` and `install.php` must sit directly inside `public_html`, not in a sub-folder.
   If you are updating an earlier version, extract over it. Your leads, statistics and published content are kept.
3. On a first install only, visit **https://cleany.qa/install.php**. It checks the hosting, then asks for the first administrator's name, email and password.
   After that it locks itself. Delete `install.php` from File Manager anyway.
4. Sign in at **https://cleany.qa/admin/** (English) or **https://cleany.qa/admin/ar/** (Arabic).
   Tick **Remember me on this device** and let the browser save the password.
   From then on the sign-in form is filled in for you.
5. In **Alerts & statistics**, add the emails that should get an alert for new inquiries and profile downloads.
   On the same page, press **Add this connection** while you're at the office, so your own visits don't count.
6. In **Company Profiles**, upload the English and Arabic profile PDFs, then press **Publish**.
7. The **Group**, **Articles** and **Photos and Videos** sections stay hidden on the website until you switch them on and press **Publish**.
   Check the group and company texts before you switch the Group section on.

## Good to know

- Website changes only go live when you press **Publish**. Every published version is kept under **Publish history**.
- Campaign links: add `?utm_source=instagram&utm_campaign=your-name` to a link to cleany.qa.
  The campaign then shows up under **Visitors** and on every lead that came from it.
- Videos: upload MP4 files up to 100 MB in **Saved gallery**, or paste a YouTube link in **Photos and Videos**.
- Backups: download `data/cleany.sqlite` (all leads, notes, statistics, users) and the `uploads` folder from File Manager.
- Alert emails are sent through Hostinger's mail. If they don't arrive, check the spam folder first.
- Roles: **Administrator** can do everything. **Sales** handles booking requests, inquiries and statistics. **Editor** handles website content and statistics. **Partnerships** handles partner applications and sees company wallets (only administrators move money).

## Booking requests (new in v3)

Customers book at **https://cleany.qa/book/** (English and Arabic). The website's request section now shows the 11 service categories and a **Start your booking** button instead of the WhatsApp form, and every **Book this service** button opens the booking page on that service. The WhatsApp chat button stays.

1. **Six steps.** Customer details (individual or business) · Select service (11 categories, then the service type; up to four cleaning services in one visit) · Property details and location (type, size, rooms and bathrooms, frequency, area, street, zone, building, floor/unit, Google Maps link or current location, access instructions) · Schedule (immediate or a preferred date and time of day: morning 8–12, afternoon 12–4, evening 4–8; an alternative date; Fridays from 1 PM) · Additional requirements (instructions, equipment, cleaning materials, number of workers, up to 6 photos or videos) · Review and confirm (price, payment method: cash, card or online; VAT number for companies).
2. **The form changes with the service.** Cleaning asks about rooms, bathrooms and frequency; maintenance about the problem, when it started, urgency and affected units; repairs about the damage and where it is; facility management about the facility, required services and the contract (one-time, monthly or yearly).
3. **Price.** Cleaning gets an **estimated price** straight away (worker-hours from the size, rooms and bathrooms; QAR per worker-hour; cleaning materials add QAR 10 per worker-hour). The customer accepts it or asks for a quotation. Maintenance, repairs, pest control, facility management and other services are priced by **quotation**.
4. **In the dashboard:** **Booking requests** (with a badge for requests waiting for you). Open a request to see every answer, the photos and videos, the estimate, the timeline and the emails. Then:
   - **Confirm date and time:** pick the date and the exact arrival time (inside the customer's time of day). The customer gets an email.
   - **Send quotation:** amount, how many days it's valid, and a message. The customer accepts or declines it from their booking link; you're alerted either way. Then confirm the date and time.
   - **Mark completed** after the visit (thank-you email), **Cancel** with a reason (the customer sees the reason only if you tick **Email the customer**), **Reopen**, internal notes and **Handled by**.
5. **The customer's page:** after sending, the customer sees a reference (CB-2026-0001…) and gets an email with a private link to follow the booking, accept a quotation and see the confirmed arrival time. **Find my booking** emails the link again. If a link reaches the wrong person, press **Replace the link** on the request: the old link stops working at once.

- **Who sees bookings:** Administrators and Sales. **Booking settings** (administrators): who is alerted about new requests and quotation answers, the contact shown in customer emails, how long quotations are valid, and the rates used for estimates.
- **Rates and the form:** the services, questions, labels (English and Arabic), rates and emails live in `api/booking-kit.json`. The rates are placeholders until you confirm them. The booking page, the dashboard and the Cleany app are all built from this file, so they ask the same questions and show the same estimate. To change a rate or a question, update the file with the build tools (`dev/README.md`) and upload the rebuilt pages; editing the file on the server alone would leave the booking page showing the old figures.
- **Privacy:** photos and videos are stored in `data/bookings`, which the web server never serves; only signed-in staff can open them.
- **Limits against abuse:** one connection can send 8 booking requests an hour and one email address 6 a day; staff sign-in pauses for 15 minutes after 8 wrong passwords from one connection, or 30 for one account. If customers see "Too many requests", they can call you instead.
- **Inquiries & leads** keeps the older inquiries and the company-profile downloads. New requests come in as booking requests.
- **Big videos:** the booking page accepts videos up to 40 MB and 100 MB per request. If customers see "Your files add up to more than…", raise **upload_max_filesize** and **post_max_size** in hPanel → **Advanced → PHP Configuration** (the dashboard's video gallery needs the same).
- **Backups:** also download the `data/bookings` folder.

## Partner program

Companies apply to become Cleany partners at **https://cleany.qa/partner/** (English and Arabic). The website links to it from the Partners section and the footer.

1. **Apply online.** Six short steps: company, contact person, services (12 categories), operations (areas, team, hours), documents (the CR certificate is required; PDF, JPG, PNG or WEBP up to 10 MB each, 12 files at most) and a final review with consent.
   The company sees the confirmation with its reference number (CP-2026-0001…) and gets an email with a private tracking link.
2. **Review.** In the dashboard open **Partners → Applications**. Start the review, open the documents, add internal notes, then **Approve**, **Request information** (the company answers from its link, with files) or **Decline** (with an optional note in the email).
3. **Agreement.** After approval press **Send agreement** and set the commission, settlement days, notice period, term and start date for that company.
   The company reads the Cleany Partnership Agreement online, fills in the signatory, company and bank details (Qatar IBAN), signs with a finger or mouse and submits. There is no paper or email route.
4. **Verification.** Check the signed details and signature, then **Verify agreement** (three checks) or **Request corrections**.
5. **Partner profile.** **Create the profile** fills it from the application. Add the logo, cover photo, the Arabic name and text, services and prices, areas and hours. The preview shows how it looks in the app; the checklist shows what's still missing.
6. **Publish.** **Send for review**, then **Publish to the app**. The company gets the welcome email and becomes an **Active partner**. Later edits go live with **Publish changes**; **Unpublish** takes it off the app.

Every status change is emailed to the company in its language and shown on its tracking page (10 stages). The dashboard keeps a timeline and a copy of every email.

- **Roles:** the **Partnerships** role sees partner applications and company wallets. Administrators see everything.
- **Partner settings** (administrators): who gets an email when a company applies, replies or signs; the contact shown to applicants; and the default agreement terms.
- **Emails** are sent as `no-reply@cleany.qa`, with replies going to the partnerships address. Create that mailbox in Hostinger (**Emails**) so the messages are delivered.
- **The agreement text** is a starting template. Have it reviewed by your lawyer before the first real partner signs. The text lives in `api/partner-kit.json`; changes to the clauses and emails apply straight away.
- **Privacy:** uploaded documents are stored in `data/partners`, which the web server never serves; only signed-in staff can open them. Tracking links are private and can be replaced from the dashboard (**Applicant link**), which stops the old link working.
- **Cleany app:** active partners are published at `https://cleany.qa/api/app.php?a=companies` (name, logo, services, prices, areas and hours, no private data). The app reads them from there. From v4 a partner also needs an active Team app account and a running package to be listed (see below).
- **Updating:** extract over the existing site as usual. The database adds its new tables by itself the first time the dashboard or partner page is used.
- **Backups:** also download the `data/partners` folder (application documents, transfer slips, service photos) and `uploads/partners` (published logos and photos).

## Company wallets and packages (new in v4)

Partner companies now have a **Cleany Team app** account with a wallet. The wallet activates the account and pays for the packages that show the company's services in the Cleany app.

1. **Sign-up.** In the Team app: email and password, then the 6-digit code emailed to that address (the password works only after the code). The company then sends the same partner application as the website (company, contact, CR, address, services, documents) and the review and online agreement work as before. A company that applied on the website gets a link to choose its Team app password when its agreement is verified, or signs up with the same email: its application is linked once the code is entered.
2. **Pending activation.** The Team app shows four steps: documents approved · agreement verified · wallet funded (the activation amount) · activated by Cleany. Funding alone never activates a company.
3. **Add funds.** For now by bank transfer: the company enters the amount and the bank reference and attaches the transfer slip. It shows as **Pending** until someone confirms it against the bank account (**Confirm** or **Reject** with a reason). Card and online payments need a payment gateway, which is not connected yet; the app offers bank transfer only until then.
4. **Activation.** When all is in place the company shows as **Ready to activate** (with a badge and an alert email): press **Activate the account**. You can **Suspend** (with a reason) and **Reinstate** later; the history is kept.
5. **Packages.** Basic (Entry), Premium (Popular) and Enterprise (Advanced) to start with, QAR 250, 600 and 1,200 for 30 days. These prices are placeholders: set yours in **Wallets & packages → Packages** (name and label in both languages, benefits, price, validity, placement, number of services listed, featured). The company buys a package from its wallet; with too little money the app says how much is missing and offers **Add funds**. Buying the same package again extends it; switching to another starts the new one now and returns the unused days to the wallet. A package bought earlier keeps the terms it was sold with.
6. **Services.** In the Team app the company adds its services (description, photos, prices, availability, hours and areas) and sends them for review; you publish them as before. The app lists only as many services as the package allows, and Enterprise companies are featured.
7. **In the app** a company is shown while its account is active and a package is running. When the package ends it disappears, and the company is reminded a few days before.

- **Dashboard:** **Company accounts → Wallets & packages**: every company with its step, balance and package (filters for transfers to check, ready, active, no package, ending soon, suspended), and each company's page with its transfers, packages, emails and timeline. Administrators can **Record a transfer** that reached the bank, **Adjust the balance** (credit or debit, always with a reason), **Buy a package** for the company (or give it free of charge) and **Refund** (a package back to the wallet, a deposit back to the company's bank, never more than what is left). **Transactions** lists every movement with filters and a CSV download; **Reports** shows funds added, package sales, refunds and revenue by month and by package; **Settings** holds the activation amount, minimum top-up, low-balance alert, reminder days, Cleany's bank details shown for transfers, the refund policy and who is alerted.
- **Receipts:** every successful movement has a receipt the company can open from the app. Each movement has a reference (TX-2026-00001…) and stays in the history.
- **Notifications:** the company is told (in the app and by email) when funds arrive or are rejected, when its account is activated or suspended, when a package starts, is about to end or ends, when its balance is low and when it gets a refund.
- **The Cleany app's Home:** **Website → Cleany app** sets which service categories the app shows and in what order, and the **Next available** pop-up (on or off, when it shows, to whom, how often and how far ahead it looks). Changes reach the app within minutes.
- **After updating — important:** partners published before v4 have no active account or package yet, so they leave the Cleany app until you open each one in **Wallets & packages**, activate it and give it a package (it can be free of charge).
- **Sign-up safety:** only the phone that started a sign-up can confirm it with the code; 3 codes a day per email, 5 tries per code (15 minutes); and the same answers whether or not an email is registered. A company that can't finish signing up (for example "Too many tries") can use **Forgot password** in the Team app: the emailed link sets its password and confirms the email.

---

## التشغيل على الاستضافة (Hostinger)

- **لوحة التحكم بالإنجليزية:** https://cleany.qa/admin/
- **لوحة التحكم بالعربية:** https://cleany.qa/admin/ar/

1. من hPanel افتح **الملفات ← مدير الملفات** لموقع cleany.qa وادخل إلى `public_html`.
2. ارفع الملف `cleany-website-dashboard-v4.zip` ثم اختر **استخراج**.
   يجب أن تكون `index.html` و`admin` و`api` و`install.php` داخل `public_html` مباشرة.
   عند التحديث من نسخة سابقة استخرج الملفات فوقها، وستبقى بيانات العملاء والإحصاءات والمحتوى المنشور كما هي.
3. في التثبيت الأول فقط افتح **https://cleany.qa/install.php** وأنشئ حساب المسؤول الأول، ثم احذف `install.php`.
4. سجّل الدخول من **https://cleany.qa/admin/ar/** وفعّل **تذكرني على هذا الجهاز** واحفظ كلمة المرور في المتصفح.
   بعدها يُعبأ نموذج الدخول تلقائيًا.
5. من **التنبيهات والإحصاءات** أضف البريد الذي تصله تنبيهات الاستفسارات وتحميلات الملف التعريفي.
   من الصفحة نفسها، اضغط **إضافة هذا الاتصال** وأنت في المكتب كي لا تُحتسب زياراتكم.
6. من **الملفات التعريفية** ارفع ملفي PDF بالعربية والإنجليزية ثم اضغط **نشر**.
7. أقسام **المجموعة** و**المقالات** و**الصور والفيديو** تبقى مخفية في الموقع حتى تفعّلها وتضغط **نشر**.
   راجع نصوص المجموعة والشركات قبل إظهار قسم المجموعة.

## طلبات الحجز (جديد في الإصدار 3)

يحجز العملاء عبر **https://cleany.qa/book/** بالعربية والإنجليزية. يعرض قسم الطلب في الموقع الآن فئات الخدمة الإحدى عشرة وزر **ابدأ الحجز** بدلًا من نموذج واتساب، وكل زر **احجز هذه الخدمة** يفتح صفحة الحجز على تلك الخدمة. ويبقى زر محادثة واتساب كما هو.

1. **ست خطوات:** بيانات العميل (فرد أو شركة) · اختيار الخدمة (11 فئة ثم نوع الخدمة، وحتى أربع خدمات تنظيف في زيارة واحدة) · تفاصيل العقار والموقع (النوع والمساحة والغرف ودورات المياه والتكرار والمنطقة والشارع ورقم المنطقة والمبنى والطابق والوحدة ورابط خرائط Google أو الموقع الحالي وتعليمات الوصول) · الموعد (فوري أو تاريخ مفضل وفترة: صباحًا 8–12، ظهرًا 12–4، مساءً 4–8، مع تاريخ بديل، ويوم الجمعة من 1 ظهرًا) · متطلبات إضافية (التعليمات والمعدات ومواد التنظيف وعدد العمال وحتى 6 صور أو مقاطع فيديو) · المراجعة والتأكيد (السعر وطريقة الدفع: نقدًا أو بالبطاقة أو إلكترونيًا، والرقم الضريبي للشركات).
2. **يتغير النموذج حسب الخدمة:** التنظيف يسأل عن الغرف ودورات المياه والتكرار، والصيانة عن المشكلة ومتى بدأت ومدى الاستعجال والوحدات المتأثرة، والإصلاحات عن الضرر ومكانه، وإدارة المرافق عن المنشأة والخدمات المطلوبة ونوع العقد (لمرة واحدة أو شهري أو سنوي).
3. **السعر:** يحصل التنظيف على **سعر تقديري** فورًا (ساعات العمل حسب المساحة والغرف ودورات المياه، وسعر لكل ساعة عمل، ومواد التنظيف تضيف 10 ر.ق لكل ساعة عمل)، ويوافق عليه العميل أو يطلب عرض سعر. أما الصيانة والإصلاحات ومكافحة الحشرات وإدارة المرافق والخدمات الأخرى فتُسعَّر **بعرض سعر**.
4. **في لوحة التحكم:** **طلبات الحجز** (مع عدّاد للطلبات التي تنتظرك). افتح الطلب لترى كل الإجابات والصور والفيديو والسعر التقديري والسجل والرسائل، ثم:
   - **تأكيد التاريخ والوقت:** اختر التاريخ وموعد الوصول بالضبط ضمن فترة العميل، وتصله رسالة بذلك.
   - **إرسال عرض سعر:** المبلغ ومدة الصلاحية ورسالة. يوافق العميل أو يرفض من رابط حجزه ويصلكم تنبيه، ثم أكّدوا التاريخ والوقت.
   - **تعليم كمكتمل** بعد الزيارة (رسالة شكر)، و**إلغاء** مع ذكر السبب (لا يرى العميل السبب إلا إذا اخترت **أرسل رسالة للعميل**)، و**إعادة فتح**، وملاحظات داخلية، و**المسؤول**.
5. **صفحة العميل:** بعد الإرسال يظهر للعميل رقم مرجعي (CB-2026-0001…) وتصله رسالة برابط خاص لمتابعة الحجز والموافقة على عرض السعر ورؤية موعد الوصول المؤكد. ويعيد **ابحث عن حجزك** إرسال الرابط. وإذا وصل الرابط إلى شخص آخر فاضغط **استبدل الرابط** في الطلب، فيتوقف الرابط القديم فورًا.

- **من يرى الحجوزات:** المسؤولون وفريق المبيعات. **إعدادات الحجز** (للمسؤول): من يُنبَّه بالطلبات الجديدة وردود عروض الأسعار، وبيانات التواصل في رسائل العملاء، ومدة صلاحية عروض الأسعار، والأسعار المستخدمة في التقدير.
- **الأسعار والنموذج** في `api/booking-kit.json`: الخدمات والأسئلة والنصوص بالعربية والإنجليزية والأسعار والرسائل. الأسعار مؤقتة حتى تعتمدوها. تُبنى صفحة الحجز ولوحة التحكم وتطبيق كليني من هذا الملف، فتطرح الأسئلة نفسها وتعرض السعر التقديري نفسه. لتغيير سعر أو سؤال حدّثوا الملف بأدوات البناء (`dev/README.md`) وارفعوا الصفحات بعد إعادة بنائها؛ أما تعديل الملف على الخادم وحده فيُبقي الأسعار القديمة ظاهرة في صفحة الحجز.
- **الخصوصية:** تُحفظ الصور والفيديو في `data/bookings` ولا يمكن فتحها من الإنترنت، بل من لوحة التحكم فقط.
- **حدود لمنع إساءة الاستخدام:** يمكن إرسال 8 طلبات حجز في الساعة من الاتصال الواحد و6 طلبات يوميًا للبريد الواحد، ويتوقف تسجيل دخول الفريق 15 دقيقة بعد 8 كلمات مرور خاطئة من اتصال واحد أو 30 للحساب الواحد. وإذا ظهرت للعميل رسالة كثرة الطلبات فيمكنه الاتصال بكم.
- **الاستفسارات والعملاء** يحتفظ بالاستفسارات السابقة وتحميلات الملف التعريفي، أما الطلبات الجديدة فتصل كطلبات حجز.
- **الفيديو الكبير:** تقبل صفحة الحجز مقاطع حتى 40 ميغابايت و100 ميغابايت للطلب الواحد. إذا ظهرت للعملاء رسالة تجاوز حجم الملفات، فارفع **upload_max_filesize** و**post_max_size** من hPanel ← **متقدم ← إعدادات PHP** (يحتاجها معرض الفيديو في لوحة التحكم أيضًا).
- **النسخ الاحتياطي:** نزّل أيضًا مجلد `data/bookings`.

## برنامج الشركاء

تتقدم الشركات للانضمام إلى شركاء كليني عبر **https://cleany.qa/partner/** بالعربية والإنجليزية، ويرتبط بها الموقع من قسم الشركاء ومن التذييل.

1. **تقديم الطلب إلكترونيًا** في ست خطوات: الشركة، والشخص المسؤول، والخدمات (12 فئة)، والتشغيل (المناطق والفريق وساعات العمل)، والمستندات (شهادة السجل التجاري مطلوبة؛ PDF أو JPG أو PNG أو WEBP حتى 10 ميغابايت للملف و12 ملفًا كحد أقصى)، ثم المراجعة والموافقة.
   تظهر للشركة رسالة التأكيد مع الرقم المرجعي، وتصلها رسالة برابط متابعة خاص.
2. **المراجعة** من لوحة التحكم: **الشركاء ← الطلبات**. ابدأ المراجعة وافتح المستندات وأضف ملاحظات داخلية، ثم **موافقة** أو **طلب معلومات** (ترد الشركة عبر رابطها مع ملفات) أو **رفض** (مع ملاحظة اختيارية في الرسالة).
3. **الاتفاقية:** بعد الموافقة اضغط **إرسال الاتفاقية** وحدّد العمولة ومدة التسوية والإشعار والمدة وتاريخ البدء.
   تقرأ الشركة الاتفاقية إلكترونيًا، وتكمل بيانات المفوّض بالتوقيع والشركة والحساب البنكي (آيبان قطري)، وتوقّع بالإصبع أو الفأرة ثم ترسلها. لا توجد طريقة ورقية أو عبر البريد.
4. **التحقق:** راجع البيانات والتوقيع، ثم **اعتماد الاتفاقية** (ثلاثة بنود) أو **طلب تصحيح**.
5. **ملف الشريك:** زر **إنشاء الملف** يملؤه من بيانات الطلب. أضف الشعار وصورة الغلاف والاسم والنص بالعربية والخدمات والأسعار والمناطق وساعات العمل. تعرض المعاينة شكله في التطبيق، وتوضح القائمة ما ينقصه.
6. **النشر:** **إرسال للمراجعة** ثم **النشر على التطبيق**. تصل الشركة رسالة الترحيب وتصبح **شريكًا فعّالًا**. التعديلات اللاحقة تُنشر بزر **نشر التعديلات**، و**إلغاء النشر** يزيلها من التطبيق.

تُرسل كل مرحلة إلى الشركة بلغتها وتظهر في صفحة المتابعة (10 مراحل)، وتحتفظ لوحة التحكم بسجل كامل ونسخة من كل رسالة.

- **الأدوار:** دور **الشراكات** يرى طلبات الشركاء ومحافظ الشركات، والمسؤول يرى كل شيء.
- **إعدادات الشركاء** (للمسؤول): من يتلقى رسالة عند تقديم شركة أو ردها أو توقيعها، وبيانات التواصل التي تظهر للمتقدمين، والشروط الافتراضية للاتفاقية.
- **الرسائل** تُرسل من `no-reply@cleany.qa` والردود تذهب إلى بريد الشراكات. أنشئ هذا البريد في Hostinger (**البريد الإلكتروني**) لضمان وصول الرسائل.
- **نص الاتفاقية** نموذج مبدئي، يُرجى مراجعته مع المستشار القانوني قبل توقيع أول شريك. النص موجود في `api/partner-kit.json` وتسري تعديلات البنود والرسائل فورًا.
- **الخصوصية:** تُحفظ المستندات في `data/partners` ولا يمكن فتحها من الإنترنت، بل من لوحة التحكم فقط. روابط المتابعة خاصة، ويمكن استبدالها من **رابط المتقدم** فيتوقف الرابط القديم.
- **تطبيق كليني:** يُنشر الشركاء الفعّالون على `https://cleany.qa/api/app.php?a=companies` (الاسم والشعار والخدمات والأسعار والمناطق والساعات، دون بيانات خاصة). ومنذ الإصدار 4 يلزم أيضًا حساب مفعّل في تطبيق الفريق وباقة سارية (انظر أدناه).
- **التحديث:** استخرج الملفات فوق الموقع كالمعتاد، وتُضاف الجداول الجديدة تلقائيًا عند أول استخدام.
- **النسخ الاحتياطي:** نزّل أيضًا مجلد `data/partners` (مستندات الطلبات وإيصالات التحويل وصور الخدمات) ومجلد `uploads/partners` (الشعارات والصور المنشورة).

## محافظ الشركات والباقات (جديد في الإصدار 4)

أصبح للشركات الشريكة حساب في **تطبيق فريق كليني** ومعه محفظة، تُفعِّل الحساب وتدفع ثمن الباقات التي تُظهر خدمات الشركة في تطبيق كليني.

1. **التسجيل:** في تطبيق الفريق: البريد الإلكتروني وكلمة المرور ثم الرمز المكوّن من 6 أرقام المرسل إلى هذا البريد (لا تعمل كلمة المرور إلا بعد إدخال الرمز). ثم ترسل الشركة طلب الشراكة نفسه الموجود في الموقع (الشركة والمسؤول والسجل التجاري والعنوان والخدمات والمستندات)، وتسير المراجعة والاتفاقية الإلكترونية كما هي. أما الشركة التي تقدمت عبر الموقع فيصلها رابط لاختيار كلمة مرور تطبيق الفريق عند اعتماد اتفاقيتها، أو تسجّل بالبريد نفسه فيُربط طلبها بعد إدخال الرمز.
2. **بانتظار التفعيل:** يعرض تطبيق الفريق أربع خطوات: اعتماد المستندات · اعتماد الاتفاقية · تمويل المحفظة (مبلغ التفعيل) · التفعيل من كليني. ولا يكفي التمويل وحده لتفعيل الشركة.
3. **إضافة الرصيد:** حاليًا بالتحويل البنكي: تُدخل الشركة المبلغ ومرجع البنك وترفق إيصال التحويل، فيظهر **قيد المراجعة** حتى يؤكده أحدكم بمطابقته مع الحساب البنكي (**تأكيد** أو **رفض** مع السبب). الدفع بالبطاقة والدفع الإلكتروني يحتاجان إلى بوابة دفع غير مربوطة بعد، ولذلك يعرض التطبيق التحويل البنكي فقط حتى ذلك الحين.
4. **التفعيل:** عند اكتمال كل شيء تظهر الشركة **جاهزة للتفعيل** (مع عدّاد ورسالة تنبيه)، فاضغط **فعّل الحساب**. ويمكن **الإيقاف** مع ذكر السبب ثم **إعادة التفعيل**، ويبقى السجل محفوظًا.
5. **الباقات:** الأساسية (للبداية) والمميزة (الأكثر طلبًا) والمؤسسات (متقدمة) كبداية، بسعر 250 و600 و1,200 ر.ق لمدة 30 يومًا. هذه الأسعار مؤقتة: حدّدوا أسعاركم من **المحافظ والباقات ← الباقات** (الاسم والوصف باللغتين والمزايا والسعر والمدة والترتيب وعدد الخدمات المعروضة والظهور ضمن المميزة). تشتري الشركة الباقة من محفظتها، وإذا لم يكفِ الرصيد يعرض التطبيق المبلغ الناقص وزر **إضافة رصيد**. شراء الباقة نفسها مرة أخرى يمددها، والانتقال إلى باقة أخرى يبدؤها فورًا ويعيد الأيام غير المستخدمة إلى المحفظة. وتحتفظ كل باقة مشتراة بالشروط التي بيعت بها.
6. **الخدمات:** تضيف الشركة خدماتها في تطبيق الفريق (الوصف والصور والأسعار والتوفر والساعات والمناطق) وترسلها للمراجعة، وتنشرونها كالمعتاد. يعرض التطبيق عدد الخدمات الذي تسمح به الباقة، وتظهر شركات باقة المؤسسات ضمن المميزة.
7. **في التطبيق** تظهر الشركة ما دام حسابها مفعّلًا وباقتها سارية، وتختفي عند انتهاء الباقة، ويصلها تذكير قبل ذلك بأيام.

- **لوحة التحكم:** **حسابات الشركات ← المحافظ والباقات**: كل شركة مع خطوتها ورصيدها وباقتها (مع تصفية للتحويلات التي تحتاج تأكيدًا والجاهزة والمفعّلة وبلا باقة وقريبة الانتهاء والموقوفة)، وصفحة لكل شركة بتحويلاتها وباقاتها ورسائلها وسجلها. يمكن للمسؤول **تسجيل تحويل** وصل إلى البنك، و**تعديل الرصيد** (إضافة أو خصم مع ذكر السبب دائمًا)، و**شراء باقة** للشركة (أو منحها مجانًا)، و**الاسترداد** (الباقة إلى المحفظة والإيداع إلى حساب الشركة البنكي، ولا يتجاوز ما تبقّى). وتعرض **المعاملات** كل حركة مع التصفية والتنزيل بصيغة CSV، و**التقارير** الرصيد المضاف ومبيعات الباقات والمبالغ المستردة والإيراد شهريًا ولكل باقة، و**الإعدادات** مبلغ التفعيل وأقل إضافة وتنبيه انخفاض الرصيد وأيام التذكير وبيانات حساب كليني البنكي للتحويلات وسياسة الاسترداد ومن يصله التنبيه.
- **الإيصالات:** لكل حركة ناجحة إيصال تفتحه الشركة من التطبيق، ولكل حركة رقم مرجعي (TX-2026-00001…) وتبقى في السجل.
- **الإشعارات:** تُبلَّغ الشركة (في التطبيق وبالبريد) عند وصول الرصيد أو رفضه، وعند تفعيل الحساب أو إيقافه، وعند بدء الباقة وقرب انتهائها وانتهائها، وعند انخفاض الرصيد، وعند الاسترداد.
- **الصفحة الرئيسية في تطبيق كليني:** من **الموقع ← تطبيق كليني** تحدّدون فئات الخدمة التي يعرضها التطبيق وترتيبها، والنافذة المنبثقة **أقرب موعد متاح** (تشغيلها، ومتى تظهر، ولمن، وكم مرة، وإلى أي مدى تبحث). تصل التغييرات إلى التطبيق خلال دقائق.
- **بعد التحديث — مهم:** الشركاء المنشورون قبل الإصدار 4 ليس لديهم حساب مفعّل ولا باقة بعد، فيختفون من تطبيق كليني حتى تفتحوا كلًّا منهم في **المحافظ والباقات** وتفعّلوه وتمنحوه باقة (ويمكن أن تكون مجانية).
- **أمان التسجيل:** لا يؤكد التسجيل بالرمز إلا الجهاز الذي بدأه، و3 رموز يوميًا لكل بريد، و5 محاولات لكل رمز (15 دقيقة)، والإجابة واحدة سواء كان البريد مسجلًا أم لا. وإذا تعذّر على شركة إكمال التسجيل (مثل رسالة «محاولات كثيرة») فيمكنها استخدام **نسيت كلمة المرور** في تطبيق الفريق، فيضبط الرابط المرسل كلمة المرور ويؤكد البريد.
