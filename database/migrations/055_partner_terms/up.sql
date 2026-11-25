-- Partner terms (25 November 2026): what a company reads and accepts before it sends its application on the website
-- (cleany.qa/partner). They live with the app's Terms and Privacy policy (Content -> Legal pages, kind partner_terms),
-- versioned the same way; the customer app never shows or asks for them. Each company keeps the version it accepted.
-- Version 1 is a draft for Cleany's lawyer to check: publish a new version from the dashboard once it's approved.

ALTER TABLE legal_documents DROP CONSTRAINT IF EXISTS legal_documents_kind_check;
ALTER TABLE legal_documents ADD CONSTRAINT legal_documents_kind_check CHECK (kind IN ('terms', 'privacy', 'partner_terms'));

ALTER TABLE companies ADD COLUMN partner_terms_version INTEGER;

INSERT INTO legal_documents (kind, version, title_en, title_ar, body_en, body_ar, requires_acceptance, changes_en, changes_ar)
VALUES ('partner_terms', 1, $c$Partner terms$c$, $c$شروط الشركاء$c$,
$c$These Partner terms apply when a company applies to join Cleany as a partner, through the partner page on cleany.qa. They are between the applying company ("you", "the Applicant") and Cleany Facility Services W.L.L., a company registered in the State of Qatar, with its address at Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar ("Cleany", "we", "us"). By ticking the box and sending your application, you accept these terms on behalf of the company.

1. Who can apply

You must be a company registered in the State of Qatar, holding a valid Commercial Registration and a valid trade licence for the services you offer. The person who applies must be authorised to act for the company and must be at least 18 years old.

2. What you send us

You confirm that everything in your application is true, complete and up to date: the company's details, the contact person and their residence permit (QID) number, the services and areas you cover, and the documents you upload. Your Commercial Registration certificate and your trade licence are required; other documents are optional unless we ask for them. If something changes before we decide, update your application or tell us.

3. How we review applications

Cleany's partnerships team checks your application and documents, and may ask you for more information or documents. We may verify the details with the issuing authorities or other sources. Sending an application does not make you a partner: we decide whether to approve it, and we may decline an application without giving a reason. We aim to answer within a reasonable time but don't promise a date.

4. After approval

If we approve your application, you sign the Cleany Partnership Agreement before your services or shop go live. The Partnership Agreement sets the commission, payments, service standards and everything else about working together; it replaces these terms from the day it's signed. Nothing in these terms obliges either of us to sign it.

5. Your documents and personal data

We use the details and documents you send only to review your application, to keep the records Qatari law requires, and, if you become a partner, to run the partnership. Your documents are kept private: only Cleany's team can open them, and they are not shown to customers. We handle personal data, including the contact person's QID, as described in our Privacy policy (cleany.qa/privacy) and in line with Qatar's Law No. 13 of 2016 on personal data protection. Make sure the people whose details you send know that you are sharing them with us.

6. Confidentiality

Information we share with you during the review, such as our fees, terms or plans, is confidential: don't share it with others. We treat your company's documents and business information as confidential in the same way.

7. Your account

You are responsible for keeping the sign-in to your application safe and for everything done with it. Tell us straight away if you think someone else has used it.

8. Withdrawing or closing an application

You can stop your application at any time by writing to us. We may close an application that stays incomplete for a long time, or decline one that contains false or misleading information. If information turns out to be false after approval, we may suspend or end the partnership.

9. No cost to apply

Applying is free. Cleany never asks for a payment to review an application.

10. Changes to these terms

We may update these terms. The version that applies is the one you accepted when you sent your application; if you send it again later, you accept the version in force at that time.

11. Law and disputes

These terms are governed by the laws of the State of Qatar. Any dispute that can't be settled amicably goes to the competent courts of the State of Qatar.

12. Contact

Questions about these terms or your application: partners@cleany.qa, or Cleany Facility Services W.L.L., Marina Twins Tower A, Floor 23, Office 234, Lusail, Qatar.$c$,
$c$تسري شروط الشركاء هذه عندما تتقدم شركة بطلب للانضمام إلى كليني كشريك عبر صفحة الشركاء على موقع cleany.qa. وهي اتفاق بين الشركة مقدّمة الطلب («أنتم»، «مقدّم الطلب») وشركة كليني لخدمات المرافق ذ.م.م، وهي شركة مسجلة في دولة قطر، وعنوانها برج مارينا توينز A، الطابق 23، مكتب 234، لوسيل، قطر («كليني»، «نحن»). بوضع العلامة في المربع وإرسال طلبكم، فإنكم توافقون على هذه الشروط نيابةً عن الشركة.

1. من يحق له التقدم

يجب أن تكونوا شركة مسجلة في دولة قطر، ولديكم سجل تجاري ساري المفعول ورخصة تجارية سارية للخدمات التي تقدمونها. ويجب أن يكون الشخص الذي يقدّم الطلب مخوّلًا بالتصرف باسم الشركة، وألا يقل عمره عن 18 عامًا.

2. ما ترسلونه إلينا

تؤكدون أن جميع ما ورد في طلبكم صحيح وكامل ومحدَّث: بيانات الشركة، والشخص المسؤول عن التواصل ورقم بطاقته الشخصية (رقم الإقامة)، والخدمات والمناطق التي تغطونها، والمستندات التي ترفعونها. شهادة السجل التجاري والرخصة التجارية مطلوبتان، أما المستندات الأخرى فاختيارية ما لم نطلبها. وإذا تغيّر شيء قبل أن نتخذ قرارنا، فيُرجى تحديث طلبكم أو إبلاغنا.

3. كيف نراجع الطلبات

يتحقق فريق الشراكات في كليني من طلبكم ومستنداتكم، وقد يطلب منكم معلومات أو مستندات إضافية. ويجوز لنا التحقق من البيانات لدى الجهات المصدِرة أو مصادر أخرى. ولا يعني إرسال الطلب أنكم أصبحتم شركاء: فنحن من يقرر الموافقة عليه، ويجوز لنا رفض أي طلب دون إبداء الأسباب. ونسعى للرد خلال مدة معقولة، لكننا لا نلتزم بموعد محدد.

4. بعد الموافقة

إذا وافقنا على طلبكم، توقّعون اتفاقية شراكة كليني قبل أن تظهر خدماتكم أو متجركم للعملاء. وتحدد اتفاقية الشراكة العمولة والمدفوعات ومعايير الخدمة وكل ما يتعلق بالعمل معًا، وتحل محل هذه الشروط من تاريخ توقيعها. ولا يُلزم أيٌّ مما ورد في هذه الشروط أيًّا منا بتوقيعها.

5. مستنداتكم وبياناتكم الشخصية

لا نستخدم البيانات والمستندات التي ترسلونها إلا لمراجعة طلبكم، وللاحتفاظ بالسجلات التي يتطلبها القانون القطري، ولإدارة الشراكة إن أصبحتم شركاء. وتبقى مستنداتكم سرية: لا يفتحها إلا فريق كليني، ولا تُعرض على العملاء. ونتعامل مع البيانات الشخصية، بما فيها رقم الإقامة للشخص المسؤول عن التواصل، على النحو الموضّح في سياسة الخصوصية لدينا (cleany.qa/privacy) ووفقًا للقانون القطري رقم 13 لسنة 2016 بشأن حماية خصوصية البيانات الشخصية. ويُرجى التأكد من أن الأشخاص الذين ترسلون بياناتهم يعلمون أنكم تشاركونها معنا.

6. السرية

المعلومات التي نشاركها معكم أثناء المراجعة، مثل رسومنا أو شروطنا أو خططنا، سرية، فلا تشاركوها مع غيركم. ونعامل مستندات شركتكم ومعلوماتها التجارية بالسرية نفسها.

7. حسابكم

أنتم مسؤولون عن الحفاظ على أمان بيانات الدخول إلى طلبكم، وعن كل ما يتم من خلالها. ويُرجى إبلاغنا فورًا إذا اعتقدتم أن شخصًا آخر استخدمها.

8. سحب الطلب أو إغلاقه

يمكنكم إيقاف طلبكم في أي وقت بمراسلتنا. ويجوز لنا إغلاق الطلب الذي يبقى غير مكتمل لمدة طويلة، أو رفض الطلب الذي يتضمن معلومات غير صحيحة أو مضللة. وإذا تبيّن بعد الموافقة أن معلومات ما غير صحيحة، فيجوز لنا تعليق الشراكة أو إنهاؤها.

9. التقديم مجاني

التقديم مجاني، ولا تطلب كليني أبدًا أي مبلغ مقابل مراجعة الطلب.

10. التغييرات على هذه الشروط

يجوز لنا تحديث هذه الشروط. والنسخة المطبّقة هي التي وافقتم عليها عند إرسال طلبكم؛ وإذا أعدتم إرساله لاحقًا، فإنكم توافقون على النسخة السارية في ذلك الوقت.

11. القانون وتسوية النزاعات

تخضع هذه الشروط لقوانين دولة قطر. وأي نزاع لا يمكن تسويته وديًّا يُحال إلى المحاكم المختصة في دولة قطر.

12. التواصل

للاستفسار عن هذه الشروط أو عن طلبكم: partners@cleany.qa، أو شركة كليني لخدمات المرافق ذ.م.م، برج مارينا توينز A، الطابق 23، مكتب 234، لوسيل، قطر.$c$,
true, '', '');
