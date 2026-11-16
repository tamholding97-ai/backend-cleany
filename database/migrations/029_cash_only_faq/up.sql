-- C147 (16 November 2026): payment is cash only for now, so the FAQ "How do I pay?" (027) no longer offers a card.
-- Changed only while it still reads as 027 wrote it (Cleany's team may have edited it in the dashboard).
UPDATE help_articles
   SET answer_en = $c$For now you pay in cash: to the team at the visit, and to the driver for a Cleany Shop order. Card and online payment will be added soon. Each payment has a receipt in the app.$c$,
       answer_ar = $c$تدفع حاليًا نقدًا: للفريق عند الزيارة، وللسائق عند استلام طلب متجر كليني. وسيُضاف الدفع بالبطاقة والدفع الإلكتروني قريبًا. ولكل دفعة إيصال في التطبيق.$c$
 WHERE id = '5a1d0000-0000-4000-8300-000000000007' AND answer_en = $c$Today you pay the team at the visit, in cash or by card. Online payment will be added soon. Each payment has a receipt in the app.$c$;
